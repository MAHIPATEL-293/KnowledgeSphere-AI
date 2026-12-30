import { useEffect, useState } from 'react'
import { useToast } from '../components/Toast.jsx'
import { Button, Card, ErrorBox, PageHeader, Spinner } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api, errorMessage } from '../services/api.js'

const FIELDS = [
  ['chunk_size', 'Chunk size (words)', 40, 200, 1], ['chunk_overlap', 'Chunk overlap (words)', 0, 100, 1],
  ['top_k', 'Default search results', 1, 50, 1], ['search_threshold', 'Default search threshold', 0, 1, 0.01],
  ['chunk_similarity_threshold', 'Chunk link threshold', 0.2, 0.99, 0.01],
  ['document_similarity_threshold', 'Document link threshold', 0.1, 0.99, 0.01],
  ['keywords_per_document', 'Keywords per document', 3, 30, 1],
]

export default function Settings() {
  const toast = useToast()
  const settings = useApi(api.settings)
  const health = useApi(api.health)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (settings.data) setForm(settings.data) }, [settings.data])

  const run = async (action, message) => {
    setBusy(true)
    try {
      await action()
      toast(message)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
      health.reload()
    }
  }

  if (settings.error) return <ErrorBox message={settings.error} onRetry={settings.reload} />
  if (!form) return <Spinner />

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Processing and search">
          <form onSubmit={(e) => { e.preventDefault(); run(async () => setForm(await api.saveSettings(Object.fromEntries(FIELDS.map(([k]) => [k, Number(form[k])])))), 'Settings saved') }}>
            {FIELDS.map(([key, label, min, max, step]) => (
              <label key={key} className="mb-3 flex items-center justify-between gap-3 text-sm">
                {label}
                <input required type="number" className="input w-28" min={min} max={max} step={step} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              </label>
            ))}
            <Button type="submit" variant="primary" disabled={busy}>Save settings</Button>
            <p className="mt-2 text-xs text-slate-500">Chunk settings apply after reprocessing. The model reads at most 256 tokens, so large chunks would be cut off.</p>
          </form>
        </Card>
        <div className="space-y-4">
          <Card title="System">
            <dl className="space-y-1 text-sm">
              <div>Database: {health.data?.database ?? '…'}</div>
              <div>Embedding model: {health.data?.model?.replace('_', ' ') ?? '…'}</div>
              <div className="break-words">{form.model}</div>
              <div>Vector search: {form.vector_backend}</div>
              <div>spaCy entities: {form.use_spacy ? 'on' : 'off'}</div>
              <div>Upload limit: {form.max_file_mb} MB</div>
            </dl>
          </Card>
          <Card title="Maintenance">
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => run(api.loadModel, 'Model loaded')}>Load model</Button>
              <Button disabled={busy} onClick={() => run(api.rebuildGraph, 'Knowledge graph rebuilt')}>Rebuild graph</Button>
              <Button disabled={busy} onClick={() => run(api.reprocessAll, 'Reprocessing started')}>Reprocess all documents</Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}
