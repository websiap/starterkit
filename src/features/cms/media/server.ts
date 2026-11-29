// Media metadata and references. R2 bytes are written and deleted by the Worker routes around these calls: upload puts
// the object first and then records it here; delete removes the record here first and then the object.
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { activeDefinition } from '@/features/cms/content-types/server'
import type { MediaItem, MediaType, MediaUse } from './contract'

type MediaRow = { id: number; object_key: string; file_name: string; content_type: MediaType; size: number; created_at: string }
export type MediaObject = { key: string; contentType: MediaType; fileName: string; size: number }

const toObject = (row: MediaRow): MediaObject => ({ key: row.object_key, contentType: row.content_type, fileName: row.file_name, size: row.size })

/** Every image field of every type, with whether it is public. Field names match ^[a-z][a-z0-9_]*$, safe in JSON paths. */
function imageFields(sql: SqlStorage): { type: string; field: string; public: boolean }[] {
  return sql.exec<{ id: string }>('SELECT id FROM cms_types').toArray().flatMap(({ id }) =>
    activeDefinition(sql, id)!.definition.fields.filter(field => field.type === 'image').map(field => ({ type: id, field: field.name, public: field.public === true })))
}

export function mediaUses(sql: SqlStorage, id: number): MediaUse[] {
  const uses: MediaUse[] = []
  for (const { type, field } of imageFields(sql)) {
    const rows = sql.exec<{ id: number; draft: number; published: number }>(
      `SELECT e.id, coalesce(json_extract(d.data, '$.${field}') = ?, 0) AS draft, coalesce(json_extract(p.data, '$.${field}') = ?, 0) AS published
       FROM cms_entries e
       JOIN cms_entry_revisions d ON d.entry_id = e.id AND d.revision = e.revision
       LEFT JOIN cms_entry_revisions p ON p.entry_id = e.id AND p.revision = e.published_revision
       WHERE e.type_id = ? AND (json_extract(d.data, '$.${field}') = ? OR json_extract(p.data, '$.${field}') = ?)`, id, id, type, id, id,
    ).toArray()
    for (const row of rows) uses.push({ entry: row.id, type, field, draft: row.draft === 1, published: row.published === 1 })
  }
  return uses
}

export function listMedia(sql: SqlStorage, search: string): ListPage<MediaItem> {
  const spec: ListSpec = {
    search: 'file_name',
    sort: { file_name: 'file_name COLLATE NOCASE', size: 'size', created_at: 'created_at' },
    defaultSort: '-created_at',
    facets: {},
  }
  const table = '(SELECT m.*, u.username FROM cms_media m LEFT JOIN users u ON u.id = m.created_by)'
  const page = listPage<MediaRow & { username: string | null }>(sql, table, '*', spec, parseListQuery(new URLSearchParams(search), spec))
  return {
    total: page.total,
    items: page.items.map(row => ({
      id: row.id, fileName: row.file_name, contentType: row.content_type, size: row.size, createdAt: row.created_at,
      createdBy: row.username, uses: new Set(mediaUses(sql, row.id).map(use => use.entry)).size,
    })),
  }
}

export function getMedia(sql: SqlStorage, id: number): (MediaItem & { usedBy: MediaUse[] }) | null {
  const row = sql.exec<MediaRow & { username: string | null }>(
    'SELECT m.*, u.username FROM cms_media m LEFT JOIN users u ON u.id = m.created_by WHERE m.id = ?', id,
  ).toArray()[0]
  if (!row) return null
  const usedBy = mediaUses(sql, id)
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
export function deleteMedia(sql: SqlStorage, id: number): { key: string } | { inUse: MediaUse[] } | null {
  const row = sql.exec<MediaRow>('SELECT * FROM cms_media WHERE id = ?', id).toArray()[0]
  if (!row) return null
  const uses = mediaUses(sql, id)
  if (uses.length) return { inUse: uses }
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
  const row = sql.exec<MediaRow>('SELECT * FROM cms_media WHERE id = ?', id).toArray()[0]
  if (!row) return null
  for (const { type, field, public: isPublic } of imageFields(sql)) {
    if (!isPublic) continue
    const used = sql.exec(
      `SELECT 1 FROM cms_entries e JOIN cms_entry_revisions p ON p.entry_id = e.id AND p.revision = e.published_revision
       WHERE e.type_id = ? AND json_extract(p.data, '$.${field}') = ? LIMIT 1`, type, id,
    ).toArray().length
    if (used) return toObject(row)
  }
  return null
}

export const mediaExists = (sql: SqlStorage, id: number) => sql.exec('SELECT 1 FROM cms_media WHERE id = ?', id).toArray().length !== 0

/** Every record's R2 key, for the consistency check after a restore. */
export function mediaKeys(sql: SqlStorage): { id: number; key: string; fileName: string }[] {
  return sql.exec<{ id: number; key: string; fileName: string }>('SELECT id, object_key AS key, file_name AS fileName FROM cms_media ORDER BY id').toArray()
}
