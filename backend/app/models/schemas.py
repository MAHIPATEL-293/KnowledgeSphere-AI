from typing import List, Optional
from pydantic import BaseModel, Field, model_validator


class SearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    top_k: Optional[int] = Field(default=None, ge=1, le=50)
    threshold: Optional[float] = Field(default=None, ge=-1, le=1)
    document_ids: Optional[List[str]] = None


class RenameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class SettingsUpdate(BaseModel):
    # all-MiniLM-L6-v2 truncates input at 256 tokens, so chunks are capped under that
    chunk_size: int = Field(ge=40, le=200)
    chunk_overlap: int = Field(ge=0, le=100)
    top_k: int = Field(ge=1, le=50)
    search_threshold: float = Field(ge=0, le=1)
    chunk_similarity_threshold: float = Field(ge=0.2, le=0.99)
    document_similarity_threshold: float = Field(ge=0.1, le=0.99)
    keywords_per_document: int = Field(ge=3, le=30)

    @model_validator(mode="after")
    def overlap_smaller_than_chunk(self):
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap must be smaller than chunk_size")
        return self
