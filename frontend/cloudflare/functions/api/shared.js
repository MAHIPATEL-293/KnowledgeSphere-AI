// Visitor uploads for the Cloudflare site: extracted text and vectors (u-...) and the original file (f-u-...).
const MAX_DOCS = 30
const MAX_CHUNKS = 100
const MAX_BYTES = 2_000_000
const MAX_FILE = 10 * 1024 * 1024
const ATTACH_MINUTES = 10
// first bytes each type must start with; plain text must not contain zero bytes
const STARTS = { '.pdf': [0x25, 0x50, 0x44, 0x46], '.docx': [0x50, 0x4b], '.png': [0x89, 0x50, 0x4e, 0x47], '.jpg': [0xff, 0xd8, 0xff], '.jpeg': [0xff, 0xd8, 0xff] }

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers })
const text = (v, max) => typeof v === 'string' && v.length <= max
const whole = (v) => Number.isInteger(v) && v >= 0 && v < 1e9

function clean(body) {
  const { name, extension, size, page_count, word_count, file_hash, chunks, keywords, vectors } = body ?? {}
  if (!text(name, 150) || !name.trim() || !['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg'].includes(extension)) return null
  if (![size, page_count, word_count].every(whole) || !/^[0-9a-f]{64}$/.test(file_hash)) return null
  if (!Array.isArray(chunks) || !chunks.length || chunks.length > MAX_CHUNKS) return null
  if (!chunks.every((c) => text(c?.text, 6000) && c.text && text(c.new_text, 6000) && whole(c.word_count)
    && (c.page_number === null || whole(c.page_number)))) return null
  if (!Array.isArray(keywords) || keywords.length > 20
    || !keywords.every((k) => text(k?.term, 80) && k.term && whole(k.count) && ['keyword', 'entity'].includes(k.kind))) return null
  // 384 float32 numbers (1536 bytes, 2048 base64 characters) per passage
  if (!text(vectors, MAX_BYTES) || vectors.length !== chunks.length * 2048 || !/^[A-Za-z0-9+/]+$/.test(vectors)) return null
  return {
    name: name.trim(), extension, size, page_count, word_count, file_hash, vectors,
    chunks: chunks.map((c) => ({ text: c.text, new_text: c.new_text, word_count: c.word_count, page_number: c.page_number })),
    keywords: keywords.map((k) => ({ term: k.term, label: text(k.label, 80) ? k.label : undefined, count: k.count, kind: k.kind })),
  }
}

// Always sent as a download, never opened as a page on this site
async function download(store, id) {
  const meta = await store.get(id, { type: 'json' })
  const body = meta && await store.get(`f-${id}`, { type: 'stream' })
  if (!body) return reply({ detail: 'Not found' }, 404)
  return new Response(body, { headers: {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="download${meta.extension}"; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  } })
}

// The original file, sent once by the uploader straight after the text
async function attach(store, id, request) {
  const meta = await store.get(id, { type: 'json' })
  if (!meta || Date.now() - Date.parse(meta.uploaded_at) > ATTACH_MINUTES * 60000) return reply({ detail: 'Not found' }, 404)
  if (await store.get(`f-${id}`, { type: 'stream' })) return reply({ detail: 'This file is already saved.' }, 409)
  if (Number(request.headers.get('content-length')) > MAX_FILE) return reply({ detail: 'File too large.' }, 413)
  const data = await request.arrayBuffer()
  const bytes = new Uint8Array(data)
  const start = STARTS[meta.extension]
  const valid = start ? start.every((b, i) => bytes[i] === b) : !bytes.subarray(0, 4000).includes(0) || [0xff, 0xfe].includes(bytes[0])
  if (bytes.length !== meta.size || bytes.length > MAX_FILE || !valid) return reply({ detail: 'The file does not match the upload.' }, 400)
  await store.put(`f-${id}`, data)
  return reply({ saved: true }, 201)
}

export async function onRequest({ request, env }) {
  const store = env.SHARED_LIBRARY
  const params = new URL(request.url).searchParams
  const id = params.get('id')
  const file = params.get('file')
  const valid = (key) => /^u-[a-z0-9-]{1,80}$/.test(key)
  if (file !== null) {
    if (!valid(file)) return reply({ detail: 'Not found' }, 404)
    if (request.method === 'GET') return download(store, file)
    if (request.method === 'POST') return attach(store, file, request)
    return reply({ detail: 'Not allowed' }, 405)
  }
  if (request.method === 'GET') {
    if (id) {
      const found = valid(id) ? await store.get(id) : null
      return found ? new Response(found, { headers }) : reply({ detail: 'Not found' }, 404)
    }
    const names = (await store.list()).keys.map((k) => k.name)
    return reply({ ids: names.filter((n) => n.startsWith('u-')), files: names.filter((n) => n.startsWith('f-')).map((n) => n.slice(2)) })
  }
  if (request.method !== 'POST') return reply({ detail: 'Not allowed' }, 405)

  const raw = await request.text()
  if (raw.length > MAX_BYTES) return reply({ detail: 'This document is too large to share.' }, 413)
  let doc
  try { doc = clean(JSON.parse(raw)) } catch { doc = null }
  if (!doc) return reply({ detail: 'The upload was not in the expected form.' }, 400)
  const { keys } = await store.list({ prefix: 'u-' })
  if (keys.length >= MAX_DOCS) return reply({ detail: 'The shared library is full. Ask the owner to remove some uploads.' }, 409)

  const slug = doc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'document'
  const key = `u-${new Date().toISOString().slice(0, 10)}-${slug}-${crypto.randomUUID().slice(0, 8)}`
  const saved = { id: key, uploaded_at: new Date().toISOString(), ...doc }
  await store.put(key, JSON.stringify(saved))
  return reply(saved, 201)
}
