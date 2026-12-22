// Bookmarks (docs/keepit/SPEC.md, "Procedures"). Runs inside the Durable Object. Every query filters by owner, so a
// bookmark of someone else answers like a missing one.
import type { AttachedBy, Bookmark, BookmarkPage, BookmarkQuery, BookmarkSource, BookmarkUpdate, NewBookmark, Status } from './contract'
import { notFound, type Failure } from './failure'
import { newId } from './ids'
import { ownsList } from './lists'

type Row = {
  id: string; user_id: number; type: 'link' | 'text'; title: string | null; note: string | null; summary: string | null
  archived: number; favourited: number; source: BookmarkSource | null
  tagging_status: Status | null; summarization_status: Status | null; embedding_status: Status | null
  created_at: string; modified_at: string | null
  url: string | null; link_title: string | null; description: string | null; author: string | null; publisher: string | null
  date_published: string | null; date_modified: string | null; crawl_status: Status | null; crawled_at: string | null
  text: string | null; source_url: string | null
}

const SELECT = `SELECT b.*, l.url, l.title AS link_title, l.description, l.author, l.publisher, l.date_published, l.date_modified,
    l.crawl_status, l.crawled_at, x.text, x.source_url`
const CONTENT = 'LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id'

const toDate = (value: string | null) => (value === null ? null : new Date(value))
/** A value as SQLite stores it. */
const stored = (value: string | boolean | Date | null) => (value instanceof Date ? value.toISOString() : typeof value === 'boolean' ? Number(value) : value)
/** What makes two URLs the same link. */
const urlKey = (url: string) => new URL(url).href

/** The rows as the app expects them, with their tags (one query for all). */
function present(sql: SqlStorage, rows: Row[]): Bookmark[] {
  const tags = new Map<string, Bookmark['tags']>()
  if (rows.length) {
    for (const tag of sql.exec<{ bookmark_id: string; id: string; name: string; attached_by: AttachedBy }>(
      `SELECT bt.bookmark_id, t.id, t.name, bt.attached_by FROM kp_bookmark_tags bt JOIN kp_tags t ON t.id = bt.tag_id
        WHERE bt.bookmark_id IN (SELECT value FROM json_each(?)) ORDER BY t.name`, JSON.stringify(rows.map(row => row.id)))) {
      const list = tags.get(tag.bookmark_id) ?? []
      list.push({ id: tag.id, name: tag.name, attachedBy: tag.attached_by })
      tags.set(tag.bookmark_id, list)
    }
  }
  return rows.map(row => ({
    id: row.id, createdAt: new Date(row.created_at), modifiedAt: toDate(row.modified_at), title: row.title,
    archived: row.archived === 1, favourited: row.favourited === 1,
    taggingStatus: row.tagging_status, summarizationStatus: row.summarization_status, embeddingStatus: row.embedding_status,
    note: row.note, summary: row.summary, source: row.source, userId: String(row.user_id), tags: tags.get(row.id) ?? [], assets: [],
    content: row.type === 'link'
      ? {
          // A page not read yet has no title: its URL stands in.
          type: 'link', url: row.url!, title: row.link_title ?? row.url, description: row.description, imageUrl: null, imageAssetId: null,
          screenshotAssetId: null, favicon: null, htmlContent: null, crawledAt: toDate(row.crawled_at), crawlStatus: row.crawl_status,
          author: row.author, publisher: row.publisher, datePublished: toDate(row.date_published), dateModified: toDate(row.date_modified),
        }
      : { type: 'text', text: row.text ?? '', sourceUrl: row.source_url },
  }))
}

export const ownsBookmark = (sql: SqlStorage, userId: number, id: string) =>
  sql.exec('SELECT 1 FROM kp_bookmarks WHERE id = ? AND user_id = ?', id, userId).toArray().length !== 0

export function getBookmark(sql: SqlStorage, userId: number, id: string): Bookmark | Failure {
  const rows = sql.exec<Row>(`${SELECT} FROM kp_bookmarks b ${CONTENT} WHERE b.id = ? AND b.user_id = ?`, id, userId).toArray()
  return present(sql, rows)[0] ?? notFound('Bookmark')
}

export function getBookmarks(sql: SqlStorage, userId: number, query: BookmarkQuery): BookmarkPage | Failure {
  if (query.listId !== undefined && !ownsList(sql, userId, query.listId)) return notFound('List')
  let from = 'kp_bookmarks b'
  const where = ['b.user_id = ?']
  const params: (string | number)[] = [userId]
  if (query.listId !== undefined) {
    from = 'kp_list_items i JOIN kp_bookmarks b ON b.id = i.bookmark_id'
    where.push('i.list_id = ?')
    params.push(query.listId)
  } else if (query.tagId !== undefined) {
    from = 'kp_bookmark_tags i JOIN kp_bookmarks b ON b.id = i.bookmark_id'
    where.push('i.tag_id = ?')
    params.push(query.tagId)
  }
  // Written out, not bound: SQLite then uses the partial indexes.
  if (query.archived !== undefined) where.push(`b.archived = ${Number(query.archived)}`)
  if (query.favourited !== undefined) where.push(`b.favourited = ${Number(query.favourited)}`)
  const [after, order] = query.sortOrder === 'asc' ? ['>', 'ASC'] : ['<', 'DESC']
  if (query.cursor) {
    where.push(`(b.created_at, b.id) ${after} (?, ?)`)
    params.push(query.cursor.createdAt.toISOString(), query.cursor.id)
  }
  const rows = sql.exec<Row>(`${SELECT} FROM ${from} ${CONTENT} WHERE ${where.join(' AND ')}
    ORDER BY b.created_at ${order}, b.id ${order} LIMIT ?`, ...params, query.limit + 1).toArray()
  const more = rows.length > query.limit
  const bookmarks = present(sql, rows.slice(0, query.limit))
  const last = bookmarks.at(-1)
  return { bookmarks, nextCursor: more && last ? { createdAt: last.createdAt, id: last.id } : null }
}

