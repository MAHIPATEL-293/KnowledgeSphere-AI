import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Button, Card, Empty, ErrorBox, PageHeader, Pagination, Spinner, StatusBadge } from '../components/ui.jsx'
import Download from '../components/Download.jsx'
import useApi from '../hooks/useApi.js'
import { api } from '../services/api.js'
import { BUSY, dateTime, fileSize, source, pageCount } from '../utils/format.js'

export default function DocumentPreview() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const chunkId = params.get('chunk')
  const [page, setPage] = useState(1)
  const [view, setView] = useState('content')
  const { data, error, reload } = useApi(
    () => api.preview(id, { page, page_size: 10, ...(chunkId && { chunk_id: chunkId }) }),
    [id, page, chunkId], (d) => BUSY.includes(d.document.status),
  )

  useEffect(() => { setPage(1) }, [id])
  useEffect(() => { if (data && chunkId) document.getElementById(chunkId)?.scrollIntoView({ block: 'center' }) }, [data, chunkId])

  if (error && !data) return <ErrorBox message={error} onRetry={reload} />
  if (!data) return <Spinner />
  const d = data.document
  const meta = [['Type', d.extension.slice(1).toUpperCase()], ['Size', fileSize(d.size)], ['Uploaded', dateTime(d.uploaded_at)],
    ['Processed', dateTime(d.processed_at)], ['Pages', pageCount(d)], ['Words', d.word_count], ['Chunks', d.chunk_count],
    ['Original name', d.original_name], ['SHA-256', `${d.file_hash.slice(0, 16)}…`]]
  const goto = (next) => { setPage(next); setParams({}) }

  return (
    <>
      <PageHeader title={d.name} subtitle="Extracted text preview">
        <StatusBadge status={d.status} />
        <Download id={id} className="btn-link" />
        <Link className="btn-link" to={`/relationships?doc=${id}`}>Related documents</Link>
        <Link className="btn-link" to={`/graph?doc=${id}`}>View in graph</Link>
      </PageHeader>
      {d.error && <ErrorBox message={d.error} />}
      <Card title="Metadata" className="mb-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          {meta.map(([k, v]) => <div key={k}><dt className="text-slate-500">{k}</dt><dd className="break-words">{v}</dd></div>)}
        </dl>
      </Card>
      <Card title="Content" action={
        <div className="flex gap-1">
          <Button variant={view === 'content' ? 'primary' : 'secondary'} onClick={() => setView('content')}>Continuous</Button>
          <Button variant={view === 'chunks' ? 'primary' : 'secondary'} onClick={() => setView('chunks')}>Chunks</Button>
        </div>
      }>
        {data.chunks.length === 0 ? <Empty title={BUSY.includes(d.status) ? 'Processing…' : 'No extracted text'} /> : data.chunks.map((c) => (
          <div key={c.id} id={c.id} className={`mb-3 rounded-lg p-3 ${c.id === chunkId ? 'bg-amber-50 ring-2 ring-amber-300' : view === 'chunks' ? 'bg-slate-50' : ''}`}>
            <p className="mb-1 text-xs text-slate-400">{source(c)}{view === 'chunks' && ` · chunk ${c.chunk_index + 1} · ${c.word_count} words`}</p>
            <p className="text-sm leading-6 break-words whitespace-pre-wrap">{view === 'chunks' || c.id === chunkId ? c.text : c.new_text}</p>
          </div>
        ))}
        <Pagination page={data.page} pageSize={10} total={data.total} onChange={goto} />
      </Card>
    </>
  )
}
