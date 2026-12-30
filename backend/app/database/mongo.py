"""MongoDB connection, indexes and user-adjustable settings."""
from pymongo import ASCENDING, DESCENDING, MongoClient
from ..config import settings

_db = None

DEFAULTS = {
    "chunk_size": 170, "chunk_overlap": 30, "top_k": 8, "search_threshold": 0.25,
    "chunk_similarity_threshold": 0.60, "document_similarity_threshold": 0.45,
    "keywords_per_document": 12,
}


def get_db():
    global _db
    if _db is None:
        _db = MongoClient(settings.MONGO_URI, serverSelectionTimeoutMS=5000, tz_aware=True)[settings.MONGO_DB]
    return _db


def set_db(db):
    """Used by the tests to inject a database."""
    global _db
    _db = db


def ensure_indexes():
    db = get_db()
    db.documents.create_index("file_hash", unique=True)
    db.documents.create_index([("uploaded_at", DESCENDING)])
    db.documents.create_index("status")
    db.documents.create_index("name")
    db.chunks.create_index([("document_id", ASCENDING), ("chunk_index", ASCENDING)], unique=True)
    db.embeddings.create_index("chunk_id", unique=True)
    db.embeddings.create_index("document_id")
    db.knowledge_nodes.create_index("type")
    db.knowledge_nodes.create_index("document_id")
    db.knowledge_edges.create_index("source")
    db.knowledge_edges.create_index("target")
    db.knowledge_edges.create_index("type")
    db.search_history.create_index([("created_at", DESCENDING)])
    db.processing_jobs.create_index([("document_id", ASCENDING), ("created_at", DESCENDING)])


def get_app_settings() -> dict:
    stored = get_db().settings.find_one({"_id": "app"}) or {}
    return {k: stored.get(k, v) for k, v in DEFAULTS.items()}


def save_app_settings(values: dict) -> dict:
    get_db().settings.update_one({"_id": "app"}, {"$set": values}, upsert=True)
    return get_app_settings()
