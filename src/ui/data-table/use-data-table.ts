import { useCallback, useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useLocation, useSearchParams } from 'react-router-dom'
import { readListState, writeListState, type ListPage, type ListState } from '@/features/list/contract'

export type DataTableConfig<T = unknown> = {
  /** API path that returns `ListPage<T>`, e.g. `/api/admin/users`. */
  endpoint: string
  /** Facet ids the list accepts; must match the server's `ListSpec.facets`. */
  facets?: readonly string[]
  /** Must match the server's `ListSpec.defaultSort`. */
  defaultSort: string
  /**
   * Refetch the shown page every N milliseconds, decided from the rows on screen (`false`: only on focus and
   * after writes). For lists whose rows change on the server by themselves, such as payment statuses.
   * Paused while the browser tab is hidden.
   */
  refresh?: (page: ListPage<T> | undefined) => number | false
  /** Other URL parameters this list keeps (a date range, an employee). They stay in the page URL and go to the API unchanged; `setExtra` changes them. */
  extra?: readonly string[]
}

/**
 * List state lives in the page URL, so refresh, Back, and shared links keep the same view.
 * The URL follows a change only after the Shell's loader has answered. Until then `useAddress` holds the parameters the
 * URL is going to, so the table shows them at once and a second change builds on the first instead of undoing it.
 * The previous page of rows stays in `data` while the next one loads (no flicker); pages seen before show at once.
 * Writes made through `request` refetch the list, so callers need no manual reload.
 */
export function useDataTable<T>({ endpoint, facets = [], defaultSort, refresh, extra = [] }: DataTableConfig<T>) {
  const [params, go] = useAddress()
  const state = useMemo(() => readListState(params, facets), [params, facets])
  const extraValues = useMemo(() => Object.fromEntries(extra.map((key) => [key, params.get(key) ?? ''])), [params, extra])
  /** The list state plus the extra parameters, as a query string (also what an export link needs). */
  const query = useMemo(() => withExtra(writeListState(state), extraValues).toString(), [state, extraValues])
  const { data, error, isPlaceholderData } = useQuery<ListPage<T>>({
    queryKey: [query ? `${endpoint}?${query}` : endpoint], placeholderData: keepPreviousData,
    refetchInterval: refresh ? (current) => refresh(current.state.data) : false,
  })

  /** Changing anything but the page returns to page 1. Typing in search replaces the history entry. */
  const update = useCallback((patch: Partial<ListState>) => {
    const next = { ...state, ...patch }
    if (!('page' in patch)) next.page = 1
    if (next.sort === defaultSort) next.sort = ''
    go(withExtra(writeListState(next), extraValues), 'q' in patch)
  }, [state, defaultSort, go, extraValues])

  /** Changes extra parameters (an empty string removes one) and returns to page 1. */
  const setExtra = useCallback((patch: Record<string, string>) => {
    go(withExtra(writeListState({ ...state, page: 1 }), { ...extraValues, ...patch }), false)
  }, [state, go, extraValues])

  return { state, defaultSort, effectiveSort: state.sort || defaultSort, data, loading: data === undefined || isPlaceholderData, error: error?.message, update, extra: extraValues, setExtra, query }
}

/** The URL's parameters, or those of a change still on its way there. A new history entry (its `key`) ends the wait: the change arrived, or Back took its place. */
function useAddress(): [URLSearchParams, (next: URLSearchParams, replace: boolean) => void] {
  const [params, setParams] = useSearchParams()
  const { key } = useLocation()
  const [pending, setPending] = useState<{ from: string; params: URLSearchParams; replace: boolean } | null>(null)
  const waiting = pending?.from === key ? pending : null
  if (pending && !waiting) setPending(null) // Back can return to `from`, where it must not come alive again
  const go = useCallback((next: URLSearchParams, wanted: boolean) => {
    // A change that takes the place of one still on its way also takes over its history entry.
    const replace = wanted && waiting?.replace !== false
    setPending({ from: key, params: next, replace })
    setParams(next, { replace })
  }, [key, waiting, setParams])
  return [waiting?.params ?? params, go]
}

function withExtra(params: URLSearchParams, extra: Record<string, string>) {
  for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value)
  return params
}

export type DataTableState<T> = ReturnType<typeof useDataTable<T>>
