from typing import List, Optional
from urllib.parse import quote
from fastapi import APIRouter, BackgroundTasks, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from ..config import settings
from ..controllers import document_controller as controller
from ..database.mongo import get_db
from ..models.schemas import RenameRequest
from ..services import document_processor, file_store
from ..utils.common import clean, require_document

router = APIRouter(prefix="/api", tags=["documents"])


@router.post("/documents/upload")
def upload(background: BackgroundTasks, files: List[UploadFile] = File(...)):
    results, jobs = controller.upload(files)
    if jobs:
        background.add_task(document_processor.process_many, jobs)
    return {"results": results}


@router.get("/documents")
def list_documents(page: int = Query(1, ge=1), page_size: int = Query(10, ge=1, le=200),
                   q: Optional[str] = None, extension: Optional[str] = None, status: Optional[str] = None):
    return controller.list_documents(page, page_size, q, extension, status)


@router.get("/documents/{document_id}")
def get_document(document_id: str):
    return clean(require_document(get_db(), document_id))


@router.patch("/documents/{document_id}")
def rename(document_id: str, body: RenameRequest):
    return controller.rename(document_id, body.name)


@router.delete("/documents/{document_id}")
def delete(document_id: str):
    controller.delete(document_id)
    return {"deleted": document_id}


@router.get("/documents/{document_id}/preview")
def preview(document_id: str, page: int = Query(1, ge=1), page_size: int = Query(10, ge=1, le=100),
            chunk_id: Optional[str] = None):
    return controller.preview(document_id, page, page_size, chunk_id)


@router.get("/documents/{document_id}/download")
def download(document_id: str):
    doc = require_document(get_db(), document_id)
    path = settings.UPLOAD_DIR / doc["stored_name"]
    if path.exists():
        return FileResponse(path, filename=doc["name"], media_type="application/octet-stream")
    data = file_store.load(document_id)
    if data is None:
        raise HTTPException(404, "The original file is not available")
    return Response(data, media_type="application/octet-stream",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(doc['name'])}"})


@router.post("/processing/reprocess-all")
def reprocess_all(background: BackgroundTasks):
    jobs = []
    for doc in get_db().documents.find({"status": {"$nin": document_processor.BUSY}}, {"_id": 1}):
        jobs.append((doc["_id"], document_processor.queue(doc["_id"])))
    background.add_task(document_processor.process_many, jobs)
    return {"queued": len(jobs)}


@router.post("/processing/{document_id}")
def process(document_id: str, background: BackgroundTasks):
    require_document(get_db(), document_id)
    job_id = document_processor.queue(document_id)
    background.add_task(document_processor.process, document_id, job_id)
    return {"job_id": job_id, "status": "queued"}


@router.get("/processing/{document_id}/status")
def status(document_id: str):
    db = get_db()
    doc = require_document(db, document_id)
    job = db.processing_jobs.find_one({"document_id": document_id}, sort=[("created_at", -1)])
    return {"document_id": document_id, "status": doc["status"], "error": doc.get("error"), "job": clean(job)}
