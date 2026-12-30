import { Bars, Donut, Lines } from '../components/Charts.jsx'
import { Card, ErrorBox, PageHeader, Spinner } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api } from '../services/api.js'

export default function Analytics() {
  const docs = useApi(api.documentAnalytics)
  const emb = useApi(api.embeddingAnalytics)
  if (docs.error || emb.error) return <ErrorBox message={docs.error || emb.error} onRetry={() => { docs.reload(); emb.reload() }} />
  if (!docs.data || !emb.data) return <Spinner />
  const d = docs.data

  return (
    <>
      <PageHeader title="Analytics" subtitle={`${d.total_chunks} chunks · ${emb.data.total} embeddings · ${emb.data.dimensions} dimensions · model ${emb.data.model_status.replace('_', ' ')}`} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Documents uploaded over time"><Bars data={d.uploads} x="date" y="count" /></Card>
        <Card title="Document types"><Donut data={d.types} /></Card>
        <Card title="Embeddings generated per day (currently stored)"><Bars data={emb.data.by_day} x="date" y="count" /></Card>
        <Card title="Embeddings per document"><Bars horizontal data={emb.data.by_document} /></Card>
        <Card title="Processing jobs"><Donut data={emb.data.jobs} /></Card>
        <Card title="Most common topics"><Bars horizontal data={d.top_topics} label="Mentions" /></Card>
        <Card title="Most searched keywords"><Bars horizontal data={d.searched_keywords} label="Searches" /></Card>
        <Card title="Most connected documents"><Bars horizontal data={d.connected_documents} label="Connections" /></Card>
        <Card title="Knowledge graph growth" className="xl:col-span-2"><Lines data={d.graph_growth} keys={['nodes', 'edges']} /></Card>
      </div>
    </>
  )
}
