import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Graph, { EDGE_COLOR, NODE_STYLE } from '../components/Graph.jsx'
import { useToast } from '../components/Toast.jsx'
import { Button, Card, Empty, ErrorBox, PageHeader, Spinner } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api, errorMessage } from '../services/api.js'
import { readable } from '../utils/format.js'

const toggle = (list, value) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value])

export default function GraphExplorer() {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const docId = params.get('doc') || ''
  const [types, setTypes] = useState(Object.keys(NODE_STYLE))
  const [edgeTypes, setEdgeTypes] = useState(Object.keys(EDGE_COLOR))
  const [search, setSearch] = useState('')
  const [detail, setDetail] = useState(null)
  const [edge, setEdge] = useState(null)
  const [limit, setLimit] = useState(300)
  const graph = useApi(() => (docId ? api.documentGraph(docId) : api.graph({ limit, types: types.join(',') })), [docId, types, limit])
  const documents = useApi(() => api.documents({ status: 'completed', page_size: 200 }))

  const nodes = useMemo(() => (graph.data?.nodes || []).filter((n) => types.includes(n.type)), [graph.data, types])
  const edges = useMemo(() => (graph.data?.edges || []).filter((e) => edgeTypes.includes(e.type)), [graph.data, edgeTypes])
  const labels = useMemo(() => Object.fromEntries(nodes.map((n) => [n.id, n.label])), [nodes])

  const select = async (node) => {
    setEdge(null)
    if (!node) return setDetail(null)
    try {
      setDetail(await api.node(node.id))
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  const rebuild = async () => {
    try {
      const stats = await api.rebuildGraph()
      setDetail(null)
      await graph.reload()
      toast(`Graph rebuilt: ${stats.nodes} nodes, ${stats.edges} edges`)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  const node = detail?.node

  return (
    <>
      <PageHeader title="Knowledge Graph" subtitle="Click a node or line for details. Drag to move, scroll to zoom.">
        <input className="input" placeholder="Search nodes" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input max-w-52" value={docId} onChange={(e) => { setDetail(null); setEdge(null); setParams(e.target.value ? { doc: e.target.value } : {}) }} aria-label="Document">
          <option value="">All documents</option>
          {documents.data?.items.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="input" value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label="Node limit" disabled={Boolean(docId)}>
          {[150, 300, 600, 1200].map((n) => <option key={n} value={n}>Up to {n} nodes</option>)}
        </select>
        {!api.readOnly && <Button onClick={rebuild}>Rebuild</Button>}
      </PageHeader>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {Object.entries(NODE_STYLE).map(([type, s]) => (
          <label key={type} className="flex items-center gap-1.5">
            <input type="checkbox" checked={types.includes(type)} disabled={types.length === 1 && types.includes(type)} onChange={() => setTypes(toggle(types, type))} />
            <span className="h-3 w-3 rounded-sm" style={{ background: s.color }} />{type} ({type === 'document' ? 'square' : type === 'topic' ? 'hexagon' : 'circle'})
          </label>
        ))}
        <span className="text-slate-300">|</span>
        {Object.entries(EDGE_COLOR).map(([type, color]) => (
          <label key={type} className="flex items-center gap-1.5">
            <input type="checkbox" checked={edgeTypes.includes(type)} onChange={() => setEdgeTypes(toggle(edgeTypes, type))} />
            <span className="h-1 w-4" style={{ background: color }} />{readable(type)}
          </label>
        ))}
      </div>
      {graph.error && <ErrorBox message={graph.error} onRetry={graph.reload} />}
      {graph.data?.truncated && <p className="mb-2 text-xs text-amber-700">Showing {graph.data.nodes.length} of {graph.data.total_nodes} nodes. Documents and best-connected topics come first.</p>}
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {!graph.data ? !graph.error && <Spinner /> : nodes.length === 0 ? <Empty title="The graph is empty">Upload and process documents first.</Empty>
            : <Graph nodes={nodes} edges={edges} search={search} focus={node?.id} onNode={select} onEdge={(e) => { setDetail(null); setEdge(e) }} />}
        </div>
        <Card title="Details" className="max-h-[600px] self-start overflow-auto">
          {!node && !edge && <p className="text-sm text-slate-400">Nothing selected</p>}
          {edge && (
            <div className="space-y-1 text-sm">
              <p className="font-medium">{readable(edge.type)}</p>
              <p>From: {labels[edge.source]}</p>
              <p>To: {labels[edge.target]}</p>
              <p>Weight: {Number(edge.weight).toFixed(3)}</p>
              {edge.shared_chunks && <p>Chunks containing both: {edge.shared_chunks}</p>}
              {edge.common_topics?.length > 0 && <p>Common topics: {edge.common_topics.join(', ')}</p>}
            </div>
          )}
          {node && (
            <div className="text-sm">
              <p className="font-medium break-words">{node.label}</p>
              <p className="text-slate-500">{node.type} · {node.degree} connections{node.frequency ? ` · ${node.frequency} mentions` : ''}{node.page_number ? ` · page ${node.page_number}` : ''}</p>
              {node.preview && <p className="mt-2 rounded bg-slate-50 p-2 text-xs">{node.preview}</p>}
              {node.document_id && <Link className="mt-2 block text-indigo-600 underline" to={`/documents/${node.document_id}${node.chunk_id ? `?chunk=${node.chunk_id}` : ''}`}>Open original document</Link>}
              {node.type === 'topic' && <Link className="mt-2 block text-indigo-600 underline" to={`/topics?topic=${node.id}`}>Open in Topic Explorer</Link>}
              <p className="mt-3 mb-1 font-medium">Connected to</p>
              {detail.neighbours.slice(0, 50).map((n) => (
                <button type="button" key={`${n.relationship}-${n.id}`} className="mb-1 block w-full text-left" onClick={() => select(n)}>
                  <span className="text-indigo-600">{n.label}</span>
                  <span className="block text-xs text-slate-400">{readable(n.relationship)} · {Number(n.weight).toFixed(2)}</span>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  )
}
