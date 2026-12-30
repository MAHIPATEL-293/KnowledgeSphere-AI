"""Keeps a copy of each original file in MongoDB, so a cloud server can offer downloads."""
from ..database.mongo import get_db

PART = 4 * 1024 * 1024  # below MongoDB's 16 MB document limit


def save(document_id: str, data: bytes):
    db = get_db()
    db.files.delete_many({"document_id": document_id})
    db.files.insert_many([{"_id": f"{document_id}:{n}", "document_id": document_id, "n": n,
                           "data": data[start:start + PART]}
                          for n, start in enumerate(range(0, len(data), PART))])


def load(document_id: str):
    parts = list(get_db().files.find({"document_id": document_id}).sort("n", 1))
    return b"".join(bytes(p["data"]) for p in parts) if parts else None


def delete(document_id: str):
    get_db().files.delete_many({"document_id": document_id})
