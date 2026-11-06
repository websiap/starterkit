import { useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { readListState, writeListState, type ListPage, type ListState } from '@/features/list/contract'
import { useRequest } from '@/ui/shared'

export type DataTableConfig = {
  /** API path that returns `ListPage<T>`, e.g. `/api/admin/users`. */
  endpoint: string
  /** Facet ids the list accepts; must match the server's `ListSpec.facets`. */
  facets?: readonly string[]
  /** Must match the server's `ListSpec.defaultSort`. */
  defaultSort: string
}

/**
 * List state lives in the page URL, so refresh, Back, and shared links keep the same view.
 * The previous page of rows stays in `data` while the next one loads (no flicker).
 */
export function useDataTable<T>({ endpoint, facets = [], defaultSort }: DataTableConfig) {
  const [params, setParams] = useSearchParams()
  const state = useMemo(() => readListState(params, facets), [params, facets])
  const query = useMemo(() => writeListState(state).toString(), [state])
  const { data, error, reload } = useRequest<ListPage<T>>(query ? `${endpoint}?${query}` : endpoint)
  const last = useRef<ListPage<T>>(undefined)
  if (data) last.current = data

  /** Changing anything but the page returns to page 1. Typing in search replaces the history entry. */
  const update = useCallback((patch: Partial<ListState>) => {
    const next = { ...state, ...patch }
    if (!('page' in patch)) next.page = 1
    if (next.sort === defaultSort) next.sort = ''
    setParams(writeListState(next), { replace: 'q' in patch })
  }, [state, defaultSort, setParams])

  return { state, effectiveSort: state.sort || defaultSort, data: data ?? last.current, loading: !data, error, reload, update }
}

export type DataTableState<T> = ReturnType<typeof useDataTable<T>>
