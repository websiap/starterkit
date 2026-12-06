// Media metadata and uses, inside the Durable Object. R2 bytes are written and deleted by the Worker around these
// calls: an upload puts the object first and records it here second; a delete removes the record here first and the
// object second. Pattern of usecase/cms `media/server.ts`, with uses kept in a table (rewritten on every save).
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { visibleSql } from '@/features/blog/contract'
import type { MediaItem, MediaType, MediaUse } from './contract'

type MediaRow = { id: number; object_key: string; file_name: string; content_type: MediaType; size: number; alt: string; created_at: string }
export type MediaObject = { key: string; contentType: MediaType; fileName: string; size: number }

const toObject = (row: MediaRow): MediaObject => ({ key: row.object_key, contentType: row.content_type, fileName: row.file_name, size: row.size })
const useCount = (sql: SqlStorage, id: number) =>
  sql.exec<{ n: number }>('SELECT count(*) AS n FROM (SELECT DISTINCT owner, owner_id FROM blog_media_uses WHERE media_id = ?)', id).one().n
const toItem = (sql: SqlStorage, row: MediaRow): MediaItem => ({
  id: row.id, fileName: row.file_name, contentType: row.content_type, size: row.size, alt: row.alt, url: `/media/${row.id}`,
  createdAt: row.created_at, uses: useCount(sql, row.id),
})

export const mediaExists = (sql: SqlStorage, id: number) => sql.exec('SELECT 1 FROM blog_media WHERE id = ?', id).toArray().length !== 0

/**
 * Rewrites the uses of a post or a page: its cover and every `/media/<id>` of its body that exists. Called inside the
 * write transaction of every save, so the uses never drift from the content.
 */
export function syncUses(sql: SqlStorage, owner: 'post' | 'page', ownerId: number, ids: (number | null)[]) {
  sql.exec('DELETE FROM blog_media_uses WHERE owner = ? AND owner_id = ?', owner, ownerId)
  for (const id of new Set(ids)) {
    if (id !== null) sql.exec('INSERT INTO blog_media_uses (media_id, owner, owner_id) SELECT id, ?, ? FROM blog_media WHERE id = ?', owner, ownerId, id)
  }
}

export const dropUses = (sql: SqlStorage, owner: 'post' | 'page', ownerId: number) =>
  sql.exec('DELETE FROM blog_media_uses WHERE owner = ? AND owner_id = ?', owner, ownerId)

const MEDIA_LIST: ListSpec = {
  search: "(file_name || ' ' || alt)",
  sort: { file_name: 'file_name COLLATE NOCASE', size: 'size', created_at: 'created_at' },
  defaultSort: '-created_at',
  facets: {},
}

export function listMedia(sql: SqlStorage, search: string): ListPage<MediaItem> {
  const page = listPage<MediaRow>(sql, 'blog_media', 'id, object_key, file_name, content_type, size, alt, created_at', MEDIA_LIST, parseListQuery(new URLSearchParams(search), MEDIA_LIST))
  return { total: page.total, items: page.items.map((row) => toItem(sql, row)) }
}

export function mediaUses(sql: SqlStorage, id: number): MediaUse[] {
  return sql.exec<MediaUse>(`SELECT DISTINCT u.owner, u.owner_id AS id, coalesce(p.title, g.title, '') AS title FROM blog_media_uses u
    LEFT JOIN blog_posts p ON u.owner = 'post' AND p.id = u.owner_id
    LEFT JOIN blog_pages g ON u.owner = 'page' AND g.id = u.owner_id
    WHERE u.media_id = ? ORDER BY u.owner, u.owner_id`, id).toArray()
}

export function getMedia(sql: SqlStorage, id: number): (MediaItem & { usedBy: MediaUse[] }) | null {
  const row = sql.exec<MediaRow>('SELECT * FROM blog_media WHERE id = ?', id).toArray()[0]
  return row ? { ...toItem(sql, row), usedBy: mediaUses(sql, id) } : null
}

export function createMedia(sql: SqlStorage, object: MediaObject, alt: string, userId: number | null): MediaItem {
  const row = sql.exec<MediaRow>(`INSERT INTO blog_media (object_key, file_name, content_type, size, alt, created_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
    object.key, object.fileName, object.contentType, object.size, alt, userId).one()
  return toItem(sql, row)
}

export function setMediaAlt(sql: SqlStorage, id: number, alt: string): MediaItem | null {
  const row = sql.exec<MediaRow>('UPDATE blog_media SET alt = ? WHERE id = ? RETURNING *', alt, id).toArray()[0]
  return row ? toItem(sql, row) : null
}

/** Removes the record when no post or page uses it (in any status), and returns the R2 key to delete. */
export function deleteMedia(sql: SqlStorage, id: number): { key: string } | { inUse: MediaUse[] } | null {
  const row = sql.exec<MediaRow>('SELECT * FROM blog_media WHERE id = ?', id).toArray()[0]
  if (!row) return null
  const uses = mediaUses(sql, id)
  if (uses.length) return { inUse: uses }
  sql.exec('DELETE FROM blog_media WHERE id = ?', id)
  return { key: row.object_key }
}

/** The object for an administrator, whatever uses it. */
export function adminMediaObject(sql: SqlStorage, id: number): MediaObject | null {
  const row = sql.exec<MediaRow>('SELECT * FROM blog_media WHERE id = ?', id).toArray()[0]
  return row ? toObject(row) : null
}

/** The object only when visible content uses it (SPEC §1: the one visibility rule). */
export function publicMediaObject(sql: SqlStorage, id: number): MediaObject | null {
  const row = sql.exec<MediaRow>(`SELECT m.* FROM blog_media m WHERE m.id = ? AND EXISTS (
      SELECT 1 FROM blog_media_uses u
      LEFT JOIN blog_posts p ON u.owner = 'post' AND p.id = u.owner_id
      LEFT JOIN blog_pages g ON u.owner = 'page' AND g.id = u.owner_id
      WHERE u.media_id = m.id AND ((p.id IS NOT NULL AND ${visibleSql('p')}) OR (g.id IS NOT NULL AND ${visibleSql('g')})))`, id).toArray()[0]
  return row ? toObject(row) : null
}

/** Every record's R2 key, for the consistency check after a restore (docs/blog/RECOVERY.md). */
export function mediaKeys(sql: SqlStorage): { id: number; key: string; fileName: string }[] {
  return sql.exec<{ id: number; key: string; fileName: string }>('SELECT id, object_key AS key, file_name AS fileName FROM blog_media ORDER BY id').toArray()
}
