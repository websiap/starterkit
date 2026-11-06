import { useCallback, useEffect, useRef, useState } from 'react'
import { useBlocker, useBeforeUnload } from 'react-router-dom'
import type { AuthUser } from '@/features/auth/contract'

export const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
/** Outlet context shared by every page in both SPAs. */
export type Workspace = { user: AuthUser; refresh: () => Promise<void> }

export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await response.json() as T & { error?: string }
  if (!response.ok) throw new Error(data.error || 'Permintaan gagal. Coba lagi.')
  return data
}

export function useUnsaved(dirty: boolean, busy: boolean) {
  const bypass = useRef(false)
  const blocker = useBlocker(() => !bypass.current && (dirty || busy))
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (!busy && window.confirm('Perubahan belum disimpan. Abaikan perubahan?')) blocker.proceed()
    else blocker.reset()
  }, [blocker, busy])
  useBeforeUnload((event) => { if (!bypass.current && (dirty || busy)) { event.preventDefault(); event.returnValue = '' } })
  return bypass
}

/** Loads JSON for a page. `data` stays undefined until loaded; `reload` fetches again. */
export function useRequest<T>(path: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({})
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    setState({})
    request<T>(path).then(
      (data) => { if (active) setState({ data }) },
      (error) => { if (active) setState({ error: error instanceof Error ? error.message : 'Gagal memuat data.' }) },
    )
    return () => { active = false }
  }, [path, version])
  return { ...state, reload: useCallback(() => setVersion((v) => v + 1), []) }
}
