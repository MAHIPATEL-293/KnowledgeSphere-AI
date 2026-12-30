import { createContext, useCallback, useContext, useState } from 'react'

const ToastContext = createContext(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, type = 'success') => {
    const id = Date.now() + Math.random()
    setItems((list) => [...list, { id, message, type }])
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 4500)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="fixed right-4 bottom-4 z-50 space-y-2" role="status">
        {items.map((t) => (
          <div key={t.id} className={`max-w-sm rounded-xl border border-l-4 bg-white px-4 py-3 text-sm shadow-lg ${t.type === 'error' ? 'border-rose-200 border-l-rose-500 text-rose-700' : 'border-slate-200 border-l-emerald-500 text-slate-800'}`}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
