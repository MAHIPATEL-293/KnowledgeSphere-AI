"""Extract text from PDF, DOCX, TXT and images (OCR) while keeping page / section references."""
from pathlib import Path


class ExtractionError(Exception):
    pass


MAX_OCR_PAGES = 30
_ocr = None


def _read_image(data: bytes) -> str:
    """OCR that runs on this computer (RapidOCR); nothing is sent anywhere."""
    global _ocr
    if _ocr is None:
        try:
            from rapidocr import RapidOCR
        except ImportError as exc:
            raise ExtractionError("OCR is not installed. Run: pip install rapidocr onnxruntime") from exc
        _ocr = RapidOCR()
    return "\n".join(_ocr(data).txts or [])


def _image(path):
    return [{"page": 1, "section": None, "text": _read_image(Path(path).read_bytes()).strip()}]


def _pdf(path):
    import pymupdf
    with pymupdf.open(path) as pdf:
        if pdf.needs_pass:
            raise ExtractionError("This PDF is password protected.")
        units, scanned = [], 0
        for i, page in enumerate(pdf):
            text = page.get_text("text", sort=True).strip()
            # a page with pictures but almost no text is a scan
            if len(text) < 20 and page.get_images() and scanned < MAX_OCR_PAGES:
                scanned += 1
                text = _read_image(page.get_pixmap(dpi=200).tobytes("png")).strip() or text
            units.append({"page": i + 1, "section": None, "text": text})
        return units


def _docx(path):
    """Group paragraphs and tables under their heading. DOCX has no fixed page numbers."""
    import docx
    from docx.table import Table
    from docx.text.paragraph import Paragraph
    document = docx.Document(str(path))
    units, heading, lines = [], None, []

    def flush():
        if lines:
            units.append({"page": None, "section": heading, "text": "\n".join(lines)})
            lines.clear()

    for child in document.element.body.iterchildren():
        if child.tag.endswith("}p"):
            para = Paragraph(child, document)
            text = para.text.strip()
            if not text:
                continue
            style = para.style.name if para.style is not None else ""
            if style.startswith("Heading") or style == "Title":
                flush()
                heading = text
            lines.append(text)
        elif child.tag.endswith("}tbl"):
            for row in Table(child, document).rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    lines.append(" | ".join(cells))
    flush()
    return units


def _txt(path):
    raw = Path(path).read_bytes()
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = raw.decode("utf-16")
    else:
        if b"\x00" in raw:
            raise ExtractionError("This looks like a binary file, not plain text.")
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp1252", errors="replace")
    pages = text.replace("\r\n", "\n").split("\f")
    return [{"page": i + 1, "section": None, "text": p.strip()} for i, p in enumerate(pages)]


def extract(path, extension: str) -> list:
    handler = {".pdf": _pdf, ".docx": _docx, ".txt": _txt,
               ".png": _image, ".jpg": _image, ".jpeg": _image}.get(extension)
    if handler is None:
        raise ExtractionError(f"Unsupported file type: {extension}")
    try:
        units = handler(path)
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError(f"Could not read the file (it may be corrupted): {exc}") from exc
    units = [u for u in units if u["text"]]
    if not units:
        raise ExtractionError("No extractable text found in this file.")
    return units
