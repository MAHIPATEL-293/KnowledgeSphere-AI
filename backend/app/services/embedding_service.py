"""Local all-MiniLM-L6-v2 embeddings. After the one-time download nothing leaves the machine."""
import logging
import threading
import numpy as np
from ..config import settings

log = logging.getLogger("knowledgesphere")


class ModelError(Exception):
    pass


class OnnxModel:
    """The same MiniLM model run with ONNX Runtime (no PyTorch), for small cloud servers."""

    def __init__(self, folder):
        import onnxruntime
        from tokenizers import Tokenizer
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=256)
        self.tokenizer.enable_padding()
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 1
        options.enable_cpu_mem_arena = False
        self.session = onnxruntime.InferenceSession(str(folder / "model.onnx"), options,
                                                    providers=["CPUExecutionProvider"])

    def encode(self, texts, batch_size=8, **_):
        out = []
        for start in range(0, len(texts), min(batch_size, 8)):
            batch = self.tokenizer.encode_batch(list(texts[start:start + min(batch_size, 8)]))
            feed = {"input_ids": np.array([e.ids for e in batch], dtype=np.int64),
                    "attention_mask": np.array([e.attention_mask for e in batch], dtype=np.int64),
                    "token_type_ids": np.array([e.type_ids for e in batch], dtype=np.int64)}
            wanted = {i.name for i in self.session.get_inputs()}
            hidden = self.session.run(None, {k: v for k, v in feed.items() if k in wanted})[0]
            mask = feed["attention_mask"][..., None].astype(np.float32)
            pooled = hidden if hidden.ndim == 2 else (hidden * mask).sum(1) / np.clip(mask.sum(1), 1e-9, None)
            out.append(pooled / np.clip(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12, None))
        return np.vstack(out)


class EmbeddingService:
    def __init__(self):
        self._model = None
        self._lock = threading.Lock()
        self.status = "not_loaded"
        self.error = None

    def load(self):
        with self._lock:
            if self._model is not None:
                return self._model
            self.status, self.error = "loading", None
            try:
                if (settings.ONNX_DIR / "model.onnx").exists():
                    self._model = OnnxModel(settings.ONNX_DIR)
                else:
                    if not (settings.MODEL_DIR / "modules.json").exists():
                        raise FileNotFoundError("Model files missing. Run: python -m app.download_model")
                    from sentence_transformers import SentenceTransformer
                    self._model = SentenceTransformer(str(settings.MODEL_DIR), local_files_only=True)
                self.status = "ready"
            except Exception as exc:
                self.status, self.error = "error", str(exc)
                log.error("Embedding model failed to load: %s", exc)
                raise ModelError(f"Embedding model could not be loaded: {exc}") from exc
            return self._model

    def use_model(self, model):
        """Inject a model object with an encode() method (tests only)."""
        self._model, self.status, self.error = model, "ready", None

    def encode(self, texts: list) -> np.ndarray:
        model = self.load()
        vectors = model.encode(texts, batch_size=32, normalize_embeddings=True,
                               convert_to_numpy=True, show_progress_bar=False)
        vectors = np.asarray(vectors, dtype=np.float32)
        if vectors.ndim != 2 or vectors.shape[1] != settings.EMBEDDING_DIM:
            raise ModelError(f"Expected {settings.EMBEDDING_DIM}-dimensional vectors, got {vectors.shape}")
        return vectors


embedder = EmbeddingService()
