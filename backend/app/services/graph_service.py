"""Build the knowledge graph with NetworkX from stored chunks, vectors and keywords."""
import re
import threading
from collections import Counter, defaultdict
from itertools import combinations
import networkx as nx
import numpy as np
from ..database.mongo import get_app_settings, get_db
from ..utils.common import now, slug
from .keyword_extractor import extract_keywords
from .relationship_service import document_similarity, load_vectors

_lock = threading.Lock()


def _similar_pairs(rows, matrix, chunk_index, threshold, neighbours=5, block=512):
    pairs = {}
    for start in range(0, len(rows), block):
        sims = matrix[start:start + block] @ matrix.T  # processed in blocks to bound memory
        for offset, row in enumerate(sims):
            i, kept = start + offset, 0
            for j in np.argsort(row)[::-1]:
                if row[j] < threshold or kept >= neighbours:
                    break
                j = int(j)
                same_doc = rows[i]["document_id"] == rows[j]["document_id"]
                # neighbouring chunks overlap, so their similarity is not informative
                if i == j or (same_doc and abs(chunk_index[rows[i]["chunk_id"]] - chunk_index[rows[j]["chunk_id"]]) <= 1):
                    continue
                pairs[tuple(sorted((i, j)))] = float(row[j])
                kept += 1
    return pairs


def build_graph() -> nx.Graph:
    db, cfg = get_db(), get_app_settings()
    documents = {d["_id"]: d for d in db.documents.find({"status": {"$in": ["completed", "indexing"]}})}
    chunks = [c for c in db.chunks.find().sort([("document_id", 1), ("chunk_index", 1)])
              if c["document_id"] in documents]
    by_doc = defaultdict(list)
    for chunk in chunks:
        by_doc[chunk["document_id"]].append(chunk)
    keywords = extract_keywords({d: [c["text"] for c in cs] for d, cs in by_doc.items()},
                                cfg["keywords_per_document"])

    graph = nx.Graph()
    for doc_id, doc in documents.items():
        graph.add_node(f"doc:{doc_id}", type="document", label=doc["name"], document_id=doc_id,
                       chunk_count=len(by_doc[doc_id]))
        db.documents.update_one({"_id": doc_id}, {"$set": {"keywords": keywords.get(doc_id, [])}})

    topics = {}
    for items in keywords.values():
        for item in items:
            topics.setdefault(item["term"], item)
    patterns = {t: re.compile(rf"(?<![\w-]){re.escape(t)}(?![\w-])") for t in topics}
    for term, item in topics.items():
        graph.add_node(f"topic:{slug(term)}", type="topic", label=item.get("label", term),
                       kind=item["kind"], frequency=0)

    cooccur, topic_count, doc_terms = Counter(), Counter(), defaultdict(set)
    for chunk in chunks:
        node = f"chunk:{chunk['_id']}"
        name = documents[chunk["document_id"]]["name"]
        graph.add_node(node, type="chunk", label=f"{name} #{chunk['chunk_index'] + 1}",
                       document_id=chunk["document_id"], chunk_id=chunk["_id"],
                       page_number=chunk["page_number"], preview=chunk["text"][:400])
        graph.add_edge(f"doc:{chunk['document_id']}", node, type="DOCUMENT_CONTAINS_CHUNK", weight=1.0)
        lowered = " ".join(chunk["text"].lower().split())
        present = []
        for term, pattern in patterns.items():
            hits = len(pattern.findall(lowered))
            if hits:
                topic = f"topic:{slug(term)}"
                present.append(topic)
                doc_terms[chunk["document_id"]].add(term)
                graph.nodes[topic]["frequency"] += hits
                topic_count[topic] += 1
                graph.add_edge(node, topic, type="CHUNK_CONTAINS_TOPIC", weight=float(hits))
        cooccur.update(combinations(sorted(present), 2))

    for doc_id in documents:
        db.documents.update_one({"_id": doc_id}, {"$set": {"topics": sorted(doc_terms[doc_id])}})

    # strongest topic pairs only, at most 5 per topic
    per_topic = Counter()
    scored = sorted(((n / (topic_count[a] + topic_count[b] - n), n, a, b)
                     for (a, b), n in cooccur.items() if n >= 2), reverse=True)
    for jaccard, n, a, b in scored:
        if per_topic[a] < 5 and per_topic[b] < 5:
            per_topic.update((a, b))
            graph.add_edge(a, b, type="TOPIC_RELATED_TO_TOPIC", weight=round(jaccard, 4), shared_chunks=n)

    rows, matrix = load_vectors({"document_id": {"$in": list(documents)}})
    chunk_index = {c["_id"]: c["chunk_index"] for c in chunks}
    keep = [i for i, r in enumerate(rows) if r["chunk_id"] in chunk_index]
    rows, matrix = [rows[i] for i in keep], matrix[keep]
    for (i, j), score in _similar_pairs(rows, matrix, chunk_index, cfg["chunk_similarity_threshold"]).items():
        graph.add_edge(f"chunk:{rows[i]['chunk_id']}", f"chunk:{rows[j]['chunk_id']}",
                       type="CHUNK_SIMILAR_TO_CHUNK", weight=round(score, 4))

    groups = defaultdict(list)
    for i, row in enumerate(rows):
        groups[row["document_id"]].append(i)
    for a, b in combinations(sorted(groups), 2):
        score = document_similarity(matrix[groups[a]], matrix[groups[b]])
        common = sorted(doc_terms[a] & doc_terms[b])
        threshold = cfg["document_similarity_threshold"]
        if score >= threshold or (len(common) >= 3 and score >= threshold / 2):
            graph.add_edge(f"doc:{a}", f"doc:{b}", type="DOCUMENT_RELATED_TO_DOCUMENT",
                           weight=round(score, 4), common_topics=common)
    return graph


def rebuild_graph() -> dict:
    """Recompute and persist. created_at is preserved so growth can be charted."""
    with _lock:
        db, graph, stamp = get_db(), build_graph(), now()
        old_nodes = {n["_id"]: n["created_at"] for n in db.knowledge_nodes.find({}, {"created_at": 1})}
        old_edges = {e["_id"]: e["created_at"] for e in db.knowledge_edges.find({}, {"created_at": 1})}
        nodes = [{"_id": n, **data, "degree": graph.degree(n), "created_at": old_nodes.get(n, stamp)}
                 for n, data in graph.nodes(data=True)]
        edges = []
        for u, v, data in graph.edges(data=True):
            a, b = sorted((u, v))
            if data["type"] == "DOCUMENT_CONTAINS_CHUNK":
                a, b = (u, v) if u.startswith("doc:") else (v, u)
            elif data["type"] == "CHUNK_CONTAINS_TOPIC":
                a, b = (u, v) if u.startswith("chunk:") else (v, u)
            key = f"{data['type']}|{a}|{b}"
            edges.append({"_id": key, "source": a, "target": b, **data, "created_at": old_edges.get(key, stamp)})
        db.knowledge_nodes.delete_many({})
        db.knowledge_edges.delete_many({})
        if nodes:
            db.knowledge_nodes.insert_many(nodes)
        if edges:
            db.knowledge_edges.insert_many(edges)
        return {"nodes": len(nodes), "edges": len(edges)}
