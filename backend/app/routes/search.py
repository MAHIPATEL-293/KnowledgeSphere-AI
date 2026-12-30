from fastapi import APIRouter, Query
from ..config import settings
from ..database.mongo import get_db
from ..models.schemas import SearchRequest
from ..services import semantic_search
from ..utils.common import clean

router = APIRouter(prefix="/api/search", tags=["search"])


@router.post("/semantic")
def semantic(body: SearchRequest):
    return semantic_search.search(body.query.strip(), body.top_k, body.threshold, body.document_ids)


@router.get("/history")
def history(page: int = Query(1, ge=1), page_size: int = Query(10, ge=1, le=100)):
    if settings.READ_ONLY:
        return {"items": [], "total": 0}
    db = get_db()
    cursor = db.search_history.find().sort("created_at", -1).skip((page - 1) * page_size).limit(page_size)
    return {"items": [clean(s) for s in cursor], "total": db.search_history.count_documents({})}


@router.delete("/history")
def clear_history():
    return {"deleted": get_db().search_history.delete_many({}).deleted_count}
