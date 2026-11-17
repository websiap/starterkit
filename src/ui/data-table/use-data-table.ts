import { useCallback, useMemo } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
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
 * The previous page of rows stays in `data` while the next one loads (no flicker); pages seen before show at once.
 * Writes made through `request` refetch the list, so callers need no manual reload.
 */
export function useDataTable<T>({ endpoint, facets = [], defaultSort, refresh, extra = [] }: DataTableConfig<T>) {
  const [params, setParams] = useSearchParams()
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
    setParams(withExtra(writeListState(next), extraValues), { replace: 'q' in patch })
  }, [state, defaultSort, setParams, extraValues])

  /** Changes extra parameters (an empty string removes one) and returns to page 1. */
  const setExtra = useCallback((patch: Record<string, string>) => {
    setParams(withExtra(writeListState({ ...state, page: 1 }), { ...extraValues, ...patch }))
  }, [state, setParams, extraValues])

  return { state, effectiveSort: state.sort || defaultSort, data, loading: data === undefined || isPlaceholderData, error: error?.message, update, extra: extraValues, setExtra, query }
}

function withExtra(params: URLSearchParams, extra: Record<string, string>) {
  for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value)
  return params
}

export type DataTableState<T> = ReturnType<typeof useDataTable<T>>
