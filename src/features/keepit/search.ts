// Finding bookmarks: words through the full-text index, filters as SQL. Runs inside the Durable Object.
import type { Bookmark, SearchPage, SearchQuery } from './contract'
import { presentBookmarks } from './bookmarks'
import type { Condition, Filter } from './query'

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

const containing = (value: string) => `%${value.replace(/[\\%_]/g, char => `\\${char}`)}%`

/** A filter as SQL on `b` (kp_bookmarks) and `l` (kp_links); its values go to `params`. */
function filterSql(filter: Filter, params: (string | number)[], userId: number): string {
  const { negated } = filter
  const not = (condition: string) => (negated ? `NOT ${condition}` : condition)
  switch (filter.type) {
    case 'favourited': return `b.favourited = ${Number(!negated)}`
    case 'archived': return `b.archived = ${Number(!negated)}`
    case 'tagged': return not('EXISTS (SELECT 1 FROM kp_bookmark_tags WHERE bookmark_id = b.id)')
    case 'inList': return not('EXISTS (SELECT 1 FROM kp_list_items WHERE bookmark_id = b.id)')
    case 'hasNotes': return not("(coalesce(b.note, '') <> '')")
    // Phase 2 and later: nobody has one yet.
    case 'hasHighlights': case 'feed': return negated ? '1' : '0'
    // About links only, negated too.
    case 'broken': return `coalesce(l.crawl_status, '') = '${negated ? 'success' : 'failure'}'`
    case 'kind': return not(`(b.type = '${filter.kind}')`)
    case 'source': params.push(filter.source); return not("(coalesce(b.source, '') = ?)")
    case 'since': params.push(filter.at.toISOString()); return not('(b.created_at >= ?)')
    case 'tag':
      params.push(userId, filter.value)
      return not('(b.id IN (SELECT bt.bookmark_id FROM kp_tags t JOIN kp_bookmark_tags bt ON bt.tag_id = t.id WHERE t.user_id = ? AND t.name = ? COLLATE NOCASE))')
    case 'list':
      params.push(userId, filter.value)
      return not('(b.id IN (SELECT i.bookmark_id FROM kp_lists k JOIN kp_list_items i ON i.list_id = k.id WHERE k.user_id = ? AND k.name = ?))')
    case 'title':
      params.push(containing(filter.value))
      return not("(concat_ws(char(10), b.title, l.title) LIKE ? ESCAPE '\\')")
    case 'url':
      params.push(containing(filter.value))
      // Negated, still only what has an address.
      return `coalesce(l.url, x.source_url, a.source_url) ${negated ? 'NOT ' : ''}LIKE ? ESCAPE '\\'`
  }
}

function conditionSql(condition: Condition, params: (string | number)[], userId: number): string {
  if (!('conditions' in condition)) return filterSql(condition, params, userId)
  return `(${condition.conditions.map(part => conditionSql(part, params, userId)).join(condition.type === 'and' ? ' AND ' : ' OR ')})`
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
  if (condition) where.push(conditionSql(condition, params, userId))
  // bm25 is lower for a better match. The title counts most, then tags, then the address and the rest.
  const relevance = words && sortOrder === 'relevance' ? 'bm25(kp_search, 10, 5, 2, 1), ' : ''
  const direction = sortOrder === 'asc' ? 'ASC' : 'DESC'
  const ids = sql.exec<{ id: string }>(`SELECT b.id FROM ${from} LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id
      LEFT JOIN kp_assets a ON a.bookmark_id = b.id AND a.type = 'bookmarkAsset'
    WHERE ${where.join(' AND ')} ORDER BY ${relevance}b.created_at ${direction}, b.id ${direction} LIMIT ? OFFSET ?`, ...params, limit + 1, offset).toArray().map(row => row.id)
  const page = ids.slice(0, limit)
  const found = new Map(presentBookmarks(sql, userId, page).map(bookmark => [bookmark.id, bookmark]))
  return {
    bookmarks: page.map(id => found.get(id)).filter((bookmark): bookmark is Bookmark => bookmark !== undefined),
    nextCursor: ids.length > limit ? { ver: 1, offset: offset + limit } : null,
  }
}
