import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bars } from '../components/Charts.jsx'
import Graph from '../components/Graph.jsx'
import { Card, Empty, ErrorBox, PageHeader, Pagination, Spinner } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api } from '../services/api.js'

export default function Topics() {
  const [params, setParams] = useSearchParams()
  const selected = params.get('topic')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const topics = useApi(() => api.topics({ page, page_size: 24, ...(q && { q }) }), [page, q])
  const detail = useApi(() => (selected ? api.topicDocuments(selected) : Promise.resolve(null)), [selected])
  const chart = useMemo(() => (topics.data?.items || []).slice(0, 10).map((t) => ({ name: t.label, value: t.frequency })), [topics.data])
  const data = detail.data?.topic.id === selected ? detail.data : null

  return (
    <>
      <PageHeader title="Topic Explorer" subtitle="Keywords from TF-IDF and frequency analysis; entities from capitalisation rules">
        <input className="input" placeholder="Filter topics" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
      </PageHeader>
      {topics.error && <ErrorBox message={topics.error} onRetry={topics.reload} />}
      {!topics.data ? !topics.error && <Spinner /> : topics.data.total === 0 ? <Empty title="No topics found" /> : (
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <Card title="Most frequent on this page"><Bars horizontal data={chart} label="Mentions" /></Card>
            <Card title={`Topics (${topics.data.total})`}>
              <div className="flex flex-wrap gap-2">
                {topics.data.items.map((t) => (
                  <button type="button" key={t.id} onClick={() => setParams({ topic: t.id })}
                    className={`rounded-full border px-3 py-1 text-sm ${t.id === selected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 hover:bg-slate-100'}`}>
                    {t.label} <span className="opacity-60">{t.frequency} · {t.document_count} doc</span>
                  </button>
                ))}
              </div>
              <Pagination page={page} pageSize={24} total={topics.data.total} onChange={setPage} />
            </Card>
          </div>
          <div className="min-w-0 space-y-4">
            {detail.error && <ErrorBox message={detail.error} />}
            {!selected ? <Empty title="Select a topic to see its documents and related keywords" /> : !data ? !detail.error && <Spinner /> : (
              <>
                <Card title={`Documents mentioning “${data.topic.label}”`}>
                  {data.documents.map((d) => (
                    <div key={d.id} className="mb-3 text-sm">
                      <Link className="font-medium text-indigo-600" to={`/documents/${d.id}?chunk=${d.first_chunk_id}`}>{d.name}</Link>
                      <span className="text-slate-400"> · {d.matching_chunks} matching chunk(s)</span>
                      <p className="mt-1 line-clamp-2 text-slate-500">{d.excerpt}</p>
                    </div>
                  ))}
                </Card>
                <Card title="Topic relationships">
                  {data.related.length === 0 ? <p className="text-sm text-slate-400">No related keywords yet</p>
                    : <Graph height={340} nodes={data.graph.nodes} edges={data.graph.edges} focus={null} onNode={(n) => n && setParams({ topic: n.id })} />}
                </Card>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
