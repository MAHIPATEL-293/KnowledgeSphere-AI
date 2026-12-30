import hashlib
import re
import uuid
from datetime import datetime, timezone
from fastapi import HTTPException


def now():
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid.uuid4().hex


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def slug(text: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40]
    return f"{base}-{hashlib.sha1(text.lower().encode()).hexdigest()[:6]}"


def clean(doc):
    """Mongo document -> API object."""
    if doc is None:
        return None
    out = {k: v for k, v in doc.items() if k != "_id"}
    out["id"] = doc["_id"]
    return out


def require_document(db, document_id: str) -> dict:
    doc = db.documents.find_one({"_id": document_id})
    if not doc:
        raise HTTPException(404, "Document not found")
    return doc
