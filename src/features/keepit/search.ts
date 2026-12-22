// Finding bookmarks: words through the full-text index, filters as SQL (filters.ts). Runs inside the Durable Object.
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

export function searchBookmarks(sql: SqlStorage, userId: number, { text, condition, limit, offset, sortOrder }: SearchQuery): SearchPage {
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
  const ids = sql.exec<{ id: string }>(`SELECT b.id FROM ${from} ${FILTERED}
    WHERE ${where.join(' AND ')} ORDER BY ${relevance}b.created_at ${direction}, b.id ${direction} LIMIT ? OFFSET ?`, ...params, limit + 1, offset).toArray().map(row => row.id)
  const page = ids.slice(0, limit)
  const found = new Map(presentBookmarks(sql, userId, page).map(bookmark => [bookmark.id, bookmark]))
  return {
    bookmarks: page.map(id => found.get(id)).filter((bookmark): bookmark is Bookmark => bookmark !== undefined),
    nextCursor: ids.length > limit ? { ver: 1, offset: offset + limit } : null,
  }
}
