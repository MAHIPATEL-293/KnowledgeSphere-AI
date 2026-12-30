import io
import logging
import re
import zipfile
from pathlib import Path
from fastapi import HTTPException, UploadFile
from pymongo.errors import DuplicateKeyError
from ..config import settings
from ..database.mongo import get_db
from ..services import document_processor, file_store
from ..services.graph_service import rebuild_graph
from ..utils.common import clean, new_id, now, require_document, sha256


def _validate(extension: str, data: bytes):
    if extension not in settings.ALLOWED_EXTENSIONS:
        raise ValueError("Unsupported file type. Upload PDF, DOCX, TXT, PNG or JPG.")
    if not data:
        raise ValueError("The file is empty.")
    if len(data) > settings.MAX_FILE_MB * 1024 * 1024:
        raise ValueError(f"File is larger than {settings.MAX_FILE_MB} MB.")
    if extension == ".pdf" and b"%PDF" not in data[:1024]:
        raise ValueError("File content is not a valid PDF.")
    if extension == ".png" and not data.startswith(b"\x89PNG"):
        raise ValueError("File content is not a valid PNG image.")
    if extension in (".jpg", ".jpeg") and not data.startswith(b"\xff\xd8\xff"):
        raise ValueError("File content is not a valid JPG image.")
    if extension == ".docx":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if "word/document.xml" not in z.namelist():
                    raise ValueError("File content is not a valid DOCX.")
                if sum(i.file_size for i in z.infolist()) > 300 * 1024 * 1024:
                    raise ValueError("DOCX expands to an unreasonable size.")
        except zipfile.BadZipFile:
            raise ValueError("File content is not a valid DOCX.")


def upload(files: list):
    db, results, jobs = get_db(), [], []
    if len(files) > 20:
        raise HTTPException(400, "Upload at most 20 files at a time.")
    settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    for file in files:
        name = Path((file.filename or "unnamed").replace("\\", "/")).name
        extension = Path(name).suffix.lower()
        data = file.file.read(settings.MAX_FILE_MB * 1024 * 1024 + 1)
        try:
            _validate(extension, data)
        except ValueError as exc:
            results.append({"filename": name, "status": "rejected", "message": str(exc)})
            continue
        digest = sha256(data)
        existing = db.documents.find_one({"file_hash": digest})
        if existing:
            results.append({"filename": name, "status": "duplicate", "document_id": existing["_id"],
                            "message": f"Same content already uploaded as '{existing['name']}'."})
            continue
        doc_id = new_id()
        stored = f"{doc_id}{extension}"
        (settings.UPLOAD_DIR / stored).write_bytes(data)
        try:
            db.documents.insert_one({
                "_id": doc_id, "name": name, "original_name": name, "stored_name": stored, "extension": extension,
                "size": len(data), "file_hash": digest, "status": "uploaded", "error": None, "keywords": [],
                "chunk_count": 0, "word_count": 0, "page_count": 0, "uploaded_at": now(), "processed_at": None})
        except DuplicateKeyError:
            (settings.UPLOAD_DIR / stored).unlink(missing_ok=True)
            results.append({"filename": name, "status": "duplicate", "message": "Already uploaded."})
            continue
        file_store.save(doc_id, data)
        jobs.append((doc_id, document_processor.queue(doc_id)))
        results.append({"filename": name, "status": "accepted", "document_id": doc_id, "message": "Processing started."})
    return results, jobs


def list_documents(page, page_size, q, extension, status):
    db, query = get_db(), {}
    if q:
        query["name"] = {"$regex": re.escape(q), "$options": "i"}
    if extension:
        query["extension"] = extension
    if status:
        query["status"] = status
    total = db.documents.count_documents(query)
    cursor = db.documents.find(query).sort("uploaded_at", -1).skip((page - 1) * page_size).limit(page_size)
    return {"items": [clean(d) for d in cursor], "total": total, "page": page, "page_size": page_size}


def preview(document_id, page, page_size, chunk_id):
    db = get_db()
    doc = require_document(db, document_id)
    if chunk_id:
        target = db.chunks.find_one({"_id": chunk_id, "document_id": document_id})
        if target:
            page = target["chunk_index"] // page_size + 1
    total = db.chunks.count_documents({"document_id": document_id})
    cursor = db.chunks.find({"document_id": document_id}).sort("chunk_index", 1) \
        .skip((page - 1) * page_size).limit(page_size)
    return {"document": clean(doc), "chunks": [clean(c) for c in cursor], "total": total,
            "page": page, "page_size": page_size}


def rename(document_id, name):
    db = get_db()
    doc = require_document(db, document_id)
    name = name.strip()
    if not name or any(c in name for c in '\\/:*?"<>|') or any(ord(c) < 32 for c in name):
        raise HTTPException(400, 'Name is empty or contains characters such as \\ / : * ? " < > |')
    if not name.lower().endswith(doc["extension"]):
        name += doc["extension"]
    db.documents.update_one({"_id": document_id}, {"$set": {"name": name}})
    rebuild_graph()
    return clean(db.documents.find_one({"_id": document_id}))


def delete(document_id):
    db = get_db()
    doc = require_document(db, document_id)
    if doc["status"] in document_processor.BUSY:
        raise HTTPException(409, "Wait for processing to finish before deleting.")
    db.embeddings.delete_many({"document_id": document_id})
    db.chunks.delete_many({"document_id": document_id})
    db.processing_jobs.delete_many({"document_id": document_id})
    db.documents.delete_one({"_id": document_id})
    file_store.delete(document_id)
    try:
        (settings.UPLOAD_DIR / doc["stored_name"]).unlink(missing_ok=True)
    except OSError as exc:  # Windows keeps files locked while they are being downloaded
        logging.getLogger("knowledgesphere").warning("Could not remove file: %s", exc)
    rebuild_graph()
