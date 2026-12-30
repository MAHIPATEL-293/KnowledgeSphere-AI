"""Hybrid (meaning + exact words) search over stored chunks. Returns stored text only."""
import re
import numpy as np
from ..config import settings
from ..database.mongo import get_app_settings, get_db
from ..utils.common import new_id, now
from . import hybrid
from .embedding_service import embedder
from .keyword_extractor import STOP_WORDS
from .relationship_service import load_vectors


def _local(vector, document_ids, top_k, threshold):
    """Every stored passage with its cosine score; ranking happens in hybrid.rank."""
    rows, matrix = load_vectors({"document_id": {"$in": document_ids}} if document_ids else None)
    if not rows:
        return []
    return [(row["chunk_id"], float(score)) for row, score in zip(rows, matrix @ vector)]


def _atlas(vector, document_ids, top_k, threshold):
    stage = {"index": settings.ATLAS_INDEX, "path": "vector", "queryVector": vector.tolist(),
             "numCandidates": min(max(top_k * 20, 100), 10000), "limit": top_k}
    if document_ids:
        stage["filter"] = {"document_id": {"$in": document_ids}}
    rows = get_db().embeddings.aggregate([
        {"$vectorSearch": stage},
        {"$project": {"chunk_id": 1, "score": {"$meta": "vectorSearchScore"}}}])
    # Atlas reports (1 + cosine) / 2
    hits = [(r["chunk_id"], 2 * r["score"] - 1) for r in rows]
    return [h for h in hits if h[1] >= threshold]


def highlight_terms(query: str) -> list:
    words = re.findall(r"[A-Za-z0-9][A-Za-z0-9\-]+", query)
    return sorted({w.lower() for w in words if w.lower() not in STOP_WORDS and len(w) > 2})


def search(query: str, top_k=None, threshold=None, document_ids=None) -> dict:
    db, cfg = get_db(), get_app_settings()
    top_k = top_k or cfg["top_k"]
    threshold = cfg["search_threshold"] if threshold is None else threshold
    results = []
    if db.embeddings.count_documents({}):
        vector = embedder.encode([query])[0]
        atlas = settings.VECTOR_BACKEND == "atlas"
        hits = _atlas(vector, document_ids, top_k, threshold) if atlas else _local(vector, document_ids, top_k, threshold)
        chunks = {c["_id"]: c for c in db.chunks.find({"_id": {"$in": [h[0] for h in hits]}})}
        candidates = [(i, chunks[i]["text"], score) for i, score in hits if i in chunks]
        for chunk_id, score, matched in hybrid.rank(candidates, highlight_terms(query), threshold, top_k):
            chunk = chunks[chunk_id]
            doc = db.documents.find_one({"_id": chunk["document_id"]})
            if doc:
                results.append({"chunk_id": chunk_id, "document_id": doc["_id"], "document_name": doc["name"],
                                "text": chunk["text"], "page_number": chunk["page_number"],
                                "section": chunk.get("section"), "chunk_index": chunk["chunk_index"],
                                "score": round(score, 4), "matched": matched})
    if not settings.READ_ONLY:
        db.search_history.insert_one({"_id": new_id(), "query": query, "top_k": top_k, "threshold": threshold,
                                  "document_ids": document_ids or [], "result_count": len(results),
                                  "top_score": results[0]["score"] if results else None, "created_at": now()})
    return {"query": query, "results": results, "highlight_terms": highlight_terms(query),
            "threshold": threshold, "top_k": top_k}
