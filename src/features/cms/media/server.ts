// Media metadata and references. R2 bytes are written and deleted by the Worker routes around these calls: upload puts
// the object first and then records it here; delete removes the record here first and then the object.
import type { ListPage, ListState } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { isPublicMedia, mediaReferences, mediaUseCount } from '@/features/cms/entries/references'
import { listUses } from '@/features/cms/entries/names'
import type { MediaItem, MediaType, MediaUse } from './contract'

type MediaRow = { id: number; object_key: string; file_name: string; content_type: MediaType; size: number; created_at: string }
export type MediaObject = { key: string; contentType: MediaType; fileName: string; size: number }

const toObject = (row: MediaRow): MediaObject => ({ key: row.object_key, contentType: row.content_type, fileName: row.file_name, size: row.size })

const LIST: ListSpec = {
  search: 'file_name',
  sort: { file_name: 'file_name COLLATE NOCASE', size: 'size', created_at: 'created_at' },
  defaultSort: '-created_at',
  facets: {},
}
type ListedRow = MediaRow & { username: string | null }

/**
 * A page without a search. `listPage` counts every row on each call; here the total is the one triggers keep
 * (`cms_0014_media_library`), and the default order reads only the page's own rows through its index.
 */
function wholeLibrary(sql: SqlStorage, state: ListState): ListPage<ListedRow> {
  const key = state.sort.replace(/^-/, '')
  const [column, descending] = Object.hasOwn(LIST.sort, key) ? [LIST.sort[key]!, state.sort.startsWith('-')] : [LIST.sort.created_at!, true]
  const direction = descending ? 'DESC' : 'ASC'
  const items = sql.exec<ListedRow>(
    `SELECT m.*, (SELECT u.username FROM users u WHERE u.id = m.created_by) AS username FROM cms_media m
     ORDER BY ${column} ${direction}, m.id ${direction} LIMIT ? OFFSET ?`, state.size, (state.page - 1) * state.size,
  ).toArray()
  return { items, total: sql.exec<{ total: number }>('SELECT total FROM cms_media_total').one().total }
}

export function listMedia(sql: SqlStorage, search: string): ListPage<MediaItem> {
  const state = parseListQuery(new URLSearchParams(search), LIST)
  const table = '(SELECT m.*, u.username FROM cms_media m LEFT JOIN users u ON u.id = m.created_by)'
  const page = state.q ? listPage<ListedRow>(sql, table, '*', LIST, state) : wholeLibrary(sql, state)
  return {
    total: page.total,
    items: page.items.map(row => ({
      id: row.id, fileName: row.file_name, contentType: row.content_type, size: row.size, createdAt: row.created_at,
      createdBy: row.username, uses: mediaUseCount(sql, row.id),
    })),
  }
}

export function getMedia(sql: SqlStorage, id: number): (MediaItem & { usedBy: MediaUse[] }) | null {
  const row = sql.exec<MediaRow & { username: string | null }>(
    'SELECT m.*, u.username FROM cms_media m LEFT JOIN users u ON u.id = m.created_by WHERE m.id = ?', id,
  ).toArray()[0]
  if (!row) return null
  const usedBy = mediaReferences(sql, id)
  return {
    id: row.id, fileName: row.file_name, contentType: row.content_type, size: row.size, createdAt: row.created_at,
    createdBy: row.username, uses: new Set(usedBy.map(use => use.entry)).size, usedBy,
  }
}

export function createMedia(sql: SqlStorage, object: MediaObject, userId: number): { id: number } {
  return sql.exec<{ id: number }>(
    'INSERT INTO cms_media (object_key, file_name, content_type, size, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    object.key, object.fileName, object.contentType, object.size, userId, new Date().toISOString(),
  ).one()
}

/** Removes the record when no draft or published revision uses it, and returns the R2 key to delete. */
export function deleteMedia(sql: SqlStorage, id: number): { key: string } | { inUse: MediaUse[]; named: string } | null {
  const row = sql.exec<MediaRow>('SELECT * FROM cms_media WHERE id = ?', id).toArray()[0]
  if (!row) return null
  const uses = mediaReferences(sql, id)
  if (uses.length) return { inUse: uses, named: listUses(sql, uses) }
  sql.exec('DELETE FROM cms_media WHERE id = ?', id)
  return { key: row.object_key }
}

/** The object for an administrator, whatever uses it. */
export function adminMediaObject(sql: SqlStorage, id: number): MediaObject | null {
  const row = sql.exec<MediaRow>('SELECT * FROM cms_media WHERE id = ?', id).toArray()[0]
  return row ? toObject(row) : null
}

/** The object only when a published revision references it through a public image field. */
export function publicMediaObject(sql: SqlStorage, id: number): MediaObject | null {
  return isPublicMedia(sql, id) ? adminMediaObject(sql, id) : null
}

export const mediaExists = (sql: SqlStorage, id: number) => sql.exec('SELECT 1 FROM cms_media WHERE id = ?', id).toArray().length !== 0

/** Every record's R2 key, for the consistency check after a restore. */
export function mediaKeys(sql: SqlStorage): { id: number; key: string; fileName: string }[] {
  return sql.exec<{ id: number; key: string; fileName: string }>('SELECT id, object_key AS key, file_name AS fileName FROM cms_media ORDER BY id').toArray()
}
