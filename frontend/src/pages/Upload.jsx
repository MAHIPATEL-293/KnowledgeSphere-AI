import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../components/Toast.jsx'
import { Button, Card, PageHeader, StatusBadge } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api, errorMessage } from '../services/api.js'
import { BUSY, fileSize } from '../utils/format.js'

export default function Upload() {
  const toast = useToast()
  const [files, setFiles] = useState([])
  const [results, setResults] = useState([])
  const [progress, setProgress] = useState(null)
  const settings = useApi(api.settings)
  const maxMb = settings.data?.max_file_mb ?? 25

  const add = (list) => {
    const valid = [...list].filter((f) => {
      if (!/\.(pdf|docx|txt|png|jpe?g)$/i.test(f.name)) return toast(`${f.name}: only PDF, DOCX, TXT, PNG and JPG are supported`, 'error')
      if (f.size > maxMb * 1048576) return toast(`${f.name}: larger than ${maxMb} MB`, 'error')
      return true
    })
    setFiles((old) => [...old, ...valid].slice(0, 20))
  }

  const submit = async () => {
    setProgress(0)
    try {
      const response = await api.upload(files, setProgress)
      setResults(response.results)
      setFiles([])
      toast(`${response.results.filter((r) => r.status === 'accepted').length} file(s) accepted`)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setProgress(null)
    }
  }

  return (
    <>
      <PageHeader title="Upload Documents" subtitle={`PDF, DOCX, TXT, PNG or JPG · scanned pages are read with OCR · up to ${maxMb} MB each · 20 files at a time`} />
      {api.readOnly && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Uploads are public: everyone who opens this site can read and download your file. Do not upload private or copyrighted files.</p>}
      <Card>
        <label className="block cursor-pointer rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-12 text-center transition hover:border-indigo-300 hover:bg-indigo-50"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files) }}>
          <span className="font-medium">Drop files here or click to choose</span>
          <input type="file" multiple accept=".pdf,.docx,.txt,.png,.jpg,.jpeg" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
        </label>
        {files.map((f, i) => (
          <div key={`${f.name}-${i}`} className="mt-2 flex justify-between gap-2 text-sm">
            <span className="truncate">{f.name} <span className="text-slate-400">{fileSize(f.size)}</span></span>
            <button type="button" className="text-rose-600" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <Button variant="primary" className="mt-4" disabled={!files.length || progress !== null} onClick={submit}>
          {progress === null ? `Upload ${files.length || ''} file(s)` : `Uploading ${progress}%`}
        </Button>
      </Card>
      {results.length > 0 && (
        <Card title="Results" className="mt-4">
          {results.map((r, i) => <Result key={`${r.document_id}-${i}`} result={r} />)}
          <Link to="/documents" className="text-sm text-indigo-600 underline">Go to the library</Link>
        </Card>
      )}
    </>
  )
}

function Result({ result }) {
  const accepted = result.status === 'accepted'
  const status = useApi(() => (accepted ? api.processingStatus(result.document_id) : Promise.resolve(null)),
    [result.document_id], (d) => BUSY.includes(d.status))
  const job = status.data?.job
  return (
    <div className="mb-3 text-sm">
      <div className="flex justify-between gap-2">
        <span className="truncate font-medium">{result.filename}</span>
        <StatusBadge status={status.data?.status ?? result.status} />
      </div>
      <p className="text-slate-500">{status.data?.error || status.error || job?.stage || result.message}</p>
      {job && (
        <div className="mt-1 h-1.5 rounded bg-slate-200">
          <div className={`h-1.5 rounded ${job.status === 'failed' ? 'bg-rose-500' : 'bg-indigo-600'}`} style={{ width: `${job.progress}%` }} />
        </div>
      )}
    </div>
  )
}
