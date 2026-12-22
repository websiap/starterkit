// The filters of the search language (query.ts) as SQL: what a search and a smart list have in common. Runs inside the
// Durable Object.
import { parseQuery, type Condition, type Filter } from './query'

/** The tables the conditions read, joined to `kp_bookmarks b`. At most one row of each per bookmark. */
export const FILTERED = `LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id
  LEFT JOIN kp_assets a ON a.bookmark_id = b.id AND a.type = 'bookmarkAsset'`

type Params = (string | number)[]
/** What the smart lists met so far hold. One that is still being worked out is in here empty: lists may name each other. */
type Members = Map<string, string[]>

/** Not LIKE: a Durable Object refuses patterns over 50 bytes. */
const contains = (column: string) => `instr(lower(${column}), lower(?)) > 0`

function filterSql(sql: SqlStorage, userId: number, filter: Filter, params: Params, members: Members): string {
  const { negated } = filter
  const not = (condition: string) => (negated ? `NOT ${condition}` : condition)
  switch (filter.type) {
    case 'favourited': return `b.favourited = ${Number(!negated)}`
    case 'archived': return `b.archived = ${Number(!negated)}`
    case 'tagged': return not('EXISTS (SELECT 1 FROM kp_bookmark_tags WHERE bookmark_id = b.id)')
    case 'inList': return not('EXISTS (SELECT 1 FROM kp_list_items WHERE bookmark_id = b.id)')
    case 'hasNotes': return not("(coalesce(b.note, '') <> '')")
    case 'hasHighlights': return not('EXISTS (SELECT 1 FROM kp_highlights WHERE bookmark_id = b.id)')
    // There are no feeds.
    case 'feed': return negated ? '1' : '0'
    // About links only, negated too.
    case 'broken': return `coalesce(l.crawl_status, '') = '${negated ? 'success' : 'failure'}'`
    case 'kind': return not(`(b.type = '${filter.kind}')`)
    case 'source': params.push(filter.source); return not("(coalesce(b.source, '') = ?)")
    case 'since': params.push(filter.at.toISOString()); return not('(b.created_at >= ?)')
    case 'tag':
      params.push(userId, filter.value)
      return not('(b.id IN (SELECT bt.bookmark_id FROM kp_tags t JOIN kp_bookmark_tags bt ON bt.tag_id = t.id WHERE t.user_id = ? AND t.name = ? COLLATE NOCASE))')
    case 'list': {
      const smart = sql.exec<{ id: string; query: string }>('SELECT id, query FROM kp_lists WHERE user_id = ? AND name = ? AND query IS NOT NULL', userId, filter.value).toArray()
        .flatMap(list => membersOf(sql, userId, list, members))
      params.push(userId, filter.value)
      const inSmart = smart.length ? ' OR b.id IN (SELECT value FROM json_each(?))' : ''
      if (inSmart) params.push(JSON.stringify(smart))
      return not(`(b.id IN (SELECT i.bookmark_id FROM kp_lists k JOIN kp_list_items i ON i.list_id = k.id WHERE k.user_id = ? AND k.name = ?)${inSmart})`)
    }
    case 'title':
      params.push(filter.value)
      return not(`(${contains('concat_ws(char(10), b.title, l.title)')})`)
    case 'url':
      params.push(filter.value)
      // Negated, still only what has an address.
      return `coalesce(${not(`(${contains('coalesce(l.url, x.source_url, a.source_url)')})`)}, 0)`
  }
}

/** A condition as SQL on `kp_bookmarks b` with FILTERED; its values go to `params`. */
export function conditionSql(sql: SqlStorage, userId: number, condition: Condition, params: Params, members: Members = new Map()): string {
  if (!('conditions' in condition)) return filterSql(sql, userId, condition, params, members)
  return `(${condition.conditions.map(part => conditionSql(sql, userId, part, params, members)).join(condition.type === 'and' ? ' AND ' : ' OR ')})`
}

/** What a smart list holds, as SQL. Its query is read now, so `age:<7d` means today's week. */
export function smartSql(sql: SqlStorage, userId: number, list: { id: string; query: string }, params: Params, members: Members = new Map()): string {
  members.set(list.id, [])
  const { condition } = parseQuery(list.query)
  return condition ? conditionSql(sql, userId, condition, params, members) : '0'
}

function membersOf(sql: SqlStorage, userId: number, list: { id: string; query: string }, members: Members): string[] {
  const known = members.get(list.id)
  if (known) return known
  const params: Params = [userId]
  const where = smartSql(sql, userId, list, params, members)
  const ids = sql.exec<{ id: string }>(`SELECT b.id FROM kp_bookmarks b ${FILTERED} WHERE b.user_id = ? AND ${where}`, ...params).toArray().map(row => row.id)
  members.set(list.id, ids)
  return ids
}
