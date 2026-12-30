/** The published website: same calls as the backend, answered in the browser from the snapshot plus visitor uploads. */
import { rank } from './hybrid.js'
import { chunk, extract, keywords } from './ingest.js'
import { encodeVectors, merge } from './merge.js'

const SHARED = import.meta.env.VITE_SHARED || '/.netlify/functions/shared'
const MAX_MB = 10
const MAX_CHUNKS = 100
const received = new Map() // uploads already downloaded, plus this visitor's own new ones
const STOP = new Set('the and for are was were with that this these those what which who how why when where does did can could should would about into from find documents document discuss explain major all any some more most'.split(' '))
const ORDER = { document: 0, topic: 1, chunk: 2 }

let library
let model

async function getFile(url) {
  const response = await fetch(url)
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`The published library data is missing (${url}). The owner needs to publish the site again.`)
  }
  return response
}

async function uploads() {
  try {
    const list = await fetch(SHARED, { cache: 'no-store' })
    if (list.ok) {
      const { ids, files = [] } = await list.json()
      await Promise.all(ids.filter((id) => !received.has(id)).map(async (id) => {
        const response = await fetch(`${SHARED}?id=${encodeURIComponent(id)}`)
        if (response.ok) received.set(id, await response.json())
      }))
      files.forEach((id) => { if (received.has(id)) received.get(id).has_file = true })
    }
  } catch { /* the published library still works if shared uploads cannot be reached */ }
  return [...received.values()]
}

function load() {
  library ??= Promise.all([
    getFile('/data/library.json').then((r) => r.json()),
    getFile('/data/vectors.bin').then((r) => r.arrayBuffer()),
    uploads(),
  ]).then(([data, buffer, shared]) => merge({ ...data, vectors: new Float32Array(buffer) }, shared))
    .catch((error) => { library = undefined; throw error })
  return library
}

/** The page count Word wrote into the file when it was last saved (0 if it has none). */
async function wordPages(file) {
  try {
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(await file.arrayBuffer())
    const xml = await zip.file('docProps/app.xml')?.async('string')
    return Number(xml?.match(/<Pages>(\d+)<\/Pages>/)?.[1]) || 0
  } catch {
    return 0
  }
}

