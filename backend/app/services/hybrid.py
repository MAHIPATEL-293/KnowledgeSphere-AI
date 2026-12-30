"""Hybrid ranking: meaning (cosine similarity) plus exact words (BM25). No generative models."""
import math
import re
from collections import Counter

KEYWORD_WEIGHT = 0.3


def words(text: str) -> list:
    return re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)*", text.lower())


def keyword_scores(texts: list, terms: list) -> list:
    """For each text: (BM25 score, list of query terms it contains)."""
    counts = [Counter(words(t)) for t in texts]
    lengths = [sum(c.values()) for c in counts]
    average = (sum(lengths) / len(lengths)) if lengths else 1
    seen = {t: sum(1 for c in counts if c[t]) for t in terms}
    result = []
    for count, length in zip(counts, lengths):
        score, found = 0.0, []
        for term in terms:
            tf = count[term]
            if not tf:
                continue
            found.append(term)
            idf = math.log(1 + (len(texts) - seen[term] + 0.5) / (seen[term] + 0.5))
            score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / (average or 1)))
        result.append((score, found))
    return result


def rank(candidates: list, terms: list, threshold: float, top_k: int) -> list:
    """candidates: (chunk_id, text, cosine). Returns (chunk_id, cosine, matched terms), best first."""
    scored = keyword_scores([text for _, text, _ in candidates], terms)
    best = max((s for s, _ in scored), default=0) or 1
    ranked = []
    for (chunk_id, _, cosine), (score, found) in zip(candidates, scored):
        coverage = len(found) / len(terms) if terms else 0
        # a passage containing every searched word is kept even when its meaning score is low
        if cosine < threshold and coverage < 1:
            continue
        ranked.append((cosine + KEYWORD_WEIGHT * coverage * score / best, chunk_id, cosine, found))
    ranked.sort(key=lambda r: r[0], reverse=True)
    return [(chunk_id, cosine, found) for _, chunk_id, cosine, found in ranked[:top_k]]
