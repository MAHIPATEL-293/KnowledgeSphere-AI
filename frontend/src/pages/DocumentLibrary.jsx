import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../components/Toast.jsx'
import { Button, Card, Empty, ErrorBox, Modal, PageHeader, Pagination, Spinner, StatusBadge } from '../components/ui.jsx'
import Download from '../components/Download.jsx'
import useApi from '../hooks/useApi.js'
import { api, errorMessage } from '../services/api.js'
import { BUSY, dateTime, fileSize, pageCount } from '../utils/format.js'

export default function DocumentLibrary() {
  const toast = useToast()
  const [filters, setFilters] = useState({ q: '', extension: '', status: '' })
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState(null)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const list = useApi(
    () => api.documents({ page, page_size: 10, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) }),
    [page, filters], (d) => d.items.some((x) => BUSY.includes(x.status)),
  )

  const filter = (key) => (e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1) }
  const run = async (action, message) => {
    setSaving(true)
    try {
      await action()
      toast(message)
      setDialog(null)
      if (dialog?.type === 'delete' && list.data.items.length === 1 && page > 1) setPage(page - 1)
      else await list.reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageHeader title="Document Library"><Link to="/upload" className="rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700">Upload documents</Link></PageHeader>
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <input className="input grow" placeholder="Filter by name" value={filters.q} onChange={filter('q')} />
          <select className="input" value={filters.extension} onChange={filter('extension')} aria-label="File type">
            <option value="">All types</option><option value=".pdf">PDF</option><option value=".docx">DOCX</option><option value=".txt">TXT</option><option value=".png">PNG</option><option value=".jpg">JPG</option><option value=".jpeg">JPEG</option>
          </select>
          <select className="input" value={filters.status} onChange={filter('status')} aria-label="Status">
            <option value="">All statuses</option>
            {['completed', 'processing', 'queued', 'indexing', 'failed'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
        {!list.data ? !list.error && <Spinner /> : list.data.items.length === 0 ? <Empty title="No documents found" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs tracking-wide text-slate-500 uppercase"><tr>{['Name', 'Size', 'Uploaded', 'Pages', 'Chunks', 'Status', 'Actions'].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {list.data.items.map((d) => (
                  <tr key={d.id} className="border-t border-slate-100 align-top transition hover:bg-slate-50/70">
                    <td className="max-w-xs p-2">
                      <Link className="font-medium break-words text-indigo-600" to={`/documents/${d.id}`}>{d.name}</Link>
                      {d.error && <p className="text-xs text-rose-600">{d.error}</p>}
                    </td>
                    <td className="p-2 whitespace-nowrap">{fileSize(d.size)}</td>
                    <td className="p-2">{dateTime(d.uploaded_at)}</td>
                    <td className="p-2">{pageCount(d)}</td>
                    <td className="p-2">{d.chunk_count}</td>
                    <td className="p-2"><StatusBadge status={d.status} /></td>
                    <td className="p-2">
                      <div className="flex gap-3 whitespace-nowrap text-indigo-600">
                        <Download id={d.id} />
                        {!api.readOnly && <>
                        <button type="button" onClick={() => { setName(d.name); setDialog({ type: 'rename', doc: d }) }}>Rename</button>
                        <button type="button" disabled={BUSY.includes(d.status)} className="disabled:opacity-40" onClick={() => run(() => api.process(d.id), 'Reprocessing started')}>Reprocess</button>
                        <button type="button" disabled={BUSY.includes(d.status)} className="text-rose-600 disabled:opacity-40" onClick={() => setDialog({ type: 'delete', doc: d })}>Delete</button>
                        </>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && <Pagination page={page} pageSize={10} total={list.data.total} onChange={setPage} />}
      </Card>
      {dialog?.type === 'rename' && (
        <Modal title="Rename document" onClose={() => setDialog(null)}>
          <form onSubmit={(e) => { e.preventDefault(); run(() => api.rename(dialog.doc.id, name), 'Document renamed') }}>
            <input autoFocus className="input w-full" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="mt-4 flex justify-end gap-2">
              <Button onClick={() => setDialog(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={saving || !name.trim()}>Save</Button>
            </div>
          </form>
        </Modal>
      )}
      {dialog?.type === 'delete' && (
        <Modal title="Delete document?" onClose={() => setDialog(null)}>
          <p className="text-sm">This permanently removes “{dialog.doc.name}”, its file, chunks, embeddings and graph nodes.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="danger" disabled={saving} onClick={() => run(() => api.remove(dialog.doc.id), 'Document deleted')}>Delete</Button>
          </div>
        </Modal>
      )}
    </>
  )
}
