"""Environment configuration. Secrets live only in backend/.env, never in the frontend."""
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BASE_DIR / ".env")

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
MONGO_DB = os.getenv("MONGO_DB", "knowledgesphere")
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", str(BASE_DIR / "uploads")))
MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"
MODEL_DIR = BASE_DIR / "model_cache" / "all-MiniLM-L6-v2"
EMBEDDING_DIM = 384
MAX_FILE_MB = int(os.getenv("MAX_FILE_MB", "25"))
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")]
VECTOR_BACKEND = os.getenv("VECTOR_BACKEND", "local").lower()
ATLAS_INDEX = os.getenv("ATLAS_INDEX", "vector_index")
USE_SPACY = os.getenv("USE_SPACY", "false").lower() == "true"
# Cloud deployment: visitors can view and search but cannot change anything
READ_ONLY = os.getenv("READ_ONLY", "false").lower() == "true"
ONNX_DIR = BASE_DIR / "model_cache" / "onnx"
FRONTEND_DIR = BASE_DIR.parent / "frontend" / "dist"
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".png", ".jpg", ".jpeg"}
