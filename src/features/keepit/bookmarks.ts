// Bookmarks (docs/keepit/SPEC.md, "Procedures"). Runs inside the Durable Object. Every query filters by owner, so a
// bookmark of someone else answers like a missing one. The exceptions are `getBookmark` and the bookmarks of one list,
// which may be shared: there `present` hides what is private to the owner.
import type { AttachedBy, Bookmark, BookmarkPage, BookmarkQuery, BookmarkSource, BookmarkUpdate, NewBookmark, Status } from './contract'
import { ownerError, seesBookmark } from './access'
import { notFound, type Failure } from './failure'
import { queueAi, textChanged } from './ai'
import { attachAsset, freeAsset } from './assets'
import { isWaiting, queueCrawl } from './crawl'
import { newId } from './ids'
import { FILTERED, smartSql } from './filters'
import { findList } from './lists'
import { indexBookmark } from './search-index'

type Row = {
  id: string; user_id: number; type: Bookmark['content']['type']; title: string | null; note: string | null; summary: string | null
  archived: number; favourited: number; source: BookmarkSource | null
  tagging_status: Status | null; summarization_status: Status | null; embedding_status: Status | null
  created_at: string; modified_at: string | null
  url: string | null; link_title: string | null; description: string | null; author: string | null; publisher: string | null
  date_published: string | null; date_modified: string | null; crawl_status: Status | null; crawled_at: string | null
  image_url: string | null; favicon: string | null
  text: string | null; source_url: string | null
}

const SELECT = `SELECT b.*, l.url, l.title AS link_title, l.description, l.author, l.publisher, l.date_published, l.date_modified,
    l.crawl_status, l.crawled_at, l.image_url, l.favicon, x.text, x.source_url`
const CONTENT = 'LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id'

const toDate = (value: string | null) => (value === null ? null : new Date(value))
/** A value as SQLite stores it. */
const stored = (value: string | boolean | Date | null) => (value instanceof Date ? value.toISOString() : typeof value === 'boolean' ? Number(value) : value)
/** What makes two URLs the same link. */
const urlKey = (url: string) => new URL(url).href

type AssetRow = { bookmark_id: string; id: string; type: string; content_type: string; size: number; file_name: string | null; source_url: string | null }

function contentOf(row: Row, assets: AssetRow[]): Bookmark['content'] {
  if (row.type === 'text') return { type: 'text', text: row.text ?? '', sourceUrl: row.source_url }
  if (row.type === 'asset') {
    const file = assets.find(asset => asset.type === 'bookmarkAsset')!
    return {
      type: 'asset', assetType: file.content_type === 'application/pdf' ? 'pdf' : 'image', assetId: file.id, fileName: file.file_name,
      sourceUrl: file.source_url, size: file.size, content: null,
    }
  }
  return {
    // A page not read yet has no title: its URL stands in.
    type: 'link', url: row.url!, title: row.link_title ?? row.url, description: row.description, imageUrl: row.image_url,
    imageAssetId: assets.find(asset => asset.type === 'bannerImage')?.id ?? null,
    screenshotAssetId: null, favicon: row.favicon, htmlContent: null, crawledAt: toDate(row.crawled_at), crawlStatus: row.crawl_status,
    author: row.author, publisher: row.publisher, datePublished: toDate(row.date_published), dateModified: toDate(row.date_modified),
  }
}

