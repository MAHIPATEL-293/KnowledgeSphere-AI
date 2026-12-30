import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { ErrorBox } from '../components/ui.jsx'
import useApi from '../hooks/useApi.js'
import { api } from '../services/api.js'

const GROUPS = [
  ['Workspace', [['/', 'Dashboard', 'dashboard'], ['/documents', 'Document Library', 'documents'], ['/upload', 'Upload Documents', 'upload']]],
  ['Discover', [['/search', 'Semantic Search', 'search'], ['/graph', 'Knowledge Graph', 'graph'], ['/relationships', 'Relationships', 'links'], ['/topics', 'Topic Explorer', 'topics']]],
  ['Manage', [['/analytics', 'Analytics', 'analytics'], ['/settings', 'Settings', 'settings']]],
]

const Logo = () => (
  <div className="flex items-center gap-3">
    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600"><Icon name="graph" /></span>
    <div>
      <p className="leading-tight font-semibold text-slate-900">KnowledgeSphere AI</p>
      <p className="text-xs text-slate-400">Local document intelligence</p>
    </div>
  </div>
)

export default function AppLayout() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const health = useApi(api.health, [pathname])

  return (
    <div className="min-h-screen lg:flex">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white p-4 lg:hidden">
        <Logo />
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Menu" className="rounded-xl border border-slate-200 p-2"><Icon name="menu" /></button>
      </header>
      <aside className={`${open ? 'block' : 'hidden'} thin-scroll shrink-0 border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64 lg:overflow-y-auto`}>
        <div className="hidden px-5 py-6 lg:block"><Logo /></div>
        <nav className="space-y-5 p-3">
          {GROUPS.map(([group, links]) => (
            <div key={group}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{group}</p>
              {links.filter(([to]) => !api.readOnly || to !== '/settings').map(([to, label, icon]) => (
                <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}
                  className={({ isActive }) => `mb-0.5 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${isActive ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'}`}>
                  <Icon name={icon} />
                  {label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        <div className="mx-auto max-w-[1500px]">
          {health.error && <ErrorBox message={health.error} onRetry={health.reload} />}
          {health.data?.database === 'unreachable' && <ErrorBox message="MongoDB is unreachable. Start the MongoDB service, then retry." onRetry={health.reload} />}
          {health.data?.model === 'error' && <ErrorBox message={health.data.model_error} />}
          <Outlet />
        </div>
      </main>
    </div>
  )
}
