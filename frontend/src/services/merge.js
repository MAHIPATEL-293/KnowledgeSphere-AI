/** Adds visitor uploads to the published snapshot: library, graph, relationships, topics and figures. */
import { wordPattern } from './ingest.js'

const DIM = 384
const SEMANTIC = ['CHUNK_SIMILAR_TO_CHUNK', 'DOCUMENT_RELATED_TO_DOCUMENT', 'TOPIC_RELATED_TO_TOPIC']
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const count = (list, key) => {
  const map = new Map()
  list.forEach((item) => map.set(key(item), (map.get(key(item)) || 0) + 1))
  return [...map].sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }))
}

export function decodeVectors(base64) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  return new Float32Array(bytes.buffer)
}

export function encodeVectors(floats) {
  const bytes = new Uint8Array(floats.buffer)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

export function merge(base, uploads) {
  if (!uploads.length) return base
  const documents = [...base.documents]
  const chunks = [...base.chunks]
  const extra = []
  for (const up of [...uploads].sort((a, b) => a.uploaded_at.localeCompare(b.uploaded_at))) {
    const vectors = decodeVectors(up.vectors)
    documents.unshift({
      id: up.id, name: up.name, original_name: up.name, file_hash: up.file_hash, extension: up.extension, size: up.size, page_count: up.page_count,
      word_count: up.word_count, has_file: up.has_file, chunk_count: up.chunks.length, uploaded_at: up.uploaded_at,
      processed_at: up.uploaded_at, status: 'completed', keywords: up.keywords, shared: true,
    })
    up.chunks.forEach((c, i) => chunks.push({ ...c, id: `${up.id}:${i}`, document_id: up.id, chunk_index: i, section: null }))
    extra.push(vectors)
  }
  const vectors = new Float32Array(base.vectors.length + extra.reduce((n, v) => n + v.length, 0))
  vectors.set(base.vectors)
  extra.reduce((at, v) => { vectors.set(v, at); return at + v.length }, base.vectors.length)

  const dot = (a, b) => {
    let sum = 0
    for (let i = 0; i < DIM; i++) sum += vectors[a * DIM + i] * vectors[b * DIM + i]
    return sum
  }
  const cfg = base.settings
  const nodes = new Map()
  const edges = []
  const before = new Map(base.nodes.map((n) => [n.id, n]))
  const addNode = (node) => nodes.set(node.id, { created_at: before.get(node.id)?.created_at ?? node.created_at, ...node, degree: 0 })
  const addEdge = (source, target, type, weight, more = {}) =>
    edges.push({ id: `${type}|${source}|${target}`, source, target, type, weight, ...more })

  // topics, from every document's keywords
  const topics = new Map()
  documents.forEach((d) => (d.keywords || []).forEach((k) => { if (!topics.has(k.term)) topics.set(k.term, k) }))
  const patterns = [...topics].map(([term, item]) => {
    const id = `topic:${slug(term)}`
    addNode({ id, type: 'topic', label: item.label || term, kind: item.kind, frequency: 0, created_at: new Date().toISOString() })
    return { id, term, pattern: wordPattern(term) }
  })
  const byDoc = new Map(documents.map((d) => [d.id, { doc: d, rows: [], terms: new Set() }]))
  documents.forEach((d) => addNode({ id: `doc:${d.id}`, type: 'document', label: d.name, document_id: d.id, chunk_count: d.chunk_count, created_at: d.uploaded_at }))

  const together = new Map()
  const topicChunks = new Map()
  chunks.forEach((chunk, row) => {
    const entry = byDoc.get(chunk.document_id)
    entry.rows.push(row)
    const node = `chunk:${chunk.id}`
    addNode({ id: node, type: 'chunk', label: `${entry.doc.name} #${chunk.chunk_index + 1}`, document_id: chunk.document_id,
      chunk_id: chunk.id, page_number: chunk.page_number, preview: chunk.text.slice(0, 400), created_at: entry.doc.uploaded_at })
    addEdge(`doc:${chunk.document_id}`, node, 'DOCUMENT_CONTAINS_CHUNK', 1)
    const lowered = chunk.text.toLowerCase().split(/\s+/).join(' ')
    const present = []
    for (const { id, term, pattern } of patterns) {
      if (!lowered.includes(term)) continue
      const hits = (lowered.match(pattern) || []).length
      if (!hits) continue
      present.push(id)
      entry.terms.add(term)
      nodes.get(id).frequency += hits
      topicChunks.set(id, (topicChunks.get(id) || 0) + 1)
      addEdge(node, id, 'CHUNK_CONTAINS_TOPIC', hits)
    }
    present.sort().forEach((a, i) => present.slice(i + 1).forEach((b) => together.set(`${a}\n${b}`, (together.get(`${a}\n${b}`) || 0) + 1)))
  })

  byDoc.forEach(({ doc, terms }) => { if (doc.shared) doc.topics = [...terms].sort() })

  const perTopic = new Map()
  ;[...together].filter(([, n]) => n >= 2).map(([pair, n]) => {
    const [a, b] = pair.split('\n')
    return { a, b, n, jaccard: n / (topicChunks.get(a) + topicChunks.get(b) - n) }
  }).sort((x, y) => y.jaccard - x.jaccard).forEach(({ a, b, n, jaccard }) => {
    if ((perTopic.get(a) || 0) >= 5 || (perTopic.get(b) || 0) >= 5) return
    perTopic.set(a, (perTopic.get(a) || 0) + 1)
    perTopic.set(b, (perTopic.get(b) || 0) + 1)
    addEdge(a, b, 'TOPIC_RELATED_TO_TOPIC', jaccard, { shared_chunks: n })
  })

  // similarity: keep what the snapshot already has and compare only the new passages
  base.edges.filter((e) => e.type === 'CHUNK_SIMILAR_TO_CHUNK').forEach((e) => edges.push(e))
  const linked = new Set()
  for (let i = base.chunks.length; i < chunks.length; i++) {
    const near = []
    for (let j = 0; j < chunks.length; j++) {
      if (i === j || (chunks[i].document_id === chunks[j].document_id && Math.abs(chunks[i].chunk_index - chunks[j].chunk_index) <= 1)) continue
      const score = dot(i, j)
      if (score >= cfg.chunk_similarity_threshold) near.push([score, j])
    }
    near.sort((a, b) => b[0] - a[0]).slice(0, 5).forEach(([score, j]) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`
      if (linked.has(key)) return
      linked.add(key)
      addEdge(`chunk:${chunks[i].id}`, `chunk:${chunks[j].id}`, 'CHUNK_SIMILAR_TO_CHUNK', score)
    })
  }

  const related = {}
  Object.entries(base.related).forEach(([id, list]) => { related[id] = [...list] })
  base.edges.filter((e) => e.type === 'DOCUMENT_RELATED_TO_DOCUMENT').forEach((e) => edges.push(e))
  const fresh = documents.filter((d) => d.shared).map((d) => d.id)
  const done = new Set()
  for (const a of fresh) {
    for (const [b, other] of byDoc) {
      const pair = [a, b].sort().join('|')
      if (a === b || done.has(pair)) continue
      done.add(pair)
      const mine = byDoc.get(a)
      const sims = mine.rows.map((i) => other.rows.map((j) => dot(i, j)))
      const bestA = sims.map((r) => Math.max(...r))
      const bestB = other.rows.map((_, j) => Math.max(...sims.map((r) => r[j])))
      const mean = (l) => l.reduce((s, v) => s + v, 0) / l.length
      const score = (mean(bestA) + mean(bestB)) / 2
      const common = [...mine.terms].filter((t) => other.terms.has(t)).sort()
      const threshold = cfg.document_similarity_threshold
      if (score >= threshold || (common.length >= 3 && score >= threshold / 2)) {
        addEdge(`doc:${a}`, `doc:${b}`, 'DOCUMENT_RELATED_TO_DOCUMENT', score, { common_topics: common })
      }
      const ranked = sims.flatMap((r, i) => r.map((s, j) => [s, i, j])).sort((x, y) => y[0] - x[0])
      const usedA = new Set()
      const usedB = new Set()
      const excerpts = []
      for (const [s, i, j] of ranked) {
        if (usedA.has(i) || usedB.has(j)) continue
        usedA.add(i)
        usedB.add(j)
        const side = (row) => ({ chunk_id: chunks[row].id, page_number: chunks[row].page_number, text: chunks[row].text })
        excerpts.push({ similarity: s, source: side(mine.rows[i]), related: side(other.rows[j]) })
        if (excerpts.length === 3) break
      }
      const item = (id, list) => ({ document_id: id, name: byDoc.get(id).doc.name, similarity: score,
        percentage: Math.round(Math.max(score, 0) * 1000) / 10, common_topics: common, excerpts: list })
      ;(related[a] ||= []).push(item(b, excerpts))
      ;(related[b] ||= []).push(item(a, excerpts.map((e) => ({ similarity: e.similarity, source: e.related, related: e.source }))))
    }
  }
  Object.values(related).forEach((list) => list.sort((x, y) => y.similarity - x.similarity).splice(10))

  edges.forEach((e) => { nodes.get(e.source).degree++; nodes.get(e.target).degree++ })
  const nodeList = [...nodes.values()]

  const topicList = []
  const topicDetails = {}
  const topicEdges = edges.filter((e) => e.type === 'TOPIC_RELATED_TO_TOPIC')
  const mentions = new Map()
  edges.filter((e) => e.type === 'CHUNK_CONTAINS_TOPIC').forEach((e) => {
    if (!mentions.has(e.target)) mentions.set(e.target, [])
    mentions.get(e.target).push(nodes.get(e.source))
  })
  nodeList.filter((n) => n.type === 'topic').sort((a, b) => b.frequency - a.frequency || a.label.localeCompare(b.label)).forEach((topic) => {
    const found = new Map()
    ;(mentions.get(topic.id) || []).forEach((n) => {
      if (!found.has(n.document_id)) found.set(n.document_id, [])
      found.get(n.document_id).push(n)
    })
    const docs = [...found].map(([id, list]) => ({ id, name: byDoc.get(id).doc.name, matching_chunks: list.length,
      first_chunk_id: list[0].chunk_id, excerpt: list[0].preview })).sort((a, b) => b.matching_chunks - a.matching_chunks)
    const ids = new Set([topic.id])
    topicEdges.filter((e) => e.source === topic.id || e.target === topic.id).forEach((e) => { ids.add(e.source); ids.add(e.target) })
    topicDetails[topic.id] = {
      topic, documents: docs,
      related: [...ids].filter((i) => i !== topic.id).map((i) => ({ id: i, label: nodes.get(i).label })),
      graph: { nodes: [...ids].map((i) => nodes.get(i)), edges: topicEdges.filter((e) => ids.has(e.source) && ids.has(e.target)) },
    }
    topicList.push({ id: topic.id, label: topic.label, kind: topic.kind, frequency: topic.frequency, document_count: docs.length })
  })

  const terms = new Map()
  documents.forEach((d) => (d.keywords || []).forEach((k) => terms.set(k.term, (terms.get(k.term) || 0) + k.count)))
  const connected = new Map()
  edges.filter((e) => e.type === 'DOCUMENT_RELATED_TO_DOCUMENT').forEach((e) => [e.source, e.target].forEach((id) => connected.set(id, (connected.get(id) || 0) + 1)))
  const byDay = (list, field) => count(list, (x) => String(x[field]).slice(0, 10)).map((d) => ({ date: d.name, count: d.value })).sort((a, b) => a.date.localeCompare(b.date))
  const uploadedChunks = chunks.map((c) => ({ day: byDoc.get(c.document_id).doc.uploaded_at, doc: c.document_id }))
  const days = [...new Set(nodeList.map((n) => String(n.created_at).slice(0, 10)))].sort()

  const newest = [...documents].sort((a, b) => String(b.uploaded_at).localeCompare(String(a.uploaded_at)))
  return {
    ...base, documents: newest, chunks, vectors, nodes: nodeList, edges, related, topics: topicList, topicDetails,
    dashboard: {
      ...base.dashboard,
      totals: { documents: documents.length, processed: documents.length, chunks: chunks.length, embeddings: chunks.length,
        relationships: edges.filter((e) => SEMANTIC.includes(e.type)).length, nodes: nodeList.length },
      recent_documents: newest.slice(0, 5),
      status: [{ name: 'completed', value: documents.length }],
      node_types: count(nodeList, (n) => n.type),
      edge_types: count(edges, (e) => e.type),
    },
    documentAnalytics: {
      ...base.documentAnalytics,
      uploads: byDay(documents, 'uploaded_at'), types: count(documents, (d) => d.extension), total_chunks: chunks.length,
      top_topics: [...terms].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value })),
      connected_documents: [...connected].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, value]) => ({ name: nodes.get(id).label, value })),
      graph_growth: days.map((day) => ({ date: day,
        nodes: nodeList.filter((n) => String(n.created_at).slice(0, 10) <= day).length,
        edges: edges.filter((e) => String(nodes.get(e.source).created_at).slice(0, 10) <= day && String(nodes.get(e.target).created_at).slice(0, 10) <= day).length })),
    },
    embeddingAnalytics: {
      ...base.embeddingAnalytics, total: chunks.length, by_day: byDay(uploadedChunks, 'day'),
      by_document: count(uploadedChunks, (c) => byDoc.get(c.doc).doc.name).slice(0, 10),
    },
  }
}
