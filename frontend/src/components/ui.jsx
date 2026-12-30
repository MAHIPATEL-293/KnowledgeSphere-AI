export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[1.7rem] font-semibold tracking-tight break-all text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

export function Card({ title, action, className = '', children }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgb(20_23_31/0.04),0_8px_24px_-16px_rgb(20_23_31/0.10)] ${className}`}>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

const VARIANTS = {
  primary: 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700',
  secondary: 'border border-slate-200 bg-white hover:bg-slate-50',
  danger: 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
}

export function Button({ variant = 'secondary', className = '', ...props }) {
  return <button type="button" {...props} className={`rounded-xl px-3.5 py-2 text-sm font-medium transition focus-visible:ring-4 focus-visible:ring-indigo-100 disabled:opacity-50 ${VARIANTS[variant]} ${className}`} />
}

export const Spinner = () => (
  <div className="flex justify-center p-8" aria-label="Loading">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
  </div>
)

export const Empty = ({ title, children }) => (
  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
    <p className="font-medium">{title}</p>
    <div className="mt-1 text-sm text-slate-500">{children}</div>
  </div>
)

export const ErrorBox = ({ message, onRetry }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700" role="alert">
    <span>{message}</span>
    {onRetry && <Button onClick={onRetry}>Retry</Button>}
  </div>
)

const STATUS = { completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200', failed: 'bg-rose-50 text-rose-700 ring-rose-200' }

export const StatusBadge = ({ status }) => (
  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${STATUS[status] || 'bg-amber-50 text-amber-700 ring-amber-200'}`}>{status}</span>
)

export function Pagination({ page, pageSize, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages === 1) return null
  return (
    <div className="mt-4 flex items-center justify-end gap-3 text-sm">
      <Button disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
      <span>Page {page} of {pages}</span>
      <Button disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</Button>
    </div>
  )
}

export function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/20 p-4 backdrop-blur-sm" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="mb-3 text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  )
}

export function Highlight({ text, terms }) {
  if (!terms?.length) return text
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const parts = text.split(new RegExp(`\\b(${escaped.join('|')})`, 'gi'))
  return parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}
