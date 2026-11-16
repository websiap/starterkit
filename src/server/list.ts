import { readListState, type ListPage, type ListState } from '@/features/list/contract'

/**
 * Describes one list endpoint. Everything that reaches SQL text comes from this object (written in
 * code); request parameters only choose among its keys, and values are always bound parameters.
 */
export type ListSpec = {
  /** Column matched by `q` with LIKE. */
  search: string
  /** URL sort key → SQL expression, e.g. `{ title: 'title COLLATE NOCASE' }`. */
  sort: Record<string, string>
  /** Sort applied when the URL has none, e.g. `-created_at`. Its key must exist in `sort`. */
  defaultSort: string
  /** URL facet id → column and the URL values it accepts (with the SQL value each stands for). */
  facets: Record<string, { column: string; values: Record<string, string | number> }>
  /** Unique column that breaks sort ties so pages never overlap. Default `id`. */
  tieBreaker?: string
}

export const parseListQuery = (params: URLSearchParams, spec: ListSpec): ListState => readListState(params, Object.keys(spec.facets))

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&')

/**
 * Runs the count and the page query for `table`. `columns` is the SELECT list; `base` is an extra
 * condition that always applies (for example the owner of the rows). Unknown sort keys and facet
 * values are ignored. Ties are broken by `spec.tieBreaker` (default `id`) so pages never overlap.
 */
export function listPage<T extends Record<string, SqlStorageValue>>(
  sql: SqlStorage, table: string, columns: string, spec: ListSpec, state: ListState, base?: { where: string; params: SqlStorageValue[] },
): ListPage<T> {
  const where: string[] = []
  const params: SqlStorageValue[] = []
  if (base) { where.push(base.where); params.push(...base.params) }
  if (state.q) { where.push(`${spec.search} LIKE ? ESCAPE '\\'`); params.push(`%${escapeLike(state.q)}%`) }
  for (const [id, facet] of Object.entries(spec.facets)) {
    const values = (state.filters[id] ?? []).filter((value) => Object.hasOwn(facet.values, value)).map((value) => facet.values[value]!)
    if (values.length) { where.push(`${facet.column} IN (${values.map(() => '?').join(', ')})`); params.push(...values) }
  }
  const key = state.sort.replace(/^-/, '')
  const [sortKey, descending] = Object.hasOwn(spec.sort, key) ? [key, state.sort.startsWith('-')] : [spec.defaultSort.replace(/^-/, ''), spec.defaultSort.startsWith('-')]
  const direction = descending ? 'DESC' : 'ASC'
  const filter = where.length ? ` WHERE ${where.join(' AND ')}` : ''
  const total = sql.exec<{ total: number }>(`SELECT count(*) AS total FROM ${table}${filter}`, ...params).one().total
  const items = sql.exec<T>(`SELECT ${columns} FROM ${table}${filter} ORDER BY ${spec.sort[sortKey]} ${direction}, ${spec.tieBreaker ?? 'id'} ${direction} LIMIT ? OFFSET ?`,
    ...params, state.size, (state.page - 1) * state.size).toArray()
  return { items, total }
}
