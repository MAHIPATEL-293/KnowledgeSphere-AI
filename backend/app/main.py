import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pymongo.errors import PyMongoError
from .config import settings
from .database.mongo import ensure_indexes
from .routes import documents, graph, insights, search
from .services.document_processor import recover_interrupted
from .services.embedding_service import ModelError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("knowledgesphere")


@asynccontextmanager
async def lifespan(_app):
    settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    try:
        if settings.READ_ONLY:  # the cloud copy must not write to the database
            yield
            return
        ensure_indexes()
        recover_interrupted()
    except PyMongoError as exc:
        log.error("MongoDB is not reachable. Start it and restart the server. (%s)", type(exc).__name__)
    yield


app = FastAPI(title="KnowledgeSphere AI", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def view_only(request, call_next):
    safe = request.method in ("GET", "HEAD", "OPTIONS") or request.url.path == "/api/search/semantic"
    if settings.READ_ONLY and not safe:
        return JSONResponse(status_code=403, content={"detail": "This public site is view only."})
    return await call_next(request)


app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(PyMongoError)
def mongo_error(_request, exc):
    log.error("Database error: %s", exc)
    return JSONResponse(status_code=503, content={"detail": "Database unavailable. Check that MongoDB is running."})


@app.exception_handler(ModelError)
def model_error(_request, exc):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


for module in (documents, search, graph, insights):
    app.include_router(module.router)

# In the cloud this server also serves the built website
if (settings.FRONTEND_DIR / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=settings.FRONTEND_DIR / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def website(path: str):
        if path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        return FileResponse(settings.FRONTEND_DIR / "index.html")
