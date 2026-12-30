import io
import docx
import pymupdf
from app.services.chunking_service import chunk_units

SOIL = ("Soil erosion is caused by water runoff, wind, deforestation and overgrazing. "
        "Soil conservation methods such as terracing reduce soil erosion on farms. ") * 8
FARM = ("Agricultural information systems help farmers monitor soil erosion and crop yields. "
        "Soil conservation planning relies on rainfall data. ") * 8
DB = ("Database normalization organises relational tables to reduce redundancy. "
      "First normal form and second normal form remove repeating groups. ") * 8


def make_pdf(pages):
    pdf = pymupdf.open()
    for text in pages:
        pdf.new_page().insert_textbox(pymupdf.Rect(40, 40, 550, 800), text, fontsize=9)
    return pdf.tobytes()


def make_docx(text):
    document = docx.Document()
    document.add_heading("Farm Systems", 1)
    document.add_paragraph(text)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def upload(client, *files):
    return client.post("/api/documents/upload", files=[("files", f) for f in files]).json()["results"]


def seed(client):
    return upload(client, ("soil.pdf", make_pdf(["Introduction to land.", SOIL])),
                  ("farm.docx", make_docx(FARM)), ("database.txt", DB.encode()))


def test_chunk_overlap():
    chunks = chunk_units([{"page": 1, "section": None, "text": " ".join(map(str, range(100)))}], 40, 10)
    assert [c["word_count"] for c in chunks] == [40, 40, 40]
    assert chunks[0]["text"].split()[-10:] == chunks[1]["text"].split()[:10]
    assert " ".join(c["new_text"] for c in chunks).split() == [str(i) for i in range(100)]


def test_empty_database(client):
    assert client.get("/api/analytics/dashboard").json()["totals"]["documents"] == 0
    assert client.get("/api/graph").json()["nodes"] == []
    assert client.get("/api/topics").json()["total"] == 0
    assert client.post("/api/search/semantic", json={"query": "soil"}).json()["results"] == []
    assert client.get("/api/analytics/documents").status_code == 200
    assert client.get("/api/analytics/embeddings").json()["total"] == 0


def test_full_workflow(client):
    results = seed(client)
    assert [r["status"] for r in results] == ["accepted"] * 3
    soil, farm, database = (r["document_id"] for r in results)
    for doc_id in (soil, farm, database):
        status = client.get(f"/api/processing/{doc_id}/status").json()
        assert status["status"] == "completed", status

    hits = client.post("/api/search/semantic", json={"query": "causes of soil erosion"}).json()["results"]
    assert hits[0]["document_id"] == soil and hits[0]["page_number"] == 2
    only = client.post("/api/search/semantic",
                       json={"query": "soil erosion", "document_ids": [farm], "top_k": 1}).json()["results"]
    assert len(only) == 1 and only[0]["document_id"] == farm
    assert client.get("/api/search/history").json()["total"] == 2

    graph = client.get("/api/graph").json()
    assert {n["type"] for n in graph["nodes"]} == {"document", "chunk", "topic"}
    assert {e["type"] for e in graph["edges"]} == {
        "DOCUMENT_CONTAINS_CHUNK", "CHUNK_CONTAINS_TOPIC", "CHUNK_SIMILAR_TO_CHUNK",
        "DOCUMENT_RELATED_TO_DOCUMENT", "TOPIC_RELATED_TO_TOPIC"}
    topic = next(n for n in graph["nodes"] if n["type"] == "topic" and "soil" in n["label"])
    assert client.get(f"/api/graph/node/{topic['id']}").json()["neighbours"]
    assert client.get(f"/api/topics/{topic['id']}/documents").json()["documents"]
    assert client.get(f"/api/graph/document/{soil}").json()["nodes"]
    assert client.get("/api/graph/relationships").json()["total"] > 0

    related = client.get(f"/api/relationships/document/{soil}").json()["related"]
    assert related[0]["document_id"] == farm and related[0]["common_topics"] and related[0]["excerpts"]
    totals = client.get("/api/analytics/dashboard").json()["totals"]
    assert totals["processed"] == 3 and totals["chunks"] == totals["embeddings"] > 0
    assert client.get("/api/analytics/documents").json()["graph_growth"]


def test_duplicates_and_validation(client):
    upload(client, ("a.txt", DB.encode()))
    results = upload(client, ("copy.txt", DB.encode()), ("x.exe", b"MZ"), ("bad.pdf", b"nope"),
                     ("empty.txt", b""), ("bad.docx", b"PK-not-a-zip"))
    assert [r["status"] for r in results] == ["duplicate", "rejected", "rejected", "rejected", "rejected"]


def test_extraction_error_is_reported(client):
    doc_id = upload(client, ("blank.pdf", make_pdf([""])))[0]["document_id"]
    status = client.get(f"/api/processing/{doc_id}/status").json()
    assert status["status"] == "failed" and "No extractable text" in status["error"]


def test_document_actions(client):
    doc_id = seed(client)[2]["document_id"]
    renamed = client.patch(f"/api/documents/{doc_id}", json={"name": "Normal forms"}).json()
    assert renamed["name"] == "Normal forms.txt"
    assert client.patch(f"/api/documents/{doc_id}", json={"name": "a/b"}).status_code == 400
    preview = client.get(f"/api/documents/{doc_id}/preview").json()
    assert preview["total"] == preview["document"]["chunk_count"] > 1
    assert client.get(f"/api/documents/{doc_id}/download").content == DB.encode()
    assert client.get("/api/documents?q=normal").json()["total"] == 1
    assert client.post(f"/api/processing/{doc_id}").status_code == 200
    assert client.delete(f"/api/documents/{doc_id}").status_code == 200
    assert client.get(f"/api/documents/{doc_id}").status_code == 404
    assert all(n.get("document_id") != doc_id for n in client.get("/api/graph").json()["nodes"])


def test_settings_validation(client):
    body = client.get("/api/settings").json()
    assert client.put("/api/settings", json={**body, "chunk_overlap": 40}).status_code == 422
    assert client.put("/api/settings", json={**body, "top_k": 3}).json()["top_k"] == 3


def test_hybrid_ranking():
    from app.services.hybrid import rank
    candidates = [("a", "general notes about tables and design", 0.50),
                  ("b", "BCNF is a stricter form of third normal form", 0.45),
                  ("c", "weather report", 0.05),
                  ("d", "BCNF", 0.05)]
    ranked = rank(candidates, ["bcnf"], 0.25, 10)
    assert [r[0] for r in ranked][:2] == ["b", "a"]  # the exact word lifts b above a
    assert "d" in [r[0] for r in ranked] and "c" not in [r[0] for r in ranked]
    assert rank(candidates, [], 0.25, 10)[0][0] == "a"


def test_image_upload_uses_ocr(client, monkeypatch):
    from app.services import text_extractor
    monkeypatch.setattr(text_extractor, "_read_image", lambda data: SOIL)
    result = upload(client, ("page.png", b"\x89PNG\r\n\x1a\n0000"), ("fake.jpg", b"not an image"))
    assert [r["status"] for r in result] == ["accepted", "rejected"]
    assert client.get(f"/api/processing/{result[0]['document_id']}/status").json()["status"] == "completed"
