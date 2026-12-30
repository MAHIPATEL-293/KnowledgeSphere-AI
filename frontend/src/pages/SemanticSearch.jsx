import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useToast } from '../components/Toast.jsx'
import { Button, Card, Empty, ErrorBox, Highlight, PageHeader, Pagination, Spinner } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { findAnswer } from '../services/answer.js'
import { api, errorMessage } from '../services/api.js'
import { dateTime, percent, source } from '../utils/format.js'

export default function SemanticSearch() {
  const toast = useToast()
  const [params] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') || '')
  const [topK, setTopK] = useState(null)
  const [threshold, setThreshold] = useState(null)
  const [selected, setSelected] = useState([])
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [page, setPage] = useState(1)
  const [answer, setAnswer] = useState(null) // { busy } | { found } | { error }
  const settings = useApi(api.settings)
  const documents = useApi(() => api.documents({ status: 'completed', page_size: 200 }))
  const history = useApi(() => api.history({ page, page_size: 8 }), [page])

  useEffect(() => {
    if (!settings.data) return
    setTopK((v) => v ?? settings.data.top_k)
    setThreshold((v) => v ?? settings.data.search_threshold)
  }, [settings.data])

  const search = async (text) => {
    if (text.trim().length < 2) return
    setBusy(true)
    setError(null)
    setAnswer(null)
    try {
      setResult(await api.search({ query: text, top_k: topK || undefined, threshold: threshold ?? undefined, document_ids: selected.length ? selected : undefined }))
      history.reload()
    } catch (e) {
      setError(errorMessage(e))
      setResult(null)
    } finally {
      setBusy(false)
    }
  }

  const answerIt = async () => {
    const { query: question, results } = result
    setAnswer({ question, busy: true })
    let outcome
    try {
      outcome = { found: await findAnswer(question, results) }
    } catch (e) {
      outcome = { error: e.message }
    }
    // ignore the reply if another search has started meanwhile
    setAnswer((now) => (now?.question === question ? { question, ...outcome } : now))
  }

  const clear = async () => {
    try {
      await api.clearHistory()
      setPage(1)
      await history.reload()
      toast('History cleared')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <PageHeader title="Semantic Search" subtitle="Hybrid search: meaning plus exact words. Every result is copied from your documents." />
      <div className={`grid gap-4 ${api.readOnly ? '' : 'xl:grid-cols-[1fr_300px]'}`}>
        <div className="min-w-0">
          <Card>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); search(query) }}>
              <input className="input min-w-0 grow" value={query} maxLength={1000} onChange={(e) => setQuery(e.target.value)} placeholder="What are the major causes of soil erosion?" />
              <Button type="submit" variant="primary" disabled={busy || query.trim().length < 2}>{busy ? 'Searching…' : 'Search'}</Button>
            </form>
            <div className="mt-4 flex flex-wrap gap-6 text-sm">
              <label>Top results
                <input type="number" min="1" max="50" className="input ml-2 w-20" value={topK ?? ''} onChange={(e) => setTopK(Math.min(50, Number(e.target.value)) || '')} />
              </label>
              <label className="flex items-center gap-2">Minimum similarity
                <input type="range" min="0" max="0.9" step="0.05" value={threshold ?? 0.25} onChange={(e) => setThreshold(Number(e.target.value))} />
                <span>{(threshold ?? 0.25).toFixed(2)}</span>
              </label>
            </div>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer">Limit to documents ({selected.length || 'all'})</summary>
              <div className="mt-2 max-h-40 overflow-auto">
                {documents.data?.items.map((d) => (
                  <label key={d.id} className="flex gap-2 py-0.5">
                    <input type="checkbox" checked={selected.includes(d.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, d.id] : selected.filter((x) => x !== d.id))} />
                    {d.name}
                  </label>
                ))}
              </div>
            </details>
          </Card>
          <div className="mt-4 space-y-3">
            {error && <ErrorBox message={error} onRetry={() => search(query)} />}
            {busy && <Spinner />}
            {busy && api.readOnly && <p className="text-center text-sm text-slate-500">The first search downloads the search model, so it takes a little longer.</p>}
            {!busy && result?.results.length === 0 && <Empty title="No passages above the threshold">Lower the minimum similarity or rephrase the query.</Empty>}
            {!busy && result?.results.length > 0 && (
              <Card title="Exact answer">
                {!answer && <>
                  <Button variant="primary" onClick={answerIt}>Highlight the exact answer</Button>
                  <p className="mt-2 text-xs text-slate-500">Works best with an English question. The first use downloads a reading model (about 65 MB).</p>
                </>}
                {answer?.busy && <><Spinner /><p className="text-center text-sm text-slate-500">Reading the top passages…</p></>}
                {answer?.error && <ErrorBox message={answer.error} onRetry={answerIt} />}
                {answer && 'found' in answer && !answer.found && <p className="text-sm text-slate-500">No clear answer found in the top passages.</p>}
                {answer?.found && <>
                  <p className="text-base leading-7 break-words">{answer.found.parts[0]}<mark className="rounded bg-amber-200 px-0.5 font-semibold">{answer.found.parts[1]}</mark>{answer.found.parts[2]}</p>
                  <p className="mt-2 text-sm text-slate-500">
                    From <Link className="font-medium text-indigo-600" to={`/documents/${answer.found.result.document_id}?chunk=${answer.found.result.chunk_id}`}>{answer.found.result.document_name}</Link> · {source(answer.found.result)} · confidence {percent(answer.found.confidence)}
                  </p>
                </>}
              </Card>
            )}
            {!busy && result?.results.map((r, i) => (
              <Card key={r.chunk_id}>
                <div className="flex flex-wrap justify-between gap-2 text-sm">
                  <Link className="font-semibold text-indigo-600" to={`/documents/${r.document_id}?chunk=${r.chunk_id}`}>{i + 1}. {r.document_name}</Link>
                  <span className="text-slate-500">{source(r)} · similarity {percent(r.score)}{r.matched?.length > 0 && ` · exact words: ${r.matched.join(', ')}`}</span>
                </div>
                <div className="my-2 h-1 rounded bg-slate-100"><div className="h-1 rounded bg-indigo-500" style={{ width: percent(Math.max(r.score, 0)) }} /></div>
                <p className="text-sm leading-6 break-words whitespace-pre-wrap"><Highlight text={r.text} terms={result.highlight_terms} /></p>
              </Card>
            ))}
          </div>
        </div>
        {!api.readOnly && <Card title="Search history" className="self-start" action={history.data?.total > 0 && <button type="button" className="text-xs text-rose-600" onClick={clear}>Clear</button>}>
          {history.data?.total === 0 && <p className="text-sm text-slate-400">No searches yet</p>}
          {history.data?.items.map((h) => (
            <button type="button" key={h.id} className="mb-2 block w-full text-left text-sm" onClick={() => { setQuery(h.query); search(h.query) }}>
              <span className="text-indigo-600">{h.query}</span>
              <span className="block text-xs text-slate-400">{dateTime(h.created_at)} · {h.result_count} results</span>
            </button>
          ))}
          {history.data && <Pagination page={page} pageSize={8} total={history.data.total} onChange={setPage} />}
        </Card>}
      </div>
    </>
  )
}
