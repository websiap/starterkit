import { useEffect, useRef } from 'react'
import { QueryClient } from '@tanstack/react-query'
import { useBlocker, useBeforeUnload } from 'react-router-dom'
import type { AuthUser } from '@/features/auth/contract'
import { LOCALE, t } from '@/locale'

export const date = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })
/** Outlet context shared by every page in both SPAs. */
/** What an area's pages get from the Shell (`useOutletContext`): the user, a reload, and the name of their role. */
export type Workspace = { user: AuthUser; refresh: () => Promise<void>; roleLabel: string }

/**
 * Server data for both SPAs. A query key is `[url]` (list filters are part of the url); the default `queryFn` GETs it.
 * Revisiting a page shows the cached response at once and refetches in the background.
 */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, queryFn: ({ queryKey }) => request(queryKey[0] as string) } },
})

/** A failed request. `data` is the parsed response body, for APIs that return more than `error` (for example field `errors`). */
export class RequestError extends Error {
  constructor(message: string, readonly status: number, readonly data: unknown) { super(message) }
}

/**
 * `fetch` for a page's own calls: when the network fails, the browser's English message ("Failed to fetch") becomes one in
 * the app's language. It stays a TypeError, which is how callers tell a lost connection from an answer (Shell's offline start).
 */
export async function send(path: string, init?: RequestInit): Promise<Response> {
  try { return await fetch(path, init) } catch (error) {
    throw error instanceof TypeError ? new TypeError(t('Koneksi terputus. Periksa internet, lalu coba lagi.'), { cause: error }) : error
  }
}

export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await send(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  // Not JSON: an error page from Cloudflare or a proxy instead of the API's answer.
  const data = await response.json().catch(() => undefined) as (T & { error?: string }) | undefined
  if (!response.ok || data === undefined) throw new RequestError(data?.error || t('Permintaan gagal. Coba lagi.'), response.status, data ?? {})
  if (method !== 'GET') void queryClient.invalidateQueries() // a write may change any list or stat; mounted queries refetch
  return data
}

export function useUnsaved(dirty: boolean, busy: boolean) {
  const bypass = useRef(false)
  // Only leaving the page loses the form: a change of the query (a drawer's ?view=, a tab) does not.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !bypass.current && (dirty || busy) && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (!busy && window.confirm(t('Perubahan belum disimpan. Abaikan perubahan?'))) blocker.proceed()
    else blocker.reset()
  }, [blocker, busy])
  useBeforeUnload((event) => { if (!bypass.current && (dirty || busy)) { event.preventDefault(); event.returnValue = '' } })
  return bypass
}