/** The rows as the app expects them, with their tags and files (one query each for all). The owner's note, archive, and favourites are nobody else's. */
function present(sql: SqlStorage, viewerId: number, rows: Row[]): Bookmark[] {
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
  const ids = JSON.stringify(rows.map(row => row.id))
  const assets = rows.length ? Map.groupBy(sql.exec<AssetRow>(`SELECT bookmark_id, id, type, content_type, size, file_name, source_url FROM kp_assets
    WHERE bookmark_id IN (SELECT value FROM json_each(?))`, ids), asset => asset.bookmark_id) : new Map<string, AssetRow[]>()
  return rows.map(row => ({
    id: row.id, createdAt: new Date(row.created_at), modifiedAt: toDate(row.modified_at), title: row.title,
    archived: row.archived === 1 && row.user_id === viewerId, favourited: row.favourited === 1 && row.user_id === viewerId,
    taggingStatus: row.tagging_status, summarizationStatus: row.summarization_status, embeddingStatus: row.embedding_status,
    note: row.user_id === viewerId ? row.note : null, summary: row.summary, source: row.source, userId: String(row.user_id), tags: tags.get(row.id) ?? [],
    assets: (assets.get(row.id) ?? []).map(asset => ({ id: asset.id, assetType: asset.type, fileName: asset.file_name, size: asset.size })),
    content: contentOf(row, assets.get(row.id) ?? []),
  }))
}

/** `includeContent`: with the article of a link, which can be long. */
export function getBookmark(sql: SqlStorage, userId: number, id: string, includeContent = false): Bookmark | Failure {
  if (!seesBookmark(sql, userId, id)) return notFound('Bookmark')
  const bookmark = present(sql, userId, sql.exec<Row>(`${SELECT} FROM kp_bookmarks b ${CONTENT} WHERE b.id = ?`, id).toArray())[0]
  if (!bookmark) return notFound('Bookmark')
  if (includeContent && bookmark.content.type === 'link') {
    bookmark.content.htmlContent = sql.exec<{ html: string }>('SELECT html FROM kp_articles WHERE bookmark_id = ?', id).toArray()[0]?.html ?? null
  }
  return bookmark
}

/** The user's bookmarks among `ids`, in no order. `+`: looked up by id; otherwise SQLite reads all of the user's. */
export const presentBookmarks = (sql: SqlStorage, userId: number, ids: string[]) =>
  present(sql, userId, sql.exec<Row>(`${SELECT} FROM kp_bookmarks b ${CONTENT} WHERE +b.user_id = ? AND b.id IN (SELECT value FROM json_each(?))`, userId, JSON.stringify(ids)).toArray())

export function getBookmarks(sql: SqlStorage, userId: number, query: BookmarkQuery): BookmarkPage | Failure {
  const list = query.listId === undefined ? undefined : findList(sql, userId, query.listId)
  if (list === null) return notFound('List')
  let from = 'kp_bookmarks b'
  let content = CONTENT
  let where = ['b.user_id = ?']
  let params: (string | number)[] = [userId]
  // Written out, not bound: SQLite then uses the partial indexes.
  let has = (column: 'archived' | 'favourited', value: boolean) => `b.${column} = ${Number(value)}`
  if (list?.query) {
    content = FILTERED
    where.push(smartSql(sql, userId, { id: list.id, query: list.query }, params))
  } else if (list) {
    from = 'kp_list_items i JOIN kp_bookmarks b ON b.id = i.bookmark_id'
    // Everybody's bookmarks in it. `userId` is a number of ours.
    where = ['i.list_id = ?']
    params = [list.id]
    has = (column, value) => (value ? `(b.user_id = ${userId} AND b.${column} = 1)` : `(b.user_id <> ${userId} OR b.${column} = 0)`)
  } else if (query.tagId !== undefined) {
    from = 'kp_bookmark_tags i JOIN kp_bookmarks b ON b.id = i.bookmark_id'
    where.push('i.tag_id = ?')
    params.push(query.tagId)
  }
  if (query.archived !== undefined) where.push(has('archived', query.archived))
  if (query.favourited !== undefined) where.push(has('favourited', query.favourited))
  const [after, order] = query.sortOrder === 'asc' ? ['>', 'ASC'] : ['<', 'DESC']
  if (query.cursor) {
    where.push(`(b.created_at, b.id) ${after} (?, ?)`)
    params.push(query.cursor.createdAt.toISOString(), query.cursor.id)
  }
  const rows = sql.exec<Row>(`${SELECT} FROM ${from} ${content} WHERE ${where.join(' AND ')}
    ORDER BY b.created_at ${order}, b.id ${order} LIMIT ?`, ...params, query.limit + 1).toArray()
  const more = rows.length > query.limit
  const bookmarks = present(sql, userId, rows.slice(0, query.limit))
  const last = bookmarks.at(-1)
  return { bookmarks, nextCursor: more && last ? { createdAt: last.createdAt, id: last.id } : null }
}

