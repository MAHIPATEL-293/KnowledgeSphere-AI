"""Pipeline: extract -> chunk -> embed -> store -> index graph."""
import logging
import threading
from fastapi import HTTPException
from ..config import settings
from ..database.mongo import get_app_settings, get_db
from ..utils.common import new_id, now
from .chunking_service import chunk_units
from .embedding_service import embedder
from .graph_service import rebuild_graph
from .text_extractor import extract

log = logging.getLogger("knowledgesphere")
_lock = threading.Lock()  # one document at a time keeps CPU and memory use predictable
BUSY = ["queued", "processing", "indexing"]


def queue(document_id: str) -> str:
    """Atomically claim a document so it cannot be processed twice at once."""
    db = get_db()
    claimed = db.documents.find_one_and_update(
        {"_id": document_id, "status": {"$nin": BUSY}}, {"$set": {"status": "queued", "error": None}})
    if not claimed:
        raise HTTPException(409, "Document is already being processed or does not exist")
    job_id = new_id()
    db.processing_jobs.insert_one({"_id": job_id, "document_id": document_id, "document_name": claimed["name"],
                                   "status": "queued", "stage": "Waiting", "progress": 0, "error": None,
                                   "created_at": now(), "updated_at": now()})
    return job_id


def process(document_id: str, job_id: str):
    db = get_db()

    def update(status, stage, progress, **extra):
        db.processing_jobs.update_one({"_id": job_id}, {"$set": {
            "status": status, "stage": stage, "progress": progress, "updated_at": now(), **extra}})
        db.documents.update_one({"_id": document_id}, {"$set": {"status": status}})

    with _lock:
        try:
            doc = db.documents.find_one({"_id": document_id})
            if not doc:
                return
            cfg = get_app_settings()
            update("processing", "Extracting text", 10)
            units = extract(settings.UPLOAD_DIR / doc["stored_name"], doc["extension"])
            update("processing", "Chunking", 25)
            chunks = chunk_units(units, cfg["chunk_size"], cfg["chunk_overlap"])

            vectors = []
            for start in range(0, len(chunks), 32):
                update("processing", f"Embedding {start}/{len(chunks)} chunks", 30 + int(50 * start / len(chunks)))
                vectors.extend(embedder.encode([c["text"] for c in chunks[start:start + 32]]))

            db.embeddings.delete_many({"document_id": document_id})
            db.chunks.delete_many({"document_id": document_id})
            stamp = now()
            for chunk in chunks:
                chunk.update(_id=new_id(), document_id=document_id, created_at=stamp)
            db.chunks.insert_many(chunks)
            db.embeddings.insert_many([{
                "_id": new_id(), "chunk_id": c["_id"], "document_id": document_id, "vector": v.tolist(),
                "model": settings.MODEL_NAME, "dimensions": len(v), "created_at": stamp,
            } for c, v in zip(chunks, vectors)])
            db.documents.update_one({"_id": document_id}, {"$set": {
                "chunk_count": len(chunks), "word_count": sum(len(u["text"].split()) for u in units),
                "page_count": max((u["page"] or 0 for u in units), default=0), "processed_at": stamp}})

            update("indexing", "Building knowledge graph", 85)
            stats = rebuild_graph()
            update("completed", "Completed", 100, graph=stats)
        except Exception as exc:
            log.exception("Processing failed for %s", document_id)
            db.embeddings.delete_many({"document_id": document_id})
            db.chunks.delete_many({"document_id": document_id})
            db.documents.update_one({"_id": document_id}, {"$set": {"error": str(exc), "chunk_count": 0}})
            update("failed", "Failed", 100, error=str(exc))
            try:
                rebuild_graph()  # drop any stale nodes from an earlier successful run
            except Exception:
                log.exception("Graph rebuild after failure also failed")


def process_many(jobs: list):
    for document_id, job_id in jobs:
        process(document_id, job_id)


def recover_interrupted():
    """Jobs cut off by a server restart are marked failed so they can be retried."""
    db, message = get_db(), "Interrupted by a server restart. Click Reprocess."
    db.documents.update_many({"status": {"$in": BUSY}}, {"$set": {"status": "failed", "error": message}})
    db.processing_jobs.update_many({"status": {"$in": BUSY}}, {"$set": {"status": "failed", "error": message}})
