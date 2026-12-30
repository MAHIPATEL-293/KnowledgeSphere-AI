"""Write a read-only snapshot of the library for static hosting:  python -m app.export_static <dist folder>"""
import json
import shutil
import sys
from datetime import datetime
from pathlib import Path
import numpy as np
from .config import settings
from .database.mongo import get_app_settings, get_db
from .routes import insights
from .services import analytics_service
from .services.relationship_service import related_documents
from .utils.common import clean


def _json(value):
    if isinstance(value, datetime):
        return value.isoformat()
    raise TypeError(f"Cannot export {type(value)}")


def export(dist: Path):
    settings.READ_ONLY = True  # leaves search history out of the public copy
    db = get_db()
    documents = [clean(d) for d in db.documents.find({"status": "completed"}).sort("uploaded_at", -1)]
    ids = [d["id"] for d in documents]
    chunks = [clean(c) for c in db.chunks.find({"document_id": {"$in": ids}}).sort([("document_id", 1), ("chunk_index", 1)])]
    stored = {r["chunk_id"]: r["vector"] for r in db.embeddings.find({"document_id": {"$in": ids}})}
    chunks = [c for c in chunks if c["id"] in stored]

    topics, details = [], {}
    for node in db.knowledge_nodes.find({"type": "topic"}).sort([("frequency", -1), ("label", 1)]):
        detail = insights.topic_documents(node["_id"])
        details[node["_id"]] = detail
        topics.append({"id": node["_id"], "label": node["label"], "kind": node["kind"],
                       "frequency": node["frequency"], "document_count": len(detail["documents"])})

    files = {}
    (dist / "files").mkdir(parents=True, exist_ok=True)
    for doc in documents:
        source = settings.UPLOAD_DIR / doc["stored_name"]
        if source.exists():
            shutil.copy(source, dist / "files" / doc["stored_name"])
            files[doc["id"]] = f"/files/{doc['stored_name']}"

    data = {
        "settings": {**get_app_settings(), "max_file_mb": settings.MAX_FILE_MB, "vector_backend": "in your browser",
                     "use_spacy": settings.USE_SPACY, "model": settings.MODEL_NAME},
        "documents": documents, "chunks": chunks, "files": files,
        "nodes": [clean(n) for n in db.knowledge_nodes.find()],
        "edges": [clean(e) for e in db.knowledge_edges.find()],
        "related": {i: related_documents(i, 10) for i in ids},
        "topics": topics, "topicDetails": details,
        "dashboard": analytics_service.dashboard(),
        "documentAnalytics": analytics_service.documents(),
        "embeddingAnalytics": {**analytics_service.embeddings(), "model_status": "ready"},
    }
    (dist / "data").mkdir(exist_ok=True)
    (dist / "data" / "library.json").write_text(json.dumps(data, default=_json), encoding="utf-8")
    np.array([stored[c["id"]] for c in chunks], dtype="<f4").tofile(dist / "data" / "vectors.bin")
    # every page address should open the app; files are served as they are
    (dist / "_redirects").write_text("/*    /index.html   200\n", encoding="ascii")
    print(f"Exported {len(documents)} documents and {len(chunks)} passages:")
    for doc in documents:
        print("  -", doc["name"])
    return len(documents)


if __name__ == "__main__":
    if len(sys.argv) != 2 or not (Path(sys.argv[1]) / "index.html").exists():
        sys.exit("Give the built website folder (the one containing index.html).")
    if not export(Path(sys.argv[1])):
        sys.exit("There are no processed documents to publish.")
