// Shared by client and server: no React, Hono, or database imports.
// The URL of a list page (`/admin/users?q=bu&sort=-username&page=2&status=active,inactive`) and the
// query string of its API call use the same parameters, so one reader/writer serves both.

export type ListPage<T> = { items: T[]; total: number }

export const PAGE_SIZES = [10, 20, 50] as const
export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100
export const MAX_SEARCH_LENGTH = 100
export const MAX_PAGE = 1_000_000

export type ListState = {
  q: string
  /** Sort key, `-key` for descending, or '' for the list's default order. */
  sort: string
  page: number
  size: number
  /** Selected values per facet, keyed by facet id. */
  filters: Record<string, string[]>
}

const integer = (value: string | null, fallback: number, min: number, max: number) => {
  const number = Number(value)
  return value !== null && /^\d{1,9}$/.test(value) && number >= min && number <= max ? number : fallback
}

/** Lenient reader: anything malformed falls back to the default instead of failing. */
export function readListState(params: URLSearchParams, facets: readonly string[]): ListState {
  const sort = params.get('sort') ?? ''
  return {
    q: (params.get('q') ?? '').trim().slice(0, MAX_SEARCH_LENGTH),
    sort: /^-?[a-z_]{1,40}$/.test(sort) ? sort : '',
    page: integer(params.get('page'), 1, 1, MAX_PAGE),
    size: integer(params.get('size'), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE),
    filters: Object.fromEntries(facets.map((id) => [id, (params.get(id) ?? '').split(',').filter((value) => /^[a-z0-9_-]{1,40}$/.test(value))])),
  }
}

/** Writes only what differs from the defaults, so a plain list keeps a clean URL. */
export function writeListState(state: ListState): URLSearchParams {
  const params = new URLSearchParams()
  if (state.q) params.set('q', state.q)
  if (state.sort) params.set('sort', state.sort)
  if (state.page > 1) params.set('page', String(state.page))
  if (state.size !== DEFAULT_PAGE_SIZE) params.set('size', String(state.size))
  for (const [id, values] of Object.entries(state.filters)) if (values.length) params.set(id, values.join(','))
  return params
}
