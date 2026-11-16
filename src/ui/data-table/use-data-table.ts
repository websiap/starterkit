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
}

/**
 * List state lives in the page URL, so refresh, Back, and shared links keep the same view.
 * The previous page of rows stays in `data` while the next one loads (no flicker); pages seen before show at once.
 * Writes made through `request` refetch the list, so callers need no manual reload.
 */
export function useDataTable<T>({ endpoint, facets = [], defaultSort, refresh }: DataTableConfig<T>) {
  const [params, setParams] = useSearchParams()
  const state = useMemo(() => readListState(params, facets), [params, facets])
  const query = useMemo(() => writeListState(state).toString(), [state])
  const { data, error, isPlaceholderData } = useQuery<ListPage<T>>({
    queryKey: [query ? `${endpoint}?${query}` : endpoint], placeholderData: keepPreviousData,
    refetchInterval: refresh ? (current) => refresh(current.state.data) : false,
  })

  /** Changing anything but the page returns to page 1. Typing in search replaces the history entry. */
  const update = useCallback((patch: Partial<ListState>) => {
    const next = { ...state, ...patch }
    if (!('page' in patch)) next.page = 1
    if (next.sort === defaultSort) next.sort = ''
    setParams(writeListState(next), { replace: 'q' in patch })
  }, [state, defaultSort, setParams])

  return { state, effectiveSort: state.sort || defaultSort, data, loading: data === undefined || isPlaceholderData, error: error?.message, update }
}

export type DataTableState<T> = ReturnType<typeof useDataTable<T>>
