"""Word-window chunking with overlap. Chunks never cross a page/section boundary."""
import re


def chunk_units(units: list, chunk_size: int, overlap: int) -> list:
    if not 0 <= overlap < chunk_size:
        raise ValueError("overlap must be smaller than chunk size")
    chunks = []
    for unit in units:
        tokens = re.findall(r"\S+\s*", unit["text"])  # keeps original whitespace
        start = 0
        while start < len(tokens):
            window = tokens[start:start + chunk_size]
            repeated = overlap if start else 0
            chunks.append({
                "text": "".join(window).strip(),
                # text the previous chunk does not already contain (used by the preview)
                "new_text": "".join(window[repeated:]).strip(),
                "page_number": unit["page"],
                "section": unit["section"],
                "chunk_index": len(chunks),
                "word_count": len(window),
            })
            if start + chunk_size >= len(tokens):
                break
            start += chunk_size - overlap
    return chunks
