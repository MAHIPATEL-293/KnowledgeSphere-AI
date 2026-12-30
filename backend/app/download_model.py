"""One-time model download:  python -m app.download_model"""
from sentence_transformers import SentenceTransformer
from .config import settings

if __name__ == "__main__":
    print(f"Downloading {settings.MODEL_NAME} ...")
    SentenceTransformer(settings.MODEL_NAME).save(str(settings.MODEL_DIR))
    print(f"Saved to {settings.MODEL_DIR}. The app now works offline.")
