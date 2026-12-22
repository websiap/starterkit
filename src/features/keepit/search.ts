// Finding bookmarks: words through the full-text index, meaning through vectors (vectors.ts), filters as SQL (filters.ts).
// Runs inside the Durable Object.
import type { Bookmark, SearchPage, SearchQuery } from './contract'
import { presentBookmarks } from './bookmarks'
import { conditionSql, FILTERED } from './filters'

/**
 * The FTS5 query for what someone typed: every word must be there, each may be the start of a longer one, a quoted
 * phrase as it stands. Quoting makes FTS5's own operators mean nothing. Null without any word.
 */
export function ftsQuery(text: string): string | null {
  const terms: string[] = []
  for (const [, phrase, plain] of text.matchAll(/"([^"]*)"|([^\s"]+)/g)) {
    const words = (phrase ?? plain!).match(/[\p{L}\p{N}\p{M}]+/gu)
    if (!words) continue
    if (phrase !== undefined) terms.push(`"${words.join(' ')}"`)
    else terms.push(...words.map(word => `"${word}"*`))
  }
  return terms.length ? terms.slice(0, 20).join(' ') : null
}

type Search = Pick<SearchQuery, 'text' | 'condition' | 'sortOrder'>

function byWords(sql: SqlStorage, userId: number, { text, condition, sortOrder }: Search, limit: number, offset = 0): string[] {
  const words = ftsQuery(text)
  const params: (string | number)[] = []
  const where = ['b.user_id = ?']
  let from = 'kp_bookmarks b'
  if (words) {
    from = 'kp_search JOIN kp_search_docs d ON d.id = kp_search.rowid JOIN kp_bookmarks b ON b.id = d.bookmark_id'
    where.unshift('kp_search MATCH ?')
    params.push(words)
  }
  params.push(userId)
  if (condition) where.push(conditionSql(sql, userId, condition, params))
  // bm25 is lower for a better match. The title counts most, then tags, then the address and the rest.
  const relevance = words && sortOrder === 'relevance' ? 'bm25(kp_search, 10, 5, 2, 1), ' : ''
  const direction = sortOrder === 'asc' ? 'ASC' : 'DESC'
  return sql.exec<{ id: string }>(`SELECT b.id FROM ${from} ${FILTERED}
    WHERE ${where.join(' AND ')} ORDER BY ${relevance}b.created_at ${direction}, b.id ${direction} LIMIT ? OFFSET ?`, ...params, limit, offset).toArray().map(row => row.id)
}

/** Those of `ids` that are the user's and pass the filters, in the order given. `+`: looked up by id, not by user. */
function kept(sql: SqlStorage, userId: number, { condition }: Search, ids: string[]): string[] {
  const params: (string | number)[] = [userId, JSON.stringify(ids)]
  const filter = condition ? `AND ${conditionSql(sql, userId, condition, params)}` : ''
  const found = new Set(sql.exec<{ id: string }>(`SELECT b.id FROM kp_bookmarks b ${FILTERED} WHERE +b.user_id = ? AND b.id IN (SELECT value FROM json_each(?)) ${filter}`, ...params).toArray().map(row => row.id))
  return ids.filter(id => found.has(id))
}

/** One order from two: what stands high in either comes first, more so in both (reciprocal rank fusion). */
function fuse(...lists: string[][]): string[] {
  const scores = new Map<string, number>()
  for (const list of lists) list.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + rank)))
  return [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}
/** Of the words' side when fused. Fixed, so that every page is cut from the same order. */
const FUSED = 100

/** `similar`: ids by meaning, the closest first; alone, or fused with what the words find. */
export function searchBookmarks(sql: SqlStorage, userId: number, query: SearchQuery, similar?: string[]): SearchPage {
  const { limit, offset, mode } = query
  let ids: string[]
  if (similar) {
    const close = kept(sql, userId, query, similar)
    ids = (mode === 'hybrid' ? fuse(byWords(sql, userId, query, FUSED), close) : close).slice(offset, offset + limit + 1)
  } else ids = byWords(sql, userId, query, limit + 1, offset)
  const page = ids.slice(0, limit)
  const found = new Map(presentBookmarks(sql, userId, page).map(bookmark => [bookmark.id, bookmark]))
  return {
    bookmarks: page.map(id => found.get(id)).filter((bookmark): bookmark is Bookmark => bookmark !== undefined),
    nextCursor: ids.length > limit ? { ver: 1, offset: offset + limit } : null,
  }
}
