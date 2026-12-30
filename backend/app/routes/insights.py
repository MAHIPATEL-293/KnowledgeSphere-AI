"""Topics, analytics, settings and health."""
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from ..config import settings
from ..database.mongo import get_app_settings, get_db, save_app_settings
from ..models.schemas import SettingsUpdate
from ..services import analytics_service
from ..services.embedding_service import ModelError, embedder
from ..services.graph_service import rebuild_graph
from ..utils.common import clean

router = APIRouter(prefix="/api", tags=["insights"])


def _documents_for(topic_id):
    """document_id -> chunk nodes mentioning the topic."""
    db = get_db()
    chunk_nodes = [e["source"] for e in db.knowledge_edges.find(
        {"target": topic_id, "type": "CHUNK_CONTAINS_TOPIC"})]
    found = {}
    for n in db.knowledge_nodes.find({"_id": {"$in": chunk_nodes}}):
        found.setdefault(n["document_id"], []).append(n)
    return found


@router.get("/topics")
def topics(q: Optional[str] = None, page: int = Query(1, ge=1), page_size: int = Query(24, ge=1, le=100)):
    db = get_db()
    nodes = [n for n in db.knowledge_nodes.find({"type": "topic"}) if not q or q.lower() in n["label"].lower()]
    nodes.sort(key=lambda n: (-n["frequency"], n["label"]))
    items = [{"id": n["_id"], "label": n["label"], "kind": n["kind"], "frequency": n["frequency"],
              "document_count": len(_documents_for(n["_id"]))}
             for n in nodes[(page - 1) * page_size: page * page_size]]
    return {"items": items, "total": len(nodes)}


@router.get("/topics/{topic_id}/documents")
def topic_documents(topic_id: str):
    db = get_db()
    topic = db.knowledge_nodes.find_one({"_id": topic_id, "type": "topic"})
    if not topic:
        raise HTTPException(404, "Topic not found")
    documents = []
    for doc_id, chunks in _documents_for(topic_id).items():
        doc = db.documents.find_one({"_id": doc_id})
        if doc:
            documents.append({"id": doc_id, "name": doc["name"], "matching_chunks": len(chunks),
                              "first_chunk_id": chunks[0]["chunk_id"], "excerpt": chunks[0]["preview"]})
    documents.sort(key=lambda d: -d["matching_chunks"])
    edges = db.knowledge_edges.find(
        {"type": "TOPIC_RELATED_TO_TOPIC", "$or": [{"source": topic_id}, {"target": topic_id}]})
    ids = {topic_id}
    for e in edges:
        ids |= {e["source"], e["target"]}
    nodes = list(db.knowledge_nodes.find({"_id": {"$in": list(ids)}}))
    all_edges = db.knowledge_edges.find(
        {"type": "TOPIC_RELATED_TO_TOPIC", "source": {"$in": list(ids)}, "target": {"$in": list(ids)}})
    return {"topic": clean(topic), "documents": documents,
            "related": [{"id": n["_id"], "label": n["label"]} for n in nodes if n["_id"] != topic_id],
            "graph": {"nodes": [clean(n) for n in nodes], "edges": [clean(e) for e in all_edges]}}


@router.get("/analytics/dashboard")
def dashboard():
    return analytics_service.dashboard()


@router.get("/analytics/documents")
def document_analytics():
    return analytics_service.documents()


@router.get("/analytics/embeddings")
def embedding_analytics():
    return analytics_service.embeddings()


@router.get("/settings")
def read_settings():
    return {**get_app_settings(), "max_file_mb": settings.MAX_FILE_MB, "vector_backend": settings.VECTOR_BACKEND,
            "use_spacy": settings.USE_SPACY, "model": settings.MODEL_NAME}


@router.put("/settings")
def write_settings(body: SettingsUpdate):
    before = get_app_settings()
    after = save_app_settings(body.model_dump())
    graph_keys = ("chunk_similarity_threshold", "document_similarity_threshold", "keywords_per_document")
    if any(before[k] != after[k] for k in graph_keys):
        rebuild_graph()
    return read_settings()


@router.get("/health")
def health():
    try:
        get_db().command("ping")
        database = "connected"
    except Exception:
        database = "unreachable"
    return {"database": database, "model": embedder.status, "model_error": embedder.error}


@router.post("/model/load")
def load_model():
    try:
        embedder.load()
    except ModelError as exc:
        raise HTTPException(503, str(exc))
    return {"model": embedder.status}
