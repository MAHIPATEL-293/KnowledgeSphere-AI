from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from ..database.mongo import get_db
from ..services.graph_service import rebuild_graph
from ..services.relationship_service import related_documents
from ..utils.common import clean, require_document

router = APIRouter(prefix="/api", tags=["graph"])
ORDER = {"document": 0, "topic": 1, "chunk": 2}


def _payload(nodes, limit):
    nodes.sort(key=lambda n: (ORDER[n["type"]], -n["degree"]))
    total, nodes = len(nodes), nodes[:limit]
    ids = [n["_id"] for n in nodes]
    edges = get_db().knowledge_edges.find({"source": {"$in": ids}, "target": {"$in": ids}})
    return {"nodes": [clean(n) for n in nodes], "edges": [clean(e) for e in edges],
            "total_nodes": total, "truncated": total > len(nodes)}


@router.get("/graph")
def graph(limit: int = Query(400, ge=10, le=2000), types: str = "document,topic,chunk"):
    return _payload(list(get_db().knowledge_nodes.find({"type": {"$in": types.split(",")}})), limit)


@router.get("/graph/document/{document_id}")
def document_graph(document_id: str, limit: int = Query(300, ge=10, le=2000)):
    db = get_db()
    require_document(db, document_id)
    own = [f"doc:{document_id}"] + [n["_id"] for n in db.knowledge_nodes.find({"document_id": document_id})]
    ids = set(own)
    for e in db.knowledge_edges.find({"$or": [{"source": {"$in": own}}, {"target": {"$in": own}}]}):
        ids |= {e["source"], e["target"]}
    return _payload(list(db.knowledge_nodes.find({"_id": {"$in": list(ids)}})), limit)


@router.get("/graph/node/{node_id}")
def node(node_id: str):
    db = get_db()
    found = db.knowledge_nodes.find_one({"_id": node_id})
    if not found:
        raise HTTPException(404, "Node not found")
    edges = list(db.knowledge_edges.find({"$or": [{"source": node_id}, {"target": node_id}]}))
    others = {e["target"] if e["source"] == node_id else e["source"] for e in edges}
    lookup = {n["_id"]: n for n in db.knowledge_nodes.find({"_id": {"$in": list(others)}})}
    neighbours = []
    for e in sorted(edges, key=lambda e: -e["weight"]):
        other = lookup.get(e["target"] if e["source"] == node_id else e["source"])
        if other:
            neighbours.append({"id": other["_id"], "label": other["label"], "type": other["type"],
                               "relationship": e["type"], "weight": e["weight"]})
    return {"node": clean(found), "neighbours": neighbours}


@router.get("/graph/relationships")
def relationships(type: Optional[str] = None, page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=500)):
    db, query = get_db(), ({"type": type} if type else {})
    cursor = db.knowledge_edges.find(query).sort("_id", 1).skip((page - 1) * page_size).limit(page_size)
    return {"items": [clean(e) for e in cursor], "total": db.knowledge_edges.count_documents(query)}


@router.post("/graph/rebuild")
def rebuild():
    return rebuild_graph()


@router.get("/relationships/document/{document_id}")
def relationships_for(document_id: str, limit: int = Query(10, ge=1, le=50)):
    doc = require_document(get_db(), document_id)
    return {"document": {"id": doc["_id"], "name": doc["name"]}, "related": related_documents(document_id, limit)}
