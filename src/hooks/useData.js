import { useCallback, useEffect, useRef, useState, useContext, createContext } from 'react'
import { message, rpc } from '../services/api'
export const Context = createContext(null)
export const useApp = () => useContext(Context)

export function useData(name, params = {}, enabled = true) {
  const key = JSON.stringify([name, params])
  const [rev, setRev] = useState(0)
  const [state, set] = useState({})
  useEffect(() => {
    if (!enabled) {
      set({})
      return
    }
    let active = true
    const [method, args] = JSON.parse(key)
    set((old) => (old.key === key ? { ...old, error: null, refreshing: true } : { key, loading: true }))
    rpc(method, args).then(
      (data) => {
        if (active) set({ key, data })
      },
      (e) => {
        if (active) set({ key, error: message(e) })
      },
    )
    return () => {
      active = false
    }
  }, [key, rev, enabled])
  const refresh = useCallback(() => setRev((r) => r + 1), [])
  return { ...(enabled && state.key === key ? state : { loading: enabled }), refresh }
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const locked = useRef(false)
  async function run(fn) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      return await fn()
    } catch (e) {
      setError(message(e))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  return { run, busy, error, setError }
}
export function useDelay(value, ms = 300) {
  const [delayed, set] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => set(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return delayed
}
