import hashlib
import re
import sys
from pathlib import Path
import mongomock
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import settings  # noqa: E402
from app.database import mongo  # noqa: E402
from app.services.embedding_service import embedder  # noqa: E402


class HashingModel:
    """TEST ONLY. Bag-of-words hashing so tests run without the model. Never used by the app."""
    def encode(self, texts, **_):
        out = np.zeros((len(texts), 384), dtype=np.float32)
        for row, text in enumerate(texts):
            for word in re.findall(r"[a-z]{3,}", text.lower()):
                if word not in {"the", "and", "for", "are", "with", "that", "what"}:
                    out[row, int(hashlib.md5(word.encode()).hexdigest(), 16) % 384] += 1
            out[row] /= np.linalg.norm(out[row]) or 1
        return out


@pytest.fixture
def client(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path)
    mongo.set_db(mongomock.MongoClient(tz_aware=True).db)
    embedder.use_model(HashingModel())
    mongo.save_app_settings({"chunk_size": 40, "chunk_overlap": 8, "chunk_similarity_threshold": 0.3,
                             "document_similarity_threshold": 0.2, "search_threshold": 0.1})
    with TestClient(app) as test_client:
        yield test_client
