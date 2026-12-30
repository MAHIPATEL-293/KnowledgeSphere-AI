import { Link } from 'react-router-dom'
import { Bars, Donut } from '../components/Charts.jsx'
import Icon from '../components/Icon.jsx'
import { Card, Empty, ErrorBox, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api } from '../services/api.js'
import { BUSY, dateTime, readable } from '../utils/format.js'

const STATS = [['documents', 'Documents', 'documents', 'bg-indigo-50 text-indigo-600'], ['processed', 'Processed', 'check', 'bg-emerald-50 text-emerald-600'],
  ['chunks', 'Text chunks', 'chunks', 'bg-sky-50 text-sky-600'], ['embeddings', 'Embeddings', 'vector', 'bg-violet-50 text-violet-600'],
  ['relationships', 'Relationships', 'links', 'bg-amber-50 text-amber-600'], ['nodes', 'Graph nodes', 'graph', 'bg-rose-50 text-rose-500']]

export default function Dashboard() {
  const { data, error, reload } = useApi(api.dashboard, [], (d) => d.recent_documents.some((x) => BUSY.includes(x.status)))
  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Spinner />

  return (
    <>
      <PageHeader title="Dashboard" subtitle={api.readOnly ? 'Figures from the published library' : 'Live figures from your MongoDB database'} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {STATS.map(([key, label, icon, tint]) => (
          <Card key={key}>
            <span className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl ${tint}`}><Icon name={icon} /></span>
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-0.5 text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">{data.totals[key].toLocaleString()}</p>
          </Card>
        ))}
      </div>
      {data.totals.documents === 0 ? (
        <div className="mt-6"><Empty title="No documents yet"><Link className="text-indigo-600 underline" to="/upload">Upload your first PDF, DOCX or TXT file</Link></Empty></div>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <Card title="Processing status"><Donut data={data.status} /></Card>
          <Card title="Graph nodes by type"><Bars data={data.node_types} /></Card>
          <Card title="Graph edges by type"><Bars horizontal data={data.edge_types.map((e) => ({ ...e, name: readable(e.name) }))} /></Card>
          <Card title="Recent uploads">
            <ul className="space-y-2 text-sm">
              {data.recent_documents.map((d) => (
                <li key={d.id} className="flex justify-between gap-2">
                  <Link className="truncate text-indigo-600" to={`/documents/${d.id}`}>{d.name}</Link>
                  <StatusBadge status={d.status} />
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Recent searches">
            {data.recent_searches.length === 0 && <p className="text-sm text-slate-400">No searches yet</p>}
            <ul className="space-y-2 text-sm">
              {data.recent_searches.map((s) => (
                <li key={s.id} className="flex justify-between gap-2">
                  <Link className="truncate text-indigo-600" to={`/search?q=${encodeURIComponent(s.query)}`}>{s.query}</Link>
                  <span className="whitespace-nowrap text-slate-400">{s.result_count} results</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Processing and graph activity">
            <ul className="space-y-2 text-sm">
              {data.activity.map((j) => (
                <li key={j.id}>
                  <div className="flex justify-between gap-2"><span className="truncate">{j.document_name}</span><StatusBadge status={j.status} /></div>
                  <p className="text-xs text-slate-400">{dateTime(j.updated_at)}{j.graph && ` · graph: ${j.graph.nodes} nodes, ${j.graph.edges} edges`}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </>
  )
}
