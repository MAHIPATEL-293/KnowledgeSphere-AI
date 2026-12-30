"""Keywords and entities from TF-IDF, frequency and rules. No generative models."""
import re
from collections import Counter, defaultdict
import numpy as np
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from ..config import settings

EXTRA_STOP = {"also", "used", "using", "use", "uses", "may", "might", "one", "two", "new", "example", "page",
              "chapter", "section", "figure", "table", "et", "al", "various", "based", "like", "many",
              "make", "makes", "including", "include", "includes", "called", "different", "important"}
STOP_WORDS = frozenset(ENGLISH_STOP_WORDS) | EXTRA_STOP
TOKEN = r"(?u)\b[a-zA-Z][a-zA-Z\-]{2,}\b"
_nlp = None


def _spacy_entities(text):
    global _nlp
    if _nlp is None:
        import spacy
        _nlp = spacy.load("en_core_web_sm")
    wanted = {"ORG", "PERSON", "GPE", "PRODUCT", "EVENT", "LAW", "LOC"}
    return [e.text.strip() for e in _nlp(text[:200000]).ents if e.label_ in wanted]


def rule_entities(text: str) -> list:
    """Acronyms (SQL, NPK) and capitalised phrases (Universal Soil Loss Equation)."""
    found = re.findall(r"\b[A-Z][A-Z0-9]{1,7}\b", text)
    for match in re.findall(r"\b(?:[A-Z][a-z]+[ \t]+){1,3}[A-Z][a-z]+\b", text):
        words = match.split()
        while words and words[0].lower() in STOP_WORDS:
            words.pop(0)
        if len(words) > 1:
            found.append(" ".join(words))
    return [f for f in found if f.lower() not in STOP_WORDS]


def extract_keywords(chunks_by_doc: dict, per_document: int) -> dict:
    """{doc_id: [chunk texts]} -> {doc_id: [{term, score, count, kind}]}"""
    texts, owners = [], []
    for doc_id, chunks in chunks_by_doc.items():
        texts += chunks
        owners += [doc_id] * len(chunks)
    if not texts:
        return {}
    vectorizer = TfidfVectorizer(stop_words=list(STOP_WORDS), ngram_range=(1, 2),
                                 token_pattern=TOKEN, sublinear_tf=True, max_features=20000)
    try:
        matrix = vectorizer.fit_transform(texts)
    except ValueError:  # nothing but stop words
        return {d: [] for d in chunks_by_doc}
    terms = vectorizer.get_feature_names_out()
    rows = defaultdict(list)
    for i, owner in enumerate(owners):
        rows[owner].append(i)

    result = {}
    for doc_id, chunks in chunks_by_doc.items():
        text = "\n".join(chunks)
        lowered = " ".join(text.lower().split())
        scores = np.asarray(matrix[rows[doc_id]].sum(axis=0)).ravel()
        picked = []
        for idx in scores.argsort()[::-1][: per_document * 6]:
            term = terms[idx]
            count = len(re.findall(rf"(?<![\w-]){re.escape(term)}(?![\w-])", lowered))
            if not scores[idx] or not count or (" " in term and count < 2):
                continue
            # skip near-duplicates such as "soil" when "soil erosion" is already chosen
            if any(f" {term} " in f" {p['term']} " or f" {p['term']} " in f" {term} "
                   or term.rstrip("s") == p["term"].rstrip("s") for p in picked):
                continue
            picked.append({"term": term, "score": round(float(scores[idx]), 4), "count": count, "kind": "keyword"})
            if len(picked) >= per_document:
                break
        entities = rule_entities(text)
        if settings.USE_SPACY:
            entities += _spacy_entities(text)
        have, added = {p["term"] for p in picked}, 0
        for name, count in Counter(entities).most_common():
            if added >= 5:
                break
            if count >= 2 and name.lower() not in have:
                picked.append({"term": name.lower(), "label": name, "score": 0.0, "count": count, "kind": "entity"})
                have.add(name.lower())
                added += 1
        result[doc_id] = picked
    return result