/** Sets columns by name (names from our own code, never from input). */
function setColumns(sql: SqlStorage, table: 'kp_bookmarks' | 'kp_links', key: 'id' | 'bookmark_id', id: string, columns: Record<string, string | boolean | Date | null | undefined>) {
  const entries = Object.entries(columns).filter((entry): entry is [string, string | boolean | Date | null] => entry[1] !== undefined)
  if (!entries.length) return
  sql.exec(`UPDATE ${table} SET ${entries.map(([name]) => `${name} = ?`).join(', ')} WHERE ${key} = ?`, ...entries.map(([, value]) => stored(value)), id)
}

/**
 * Saves a bookmark. A link the user already has is saved again, as the app expects: it goes back to the top and out of
 * the archive, and only what was sent replaces what it had. An import or a feed changes nothing on it.
 */
export function createBookmark(sql: SqlStorage, userId: number, input: NewBookmark): (Bookmark & { alreadyExists: boolean }) | Failure {
  const now = new Date()
  let id = input.type === 'link'
    ? sql.exec<{ bookmark_id: string }>('SELECT bookmark_id FROM kp_links WHERE user_id = ? AND url_key = ? LIMIT 1', userId, urlKey(input.url)).toArray()[0]?.bookmark_id
    : undefined
  const alreadyExists = id !== undefined
  if (id !== undefined) {
    if (input.source !== 'import' && input.source !== 'rss') {
      setColumns(sql, 'kp_bookmarks', 'id', id, {
        created_at: input.createdAt ?? now, modified_at: now, archived: input.archived ?? false,
        title: input.title, favourited: input.favourited, note: input.note, summary: input.summary,
      })
    }
  } else {
    id = newId()
    sql.exec(`INSERT INTO kp_bookmarks (id, user_id, type, title, note, summary, archived, favourited, source, created_at, modified_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, userId, input.type, input.title ?? null, input.note ?? null, input.summary ?? null,
      Number(input.archived ?? false), Number(input.favourited ?? false), input.source ?? null, (input.createdAt ?? now).toISOString(), now.toISOString())
    // No crawler yet (phase 1b): the status says finished, because the app keeps asking while it is pending.
    if (input.type === 'link') sql.exec(`INSERT INTO kp_links (bookmark_id, user_id, url, url_key, crawl_status) VALUES (?, ?, ?, ?, 'success')`, id, userId, input.url, urlKey(input.url))
    else sql.exec('INSERT INTO kp_texts (bookmark_id, text, source_url) VALUES (?, ?, ?)', id, input.text, input.sourceUrl)
  }
  const bookmark = getBookmark(sql, userId, id)
  return 'error' in bookmark ? bookmark : { ...bookmark, alreadyExists }
}

export function updateBookmark(sql: SqlStorage, userId: number, { bookmarkId, common, link, text }: BookmarkUpdate): Bookmark | Failure {
  const type = sql.exec<{ type: string }>('SELECT type FROM kp_bookmarks WHERE id = ? AND user_id = ?', bookmarkId, userId).toArray()[0]?.type
  if (!type) return notFound('Bookmark')
  const linkChanged = Object.keys(link).length > 0
  if (linkChanged && type !== 'link') return { error: 'BAD_REQUEST', message: 'This bookmark is not a link.' }
  if (text !== undefined && type !== 'text') return { error: 'BAD_REQUEST', message: 'This bookmark is not a note.' }
  if (linkChanged || text !== undefined || Object.keys(common).length) {
    setColumns(sql, 'kp_links', 'bookmark_id', bookmarkId, {
      url: link.url, url_key: link.url === undefined ? undefined : urlKey(link.url), description: link.description, author: link.author,
      publisher: link.publisher, date_published: link.datePublished, date_modified: link.dateModified,
    })
    if (text !== undefined) sql.exec('UPDATE kp_texts SET text = ? WHERE bookmark_id = ?', text, bookmarkId)
    const { createdAt, ...rest } = common
    setColumns(sql, 'kp_bookmarks', 'id', bookmarkId, { ...rest, created_at: createdAt, modified_at: new Date() })
  }
  return getBookmark(sql, userId, bookmarkId)
}

export function deleteBookmark(sql: SqlStorage, userId: number, id: string): null | Failure {
  return sql.exec('DELETE FROM kp_bookmarks WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length ? null : notFound('Bookmark')
}