/** Sets columns by name (names from our own code, never from input). */
function setColumns(sql: SqlStorage, table: 'kp_bookmarks' | 'kp_links', key: 'id' | 'bookmark_id', id: string, columns: Record<string, string | boolean | Date | null | undefined>) {
  const entries = Object.entries(columns).filter((entry): entry is [string, string | boolean | Date | null] => entry[1] !== undefined)
  if (!entries.length) return
  sql.exec(`UPDATE ${table} SET ${entries.map(([name]) => `${name} = ?`).join(', ')} WHERE ${key} = ?`, ...entries.map(([, value]) => stored(value)), id)
}

/** Whether a change touches words the search index holds. */
const hasWords = (input: object) => ['title', 'note', 'summary'].some(name => name in input)

/** The user's bookmark of an address, if there is one. */
export const findLink = (sql: SqlStorage, userId: number, url: string) =>
  sql.exec<{ bookmark_id: string }>('SELECT bookmark_id FROM kp_links WHERE user_id = ? AND url_key = ? LIMIT 1', userId, urlKey(url)).toArray()[0]?.bookmark_id

/** Adds a bookmark's rows. The caller has it indexed and, for a link, read. */
export function insertBookmark(sql: SqlStorage, userId: number, input: NewBookmark, crawlStatus: Status = 'pending'): string {
  const id = newId()
  const now = new Date()
  sql.exec(`INSERT INTO kp_bookmarks (id, user_id, type, title, note, summary, archived, favourited, source, created_at, modified_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, userId, input.type, input.title ?? null, input.note ?? null, input.summary ?? null,
    Number(input.archived ?? false), Number(input.favourited ?? false), input.source ?? null, (input.createdAt ?? now).toISOString(), now.toISOString())
  if (input.type === 'link') sql.exec('INSERT INTO kp_links (bookmark_id, user_id, url, url_key, crawl_status) VALUES (?, ?, ?, ?, ?)', id, userId, input.url, urlKey(input.url), crawlStatus)
  else if (input.type === 'asset') attachAsset(sql, input.assetId, id, input)
  else sql.exec('INSERT INTO kp_texts (bookmark_id, text, source_url) VALUES (?, ?, ?)', id, input.text, input.sourceUrl)
  return id
}

/**
 * Saves a bookmark. A link the user already has is saved again, as the app expects: it goes back to the top and out of
 * the archive, and only what was sent replaces what it had. An import or a feed changes nothing on it.
 */
export function createBookmark(sql: SqlStorage, userId: number, input: NewBookmark): (Bookmark & { alreadyExists: boolean }) | Failure {
  if (input.type === 'asset') {
    const file = freeAsset(sql, userId, input.assetId)
    if (!file) return notFound('Asset')
    if ((file.content_type === 'application/pdf') !== (input.assetType === 'pdf')) return { error: 'BAD_REQUEST', message: 'The file is not of this assetType.' }
  }
  const now = new Date()
  let id = input.type === 'link' ? findLink(sql, userId, input.url) : undefined
  const alreadyExists = id !== undefined
  if (id !== undefined) {
    if (input.source !== 'import' && input.source !== 'rss') {
      setColumns(sql, 'kp_bookmarks', 'id', id, {
        created_at: input.createdAt ?? now, modified_at: now, archived: input.archived ?? false,
        title: input.title, favourited: input.favourited, note: input.note, summary: input.summary,
      })
      if (hasWords(input)) indexBookmark(sql, id)
      // From an import, and not read yet: it need not wait for its turn.
      if (isWaiting(sql, id)) queueCrawl(sql, id)
    }
  } else {
    id = insertBookmark(sql, userId, input)
    if (input.type === 'link') queueCrawl(sql, id)
    else queueAi(sql, id)
    indexBookmark(sql, id)
  }
  const bookmark = getBookmark(sql, userId, id)
  return 'error' in bookmark ? bookmark : { ...bookmark, alreadyExists }
}

export function updateBookmark(sql: SqlStorage, userId: number, { bookmarkId, common, link, text }: BookmarkUpdate): Bookmark | Failure {
  const error = ownerError(sql, userId, bookmarkId)
  if (error) return error
  const { type } = sql.exec<{ type: string }>('SELECT type FROM kp_bookmarks WHERE id = ?', bookmarkId).one()
  const linkChanged = Object.keys(link).length > 0
  if (linkChanged && type !== 'link') return { error: 'BAD_REQUEST', message: 'This bookmark is not a link.' }
  if (text !== undefined && type !== 'text') return { error: 'BAD_REQUEST', message: 'This bookmark is not a note.' }
  if (linkChanged || text !== undefined || Object.keys(common).length) {
    const previous = sql.exec<{ url_key: string }>('SELECT url_key FROM kp_links WHERE bookmark_id = ?', bookmarkId).toArray()[0]
    setColumns(sql, 'kp_links', 'bookmark_id', bookmarkId, {
      url: link.url, url_key: link.url === undefined ? undefined : urlKey(link.url), description: link.description, author: link.author,
      publisher: link.publisher, date_published: link.datePublished, date_modified: link.dateModified,
    })
    if (link.url !== undefined && urlKey(link.url) !== previous!.url_key) {
      // Another page: what was read from the old one goes, except what this change sets.
      setColumns(sql, 'kp_links', 'bookmark_id', bookmarkId, {
        title: null, image_url: null, favicon: null, crawled_at: null, description: link.description ?? null, author: link.author ?? null,
        publisher: link.publisher ?? null, date_published: link.datePublished ?? null, date_modified: link.dateModified ?? null,
      })
      sql.exec("DELETE FROM kp_assets WHERE bookmark_id = ? AND type = 'bannerImage'", bookmarkId)
      // Highlights stay: they are the user's words.
      sql.exec('DELETE FROM kp_articles WHERE bookmark_id = ?', bookmarkId)
      sql.exec('DELETE FROM kp_reading_progress WHERE bookmark_id = ?', bookmarkId)
      queueCrawl(sql, bookmarkId)
    }
    if (text !== undefined) {
      sql.exec('UPDATE kp_texts SET text = ? WHERE bookmark_id = ?', text, bookmarkId)
      textChanged(sql, bookmarkId)
    }
    const { createdAt, ...rest } = common
    setColumns(sql, 'kp_bookmarks', 'id', bookmarkId, { ...rest, created_at: createdAt, modified_at: new Date() })
    if (linkChanged || text !== undefined || hasWords(common)) indexBookmark(sql, bookmarkId)
  }
  return getBookmark(sql, userId, bookmarkId)
}

export function deleteBookmark(sql: SqlStorage, userId: number, id: string): null | Failure {
  const error = ownerError(sql, userId, id)
  if (!error) sql.exec('DELETE FROM kp_bookmarks WHERE id = ?', id)
  return error
}

/** "Refresh" in the app. The change of `modified_at` makes the app ask again until the page is read. */
export function recrawlBookmark(sql: SqlStorage, userId: number, id: string): null | Failure {
  const error = ownerError(sql, userId, id)
  if (error) return error
  const { type } = sql.exec<{ type: string }>('SELECT type FROM kp_bookmarks WHERE id = ?', id).one()
  if (type !== 'link') return { error: 'BAD_REQUEST', message: 'This bookmark is not a link.' }
  queueCrawl(sql, id)
  sql.exec('UPDATE kp_bookmarks SET modified_at = ? WHERE id = ?', new Date().toISOString(), id)
  return null
}