async function share(file, onProgress) {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  if (file.size > MAX_MB * 1048576) throw new Error(`Larger than ${MAX_MB} MB`)
  const { settings } = await load()
  const units = await extract(file, extension)
  const pages = extension === '.docx' ? await wordPages(file) : Math.max(0, ...units.map((u) => u.page || 0))
  const chunks = chunk(units, settings.chunk_size, settings.chunk_overlap)
  if (chunks.length > MAX_CHUNKS) throw new Error('This document is too long for the public site. Try a shorter one.')
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const extractor = await embedder()
  const vectors = new Float32Array(chunks.length * 384)
  for (let i = 0; i < chunks.length; i++) {
    vectors.set((await extractor(chunks[i].text, { pooling: 'mean', normalize: true })).data, i * 384)
    onProgress((i + 1) / chunks.length)
  }
  const response = await fetch(SHARED, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: file.name.slice(-150), extension, size: file.size,
      file_hash: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(''),
      page_count: pages,
      word_count: units.reduce((n, u) => n + u.text.split(/\s+/).length, 0),
      chunks, keywords: keywords(chunks.map((c) => c.text), settings.keywords_per_document),
      vectors: encodeVectors(vectors),
    }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.detail || 'The upload could not be saved. Please try again.')
  // the original file goes separately, so the upload still works if this part fails
  const stored = await fetch(`${SHARED}?file=${body.id}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
    .then((r) => r.ok).catch(() => false)
  received.set(body.id, { ...body, has_file: stored })
  library = undefined
  return { id: body.id, stored }
}

function embedder() {
  model ??= import('@huggingface/transformers')
    .then(({ pipeline }) => pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' }))
    .catch((error) => { model = undefined; throw new Error(`The search model could not be loaded: ${error.message}`) })
  return model
}

const paged = (list, page = 1, size = 10) => list.slice((page - 1) * size, page * size)
const viewOnly = () => Promise.reject(new Error('This public site is view only.'))

function subgraph(data, nodes, limit) {
  const sorted = [...nodes].sort((a, b) => ORDER[a.type] - ORDER[b.type] || b.degree - a.degree)
  const shown = sorted.slice(0, limit)
  const ids = new Set(shown.map((n) => n.id))
  return { nodes: shown, edges: data.edges.filter((e) => ids.has(e.source) && ids.has(e.target)), total_nodes: sorted.length, truncated: sorted.length > shown.length }
}

export const staticApi = {
  readOnly: true,
  health: async () => ({ database: 'snapshot', model: 'ready' }),
  loadModel: async () => { await embedder() },
  settings: async () => ({ ...(await load()).settings, max_file_mb: MAX_MB }),
  documents: async ({ page = 1, page_size = 10, q, extension, status } = {}) => {
    const items = (await load()).documents.filter((d) => (!q || d.name.toLowerCase().includes(q.toLowerCase()))
      && (!extension || d.extension === extension) && (!status || d.status === status))
    return { items: paged(items, page, page_size), total: items.length, page, page_size }
  },
  preview: async (id, { page = 1, page_size = 10, chunk_id } = {}) => {
    const data = await load()
    const document = data.documents.find((d) => d.id === id)
    if (!document) throw new Error('Document not found')
    const chunks = data.chunks.filter((c) => c.document_id === id)
    const target = chunks.find((c) => c.id === chunk_id)
    const current = target ? Math.floor(target.chunk_index / page_size) + 1 : page
    return { document, chunks: paged(chunks, current, page_size), total: chunks.length, page: current, page_size }
  },
  downloadUrl: () => '#',
  fileUrl: async (id) => {
    const data = await load()
    return data.files[id] ?? (data.documents.find((d) => d.id === id)?.has_file ? `${SHARED}?file=${id}` : null)
  },
  search: async ({ query, top_k, threshold, document_ids }) => {
    const data = await load()
    const extractor = await embedder()
    const vector = (await extractor(query, { pooling: 'mean', normalize: true })).data
    const size = vector.length
    const topK = top_k || data.settings.top_k
    const minimum = threshold ?? data.settings.search_threshold
    const names = Object.fromEntries(data.documents.map((d) => [d.id, d.name]))
    const scored = data.chunks.map((chunk, row) => {
      let score = 0
      for (let i = 0; i < size; i++) score += vector[i] * data.vectors[row * size + i]
      return { chunk_id: chunk.id, document_id: chunk.document_id, document_name: names[chunk.document_id], text: chunk.text, page_number: chunk.page_number, section: chunk.section, chunk_index: chunk.chunk_index, score }
    }).filter((r) => !document_ids || document_ids.includes(r.document_id))
    const highlight_terms = [...new Set((query.toLowerCase().match(/[a-z0-9][a-z0-9-]+/g) || []).filter((w) => w.length > 2 && !STOP.has(w)))]
    const results = rank(scored, highlight_terms, minimum, topK)
    return { query, results, highlight_terms, threshold: minimum, top_k: topK }
  },
  history: async () => ({ items: [], total: 0 }),
  graph: async ({ limit = 400, types = 'document,topic,chunk' } = {}) => {
    const data = await load()
    return subgraph(data, data.nodes.filter((n) => types.split(',').includes(n.type)), limit)
  },
  documentGraph: async (id) => {
    const data = await load()
    const own = new Set(data.nodes.filter((n) => n.document_id === id).map((n) => n.id))
    const ids = new Set(own)
    data.edges.forEach((e) => { if (own.has(e.source) || own.has(e.target)) { ids.add(e.source); ids.add(e.target) } })
    return subgraph(data, data.nodes.filter((n) => ids.has(n.id)), 300)
  },
  node: async (id) => {
    const data = await load()
    const lookup = new Map(data.nodes.map((n) => [n.id, n]))
    const neighbours = data.edges.filter((e) => e.source === id || e.target === id)
      .sort((a, b) => b.weight - a.weight)
      .map((e) => {
        const other = lookup.get(e.source === id ? e.target : e.source)
        return { id: other.id, label: other.label, type: other.type, relationship: e.type, weight: e.weight }
      })
    return { node: lookup.get(id), neighbours }
  },
  related: async (id) => {
    const data = await load()
    const found = data.documents.find((d) => d.id === id)
    if (!found) throw new Error('Document not found')
    return { document: { id, name: found.name }, related: data.related[id] || [] }
  },
  topics: async ({ page = 1, page_size = 24, q } = {}) => {
    const items = (await load()).topics.filter((t) => !q || t.label.toLowerCase().includes(q.toLowerCase()))
    return { items: paged(items, page, page_size), total: items.length }
  },
  topicDocuments: async (id) => (await load()).topicDetails[id],
  dashboard: async () => (await load()).dashboard,
  documentAnalytics: async () => (await load()).documentAnalytics,
  embeddingAnalytics: async () => (await load()).embeddingAnalytics,
  relationshipList: async () => ({ items: (await load()).edges, total: (await load()).edges.length }),
  upload: async (files, onProgress) => {
    const results = []
    for (const [i, file] of files.entries()) {
      try {
        const saved = await share(file, (part) => onProgress?.(Math.round(((i + part) / files.length) * 100)))
        results.push({ filename: file.name, document_id: saved.id, status: 'accepted', message: saved.stored ? 'Shared with everyone' : 'Shared, but the file itself could not be saved for download' })
      } catch (error) {
        results.push({ filename: file.name, status: 'rejected', message: error.message })
      }
    }
    return { results }
  },
  processingStatus: async () => ({ status: 'completed', job: { status: 'completed', stage: 'Shared with everyone', progress: 100 } }),
  rename: viewOnly, remove: viewOnly, process: viewOnly,
  reprocessAll: viewOnly, clearHistory: viewOnly, rebuildGraph: viewOnly, saveSettings: viewOnly,
}
