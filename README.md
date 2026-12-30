# KnowledgeSphere AI

Turns PDF, DOCX and TXT files into a searchable knowledge graph. Embeddings run locally with
`all-MiniLM-L6-v2`. No generative AI and no external AI API: search returns stored passages only.

## 1. Prerequisites (Windows)

| Tool | Version | Install (PowerShell) |
|---|---|---|
| Python | 3.11 or 3.12 (64-bit) | `winget install Python.Python.3.12` |
| Node.js | 22 LTS (at least 20.19 or 22.12) | `winget install OpenJS.NodeJS.LTS` |
| MongoDB | 7 or 8 Community | `winget install MongoDB.Server` |
| VC++ runtime (needed by PyTorch) | latest | `winget install Microsoft.VCRedist.2015+.x64` |

Close and reopen VS Code after installing, then **File > Open Folder** > `KnowledgeSphere-AI`.

## 2. MongoDB (choose one)

- **Windows service** (installed above): check with `Get-Service MongoDB`; start with `Start-Service MongoDB` (admin PowerShell).
  If there is no such service, run the MongoDB MSI installer again and tick "Install MongoDB as a Service".
- **Docker**: `docker run -d --name ks-mongo -p 127.0.0.1:27017:27017 -v ks-data:/data/db mongo:8`
- **Atlas**: put your connection string in `backend\.env` as `MONGO_URI`.

Collections and indexes are created automatically.

## 3. Backend (terminal 1)

```powershell
cd backend
py -3.12 -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
python -m app.download_model          # once, needs internet (about 90 MB)
python -m uvicorn app.main:app --port 8000
```

API documentation: http://localhost:8000/docs

## 4. Frontend (terminal 2)

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173

## 5. Configuration

`backend\.env`

| Key | Meaning |
|---|---|
| `MONGO_URI`, `MONGO_DB` | Database connection (backend only) |
| `MAX_FILE_MB` | Upload size limit, default 25 |
| `CORS_ORIGINS` | Allowed browser origins |
| `VECTOR_BACKEND` | `local` (NumPy, default) or `atlas` |
| `ATLAS_INDEX` | Atlas vector index name |
| `USE_SPACY` | `true` after `pip install spacy` and `python -m spacy download en_core_web_sm` |

Chunk size, overlap and similarity thresholds are on the **Settings** page.

### Optional: Atlas Vector Search

Create a Vector Search index named `vector_index` on `knowledgesphere.embeddings`, then set `VECTOR_BACKEND=atlas`.

```json
{ "fields": [
  { "type": "vector", "path": "vector", "numDimensions": 384, "similarity": "cosine" },
  { "type": "filter", "path": "document_id" }
] }
```

## 6. How it works

1. **Upload**: type, size and content checks; SHA-256 hash blocks duplicates.
2. **Extract**: PDF by page; DOCX by heading section (DOCX stores no page numbers); TXT with form feeds as page breaks.
3. **Chunk**: word windows with overlap, never crossing a page or section.
4. **Embed**: 384-dimensional normalised vectors stored in `embeddings`.
5. **Search**: cosine similarity between the query vector and chunk vectors.
6. **Graph**: NetworkX builds document, chunk and topic nodes. Topics come from TF-IDF, frequency and rules.
   Document similarity is the symmetric best-match average of chunk similarities.

Extra collection: `settings` (values from the Settings page).

## 7. Tests

```powershell
cd backend
pip install -r requirements-dev.txt
python -m pytest -q
```

Tests use an in-memory MongoDB stand-in (`mongomock`) and a simple test-only embedder, so they need neither.

## 8. Verification status

Checked: the 7 backend tests, the frontend production build, and a browser pass over the pages.
**Not checked:** a real MongoDB server, the real MiniLM model, Atlas Vector Search, spaCy, and Windows itself.

First-run check on your machine:

1. Open http://localhost:8000/api/health and confirm `"database": "connected"`.
2. On Settings, click **Load model**; it should report that the model loaded.
3. Upload two or three related documents and wait for `completed`.
4. Search for something phrased differently from the text and confirm the right passage ranks first.
5. If the graph has too many or too few links, adjust the two link thresholds on Settings.

## 9. Limits

- No login. Keep the server on localhost; add authentication before exposing it.
- No OCR: scanned PDFs are reported as failed. Keyword extraction assumes English.
- Local search and graph rebuilding load all vectors into memory. This suits hundreds of documents, not millions of chunks.
  The graph is rebuilt after each upload, rename and delete, so these slow down as the library grows.

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| "Database unavailable" | Start MongoDB (section 2) and restart the backend |
| "Model files missing" | Run `python -m app.download_model` inside `backend` |
| `torch` DLL error | Install the VC++ runtime (section 1) |
| `Activate.ps1` is blocked | Run the `Set-ExecutionPolicy` line in section 3 |
| Port already in use | Stop the other process using 8000 or 5173 |
