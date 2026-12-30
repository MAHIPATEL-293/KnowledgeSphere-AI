import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../services/api.js'

/** Fetch on dependency change. Ignores stale responses. Polls while pollWhile(data) is true. */
export default function useApi(fetcher, deps = [], pollWhile) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const sequence = useRef(0)

  const reload = useCallback(async () => {
    const mine = ++sequence.current
    setState((s) => ({ ...s, loading: true }))
    try {
      const data = await fetcher()
      if (mine === sequence.current) setState({ data, error: null, loading: false })
    } catch (e) {
      if (mine === sequence.current) setState((s) => ({ ...s, error: errorMessage(e), loading: false }))
    }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    reload()
    return () => { sequence.current++ }
  }, [reload])

  const polling = Boolean(pollWhile && state.data && pollWhile(state.data))
  useEffect(() => {
    if (!polling) return undefined
    const timer = setInterval(reload, 2000)
    return () => clearInterval(timer)
  }, [polling, reload])

  return { ...state, reload }
}
