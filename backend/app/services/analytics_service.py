"""Every number here is aggregated from MongoDB records."""
from collections import Counter
from ..config import settings
from ..database.mongo import get_db
from ..utils.common import clean
from .embedding_service import embedder
from .semantic_search import highlight_terms

SEMANTIC_EDGES = ["CHUNK_SIMILAR_TO_CHUNK", "DOCUMENT_RELATED_TO_DOCUMENT", "TOPIC_RELATED_TO_TOPIC"]


def _by_day(collection, field):
    days = Counter(r[field].strftime("%Y-%m-%d") for r in collection.find({}, {field: 1}))
    return [{"date": d, "count": n} for d, n in sorted(days.items())]


def _group(collection, field):
    counts = Counter(r.get(field) for r in collection.find({}, {field: 1}))
    return [{"name": k, "value": v} for k, v in counts.most_common()]


def top_topics(limit=10):
    counts = Counter()
    for doc in get_db().documents.find({}, {"keywords": 1}):
        for k in doc.get("keywords", []):
            counts[k["term"]] += k["count"]
    return [{"name": t, "value": n} for t, n in counts.most_common(limit)]


def dashboard():
    db = get_db()
    return {
        "totals": {
            "documents": db.documents.count_documents({}),
            "processed": db.documents.count_documents({"status": "completed"}),
            "chunks": db.chunks.count_documents({}),
            "embeddings": db.embeddings.count_documents({}),
            "relationships": db.knowledge_edges.count_documents({"type": {"$in": SEMANTIC_EDGES}}),
            "nodes": db.knowledge_nodes.count_documents({}),
        },
        "recent_documents": [clean(d) for d in db.documents.find({}, {"keywords": 0}).sort("uploaded_at", -1).limit(5)],
        "recent_searches": [] if settings.READ_ONLY else [
            clean(s) for s in db.search_history.find().sort("created_at", -1).limit(5)],
        "status": _group(db.documents, "status"),
        "node_types": _group(db.knowledge_nodes, "type"),
        "edge_types": _group(db.knowledge_edges, "type"),
        "activity": [clean(j) for j in db.processing_jobs.find().sort("created_at", -1).limit(6)],
    }


def documents():
    db = get_db()
    searched = Counter()
    for s in [] if settings.READ_ONLY else db.search_history.find({}, {"query": 1}):
        searched.update(highlight_terms(s["query"]))
    connected = Counter()
    for e in db.knowledge_edges.find({"type": "DOCUMENT_RELATED_TO_DOCUMENT"}):
        connected.update((e["source"], e["target"]))
    names = {f"doc:{d['_id']}": d["name"] for d in db.documents.find({}, {"name": 1})}
    nodes = {r["date"]: r["count"] for r in _by_day(db.knowledge_nodes, "created_at")}
    edges = {r["date"]: r["count"] for r in _by_day(db.knowledge_edges, "created_at")}
    growth, n, e = [], 0, 0
    for day in sorted(set(nodes) | set(edges)):
        n, e = n + nodes.get(day, 0), e + edges.get(day, 0)
        growth.append({"date": day, "nodes": n, "edges": e})
    return {
        "uploads": _by_day(db.documents, "uploaded_at"),
        "types": _group(db.documents, "extension"),
        "total_chunks": db.chunks.count_documents({}),
        "top_topics": top_topics(),
        "searched_keywords": [{"name": k, "value": v} for k, v in searched.most_common(10)],
        "connected_documents": [{"name": names.get(k, k), "value": v} for k, v in connected.most_common(10)],
        "graph_growth": growth,
    }


def embeddings():
    db = get_db()
    per_doc = Counter(r["document_id"] for r in db.embeddings.find({}, {"document_id": 1}))
    names = {d["_id"]: d["name"] for d in db.documents.find({}, {"name": 1})}
    return {
        "total": db.embeddings.count_documents({}),
        "dimensions": settings.EMBEDDING_DIM,
        "model": settings.MODEL_NAME,
        "model_status": embedder.status,
        "by_day": _by_day(db.embeddings, "created_at"),
        "by_document": [{"name": names.get(k, k), "value": v} for k, v in per_doc.most_common(10)],
        "jobs": _group(db.processing_jobs, "status"),
    }
