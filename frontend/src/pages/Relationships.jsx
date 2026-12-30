import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Graph from '../components/Graph.jsx'
import { Button, Card, Empty, ErrorBox, PageHeader, Spinner } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api } from '../services/api.js'
import { percent, source } from '../utils/format.js'

export default function Relationships() {
  const [params, setParams] = useSearchParams()
  const id = params.get('doc') || ''
  const documents = useApi(() => api.documents({ status: 'completed', page_size: 200 }))
  const related = useApi(() => (id ? api.related(id) : Promise.resolve(null)), [id])
  const data = related.data?.document.id === id ? related.data : null

  const graph = useMemo(() => {
    if (!data) return null
    const root = data.document
    return {
      nodes: [root, ...data.related.map((r) => ({ id: r.document_id, name: r.name }))].map((d) => ({ id: d.id, label: d.name, type: 'document' })),
      edges: data.related.map((r) => ({ id: `e-${r.document_id}`, source: root.id, target: r.document_id, type: 'DOCUMENT_RELATED_TO_DOCUMENT' })),
    }
  }, [data])

  return (
    <>
      <PageHeader title="Document Relationships" subtitle="Similarity is the average best-matching cosine score between chunks, in both directions">
        <select className="input max-w-xs" value={id} onChange={(e) => setParams(e.target.value ? { doc: e.target.value } : {})} aria-label="Document">
          <option value="">Choose a document</option>
          {documents.data?.items.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </PageHeader>
      {(related.error || documents.error) && <ErrorBox message={related.error || documents.error} />}
      {!id ? <Empty title="Choose a document to see what it connects to" />
        : !data ? !related.error && <Spinner />
          : data.related.length === 0 ? <Empty title="No other processed documents">Upload at least two documents.</Empty> : (
            <>
              <Card title="Related document graph — click a node to explore from it" className="mb-4">
                <Graph height={320} nodes={graph.nodes} edges={graph.edges} onNode={(n) => n && n.id !== id && setParams({ doc: n.id })} />
              </Card>
              <div className="space-y-3">
                {data.related.map((r) => (
                  <Card key={r.document_id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link className="font-semibold text-indigo-600" to={`/documents/${r.document_id}`}>{r.name}</Link>
                      <div className="flex items-center gap-3">
                        <span className="text-lg font-semibold">{r.percentage}%</span>
                        <Button onClick={() => setParams({ doc: r.document_id })}>Explore</Button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1 text-xs">
                      {r.common_topics.length ? r.common_topics.map((t) => <span key={t} className="rounded-full bg-amber-100 px-2 py-0.5">{t}</span>) : <span className="text-slate-400">No common topics</span>}
                    </div>
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer">Matching excerpts ({r.excerpts.length})</summary>
                      {r.excerpts.map((x) => (
                        <div key={`${x.source.chunk_id}-${x.related.chunk_id}`} className="mt-3 grid gap-2 md:grid-cols-2">
                          {[x.source, x.related].map((c, i) => (
                            <div key={c.chunk_id} className="rounded bg-slate-50 p-3">
                              <p className="mb-1 text-xs text-slate-400">{i ? r.name : data.document.name} · {source(c)} · {percent(x.similarity)}</p>
                              <p className="break-words whitespace-pre-wrap">{c.text}</p>
                            </div>
                          ))}
                        </div>
                      ))}
                    </details>
                  </Card>
                ))}
              </div>
            </>
          )}
    </>
  )
}
