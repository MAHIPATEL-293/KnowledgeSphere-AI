"""Document-to-document similarity computed from stored chunk embeddings."""
import numpy as np
from ..database.mongo import get_db


def load_vectors(query: dict = None):
    rows = list(get_db().embeddings.find(query or {}, {"chunk_id": 1, "document_id": 1, "vector": 1}))
    if not rows:
        return [], np.zeros((0, 384), dtype=np.float32)
    matrix = np.array([r["vector"] for r in rows], dtype=np.float32)
    matrix /= np.clip(np.linalg.norm(matrix, axis=1, keepdims=True), 1e-12, None)
    return rows, matrix


def document_similarity(a: np.ndarray, b: np.ndarray) -> float:
    """Symmetric best-match average: how well each chunk of one document is covered by the other."""
    sims = a @ b.T
    return float((sims.max(axis=1).mean() + sims.max(axis=0).mean()) / 2)


def related_documents(document_id: str, limit: int = 10) -> list:
    db = get_db()
    rows, matrix = load_vectors()
    groups = {}
    for i, row in enumerate(rows):
        groups.setdefault(row["document_id"], []).append(i)
    if document_id not in groups:
        return []
    mine = matrix[groups[document_id]]
    names = {d["_id"]: d for d in db.documents.find({"status": "completed"})}
    my_terms = set(names.get(document_id, {}).get("topics", []))

    scored = [(document_similarity(mine, matrix[idx]), other, idx)
              for other, idx in groups.items() if other != document_id and other in names]
    scored.sort(reverse=True, key=lambda s: s[0])

    results = []
    for score, other, idx in scored[:limit]:
        sims = mine @ matrix[idx].T
        excerpts, used_a, used_b = [], set(), set()
        for flat in np.argsort(sims, axis=None)[::-1]:
            i, j = (int(x) for x in np.unravel_index(flat, sims.shape))
            if i in used_a or j in used_b:
                continue
            used_a.add(i)
            used_b.add(j)
            a = db.chunks.find_one({"_id": rows[groups[document_id][i]]["chunk_id"]})
            b = db.chunks.find_one({"_id": rows[idx[j]]["chunk_id"]})
            if a and b:
                excerpts.append({"similarity": round(float(sims[i, j]), 4),
                                 "source": {"chunk_id": a["_id"], "page_number": a["page_number"], "text": a["text"]},
                                 "related": {"chunk_id": b["_id"], "page_number": b["page_number"], "text": b["text"]}})
            if len(excerpts) == 3:
                break
        common = sorted(my_terms & set(names[other].get("topics", [])))
        results.append({"document_id": other, "name": names[other]["name"], "similarity": round(score, 4),
                        "percentage": round(max(score, 0) * 100, 1), "common_topics": common, "excerpts": excerpts})
    return results
