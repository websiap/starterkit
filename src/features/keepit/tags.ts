// Tags, unique by name per user. Runs inside the Durable Object.
import type { Tag, TagChanges, TagPage, TagQuery, TagRef, TagWithCounts } from './contract'
import { ownsBookmark } from './bookmarks'
import { notFound, type Failure } from './failure'
import { newId } from './ids'
import { indexBookmark } from './search-index'

const TAKEN: Failure = { error: 'BAD_REQUEST', message: 'A tag with this name already exists.' }

const COUNTS = `SELECT t.id, t.name, count(bt.tag_id) AS total, count(CASE WHEN bt.attached_by = 'ai' THEN 1 END) AS ai,
    count(CASE WHEN bt.attached_by = 'human' THEN 1 END) AS human
  FROM kp_tags t LEFT JOIN kp_bookmark_tags bt ON bt.tag_id = t.id`
type Counted = { id: string; name: string; total: number; ai: number; human: number }
const present = ({ id, name, total, ai, human }: Counted): TagWithCounts => ({ id, name, numBookmarks: total, numBookmarksByAttachedType: { ai, human } })

const byName = (sql: SqlStorage, userId: number, name: string) =>
  sql.exec<Tag>('SELECT id, name FROM kp_tags WHERE user_id = ? AND name = ?', userId, name).toArray()[0] ?? null

const ORDER = {
  name: 't.name COLLATE NOCASE, t.name',
  usage: 'total DESC, t.name COLLATE NOCASE, t.name',
  // The exact name, then names that start with the text, then the others; the shortest first.
  relevance: `CASE instr(lower(t.name), lower(?2)) WHEN 1 THEN length(t.name) > length(?2) ELSE 2 END, length(t.name), t.name`,
}
const ATTACHED = { ai: 'HAVING human = 0 AND ai > 0', human: 'HAVING human > 0', none: 'HAVING total = 0' }

export function listTags(sql: SqlStorage, userId: number, { nameContains = '', ids, attachedBy, sortBy, page, limit }: TagQuery): TagPage {
  const rows = sql.exec<Counted>(`${COUNTS}
    WHERE t.user_id = ?1 AND instr(lower(t.name), lower(?2)) > 0 AND (?3 IS NULL OR t.id IN (SELECT value FROM json_each(?3)))
    GROUP BY t.id ${attachedBy ? ATTACHED[attachedBy] : ''} ORDER BY ${ORDER[sortBy]} LIMIT ?4 OFFSET ?5`,
    userId, nameContains, ids?.length ? JSON.stringify(ids) : null, limit === undefined ? -1 : limit + 1, limit === undefined ? 0 : page * limit).toArray()
  const more = limit !== undefined && rows.length > limit
  return { tags: rows.slice(0, limit).map(present), nextCursor: more ? { page: page + 1 } : null }
}

const taggedWith = (sql: SqlStorage, id: string) => sql.exec<{ id: string }>('SELECT bookmark_id AS id FROM kp_bookmark_tags WHERE tag_id = ?', id).toArray().map(row => row.id)

export function getTag(sql: SqlStorage, userId: number, id: string): TagWithCounts | Failure {
  const row = sql.exec<Counted>(`${COUNTS} WHERE t.id = ? AND t.user_id = ? GROUP BY t.id`, id, userId).toArray()[0]
  return row ? present(row) : notFound('Tag')
}

export function createTag(sql: SqlStorage, userId: number, name: string): Tag | Failure {
  if (byName(sql, userId, name)) return TAKEN
  return sql.exec<Tag>('INSERT INTO kp_tags (id, user_id, name) VALUES (?, ?, ?) RETURNING id, name', newId(), userId, name).one()
}

export function updateTag(sql: SqlStorage, userId: number, id: string, name?: string): Tag | Failure {
  const tag = sql.exec<Tag>('SELECT id, name FROM kp_tags WHERE id = ? AND user_id = ?', id, userId).toArray()[0]
  if (!tag) return notFound('Tag')
  if (name === undefined || name === tag.name) return tag
  if (byName(sql, userId, name)) return TAKEN
  sql.exec('UPDATE kp_tags SET name = ? WHERE id = ?', name, id)
  for (const bookmarkId of taggedWith(sql, id)) indexBookmark(sql, bookmarkId)
  return { id, name }
}

export function deleteTag(sql: SqlStorage, userId: number, id: string): null | Failure {
  const bookmarkIds = taggedWith(sql, id)
  if (!sql.exec('DELETE FROM kp_tags WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length) return notFound('Tag')
  for (const bookmarkId of bookmarkIds) indexBookmark(sql, bookmarkId)
  return null
}

/**
 * Detaches, then attaches. A name that has no tag yet makes one. A tag id that is not the user's is skipped: the app may
 * hold one that was deleted meanwhile.
 */
export function updateBookmarkTags(sql: SqlStorage, userId: number, { bookmarkId, attach, detach }: TagChanges): { attached: string[]; detached: string[] } | Failure {
  if (!ownsBookmark(sql, userId, bookmarkId)) return notFound('Bookmark')
  const find = ({ tagId, tagName }: TagRef) => tagId === undefined
    ? byName(sql, userId, tagName!)?.id
    : sql.exec<Tag>('SELECT id, name FROM kp_tags WHERE id = ? AND user_id = ?', tagId, userId).toArray()[0]?.id
  const detached = new Set<string>()
  const attached = new Set<string>()
  let changes = 0
  for (const ref of detach) {
    const id = find(ref)
    if (!id) continue
    detached.add(id)
    changes += sql.exec('DELETE FROM kp_bookmark_tags WHERE bookmark_id = ? AND tag_id = ? RETURNING tag_id', bookmarkId, id).toArray().length
  }
  for (const ref of attach) {
    let id = find(ref)
    if (!id && ref.tagName !== undefined) {
      id = newId()
      sql.exec('INSERT INTO kp_tags (id, user_id, name) VALUES (?, ?, ?)', id, userId, ref.tagName)
    }
    if (!id) continue
    attached.add(id)
    changes += sql.exec('INSERT INTO kp_bookmark_tags (bookmark_id, tag_id, attached_by) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING tag_id', bookmarkId, id, ref.attachedBy).toArray().length
  }
  if (changes) {
    sql.exec('UPDATE kp_bookmarks SET modified_at = ? WHERE id = ?', new Date().toISOString(), bookmarkId)
    indexBookmark(sql, bookmarkId)
  }
  return { attached: [...attached], detached: [...detached] }
}
