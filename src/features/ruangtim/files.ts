// Attachments on cards and checklist items: rows in rt_files, objects in R2 (binding FILES, written by the routes).
// The key never changes; renaming changes `name`; deleting sets `deleted_at` (the scheduler removes the object
// later, phase 3). Runs inside the Durable Object.
import { can } from './access'
import { logActivity } from './activity'
import { cheersFor } from './cheers'
import type { Failure, Ok } from './contract'
import { fileKind, type FileInfo, type FileKind, type FileTarget } from './contract-tasks'
import { asPerson, cardScope, forbidden, isFailure, writableCard, type CardScope, type Storage } from './scope'
import type { Person } from './person'

const MB = 1024 * 1024
const fileNotFound: Failure = { error: 'Berkas tidak ditemukan.', status: 404 }

type FileRow = { id: number; room_id: number | null; key: string; name: string; kind: FileKind; mime_type: string; size: number; target_type: FileTarget; target_id: number; created_by: number | null; created_at: number; full_name: string | null }
const FILE_COLUMNS = 'f.id, f.room_id, f.key, f.name, f.kind, f.mime_type, f.size, f.target_type, f.target_id, f.created_by, f.created_at, m.full_name'

/** Attachments of targets, oldest first, with their cheers. */
export function filesFor(sql: SqlStorage, type: FileTarget, ids: number[], viewerId: number): Map<number, FileInfo[]> {
  const result = new Map<number, FileInfo[]>()
  if (!ids.length) return result
  const rows = sql.exec<FileRow>(`SELECT ${FILE_COLUMNS} FROM rt_files f LEFT JOIN rt_members m ON m.user_id = f.created_by
    WHERE f.target_type = ? AND f.target_id IN (${ids.map(() => '?').join(', ')}) AND f.deleted_at IS NULL ORDER BY f.id`, type, ...ids).toArray()
  const cheers = cheersFor(sql, 'file', rows.map(row => row.id), viewerId)
  for (const row of rows) {
    const list = result.get(row.target_id) ?? []
    list.push(fileInfoOf(row, cheers.get(row.id) ?? []))
    result.set(row.target_id, list)
  }
  return result
}

const fileInfoOf = (row: FileRow, cheers: FileInfo['cheers'] = []): FileInfo => ({
  id: row.id, name: row.name, kind: row.kind, mimeType: row.mime_type, size: row.size, createdAt: row.created_at, cheers,
  createdBy: row.created_by === null ? null : { id: row.created_by, fullName: row.full_name ?? 'Mantan anggota' },
})

/** The card a target belongs to (an item's card), or null. */
function cardOfTarget(sql: SqlStorage, target: { targetType: FileTarget; targetId: number }): number | null {
  if (target.targetType === 'card') return target.targetId
  return sql.exec<{ card_id: number }>('SELECT card_id FROM rt_checklist_items WHERE id = ?', target.targetId).toArray()[0]?.card_id ?? null
}

/** The card scope for attaching to `target` (edit rights on the card), or why not. */
function attachScope(sql: SqlStorage, person: Person, target: { targetType: FileTarget; targetId: number }): CardScope | Failure {
  const cardId = cardOfTarget(sql, target)
  if (cardId === null) return fileNotFound
  const scope = writableCard(sql, person, cardId)
  if (isFailure(scope)) return scope
  if (!scope.canEdit && !(target.targetType === 'checklist_item' && isItemMember(sql, target.targetId, person.id))) return forbidden
  return scope
}

const isItemMember = (sql: SqlStorage, itemId: number, userId: number) =>
  sql.exec('SELECT 1 FROM rt_checklist_item_members WHERE item_id = ? AND user_id = ?', itemId, userId).toArray().length > 0

const maxUploadBytes = (sql: SqlStorage) => {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'ruangtim.maxUploadMb'").toArray()[0]
  return (row ? Number(JSON.parse(row.value)) : 25) * MB
}

/** Before an upload: the room its key goes under and the size limit, when `userId` may attach to `target`. */
export function prepareUpload(storage: Storage, userId: number, target: { targetType: FileTarget; targetId: number }): { roomId: number; maxBytes: number } | Failure {
  return asPerson(storage, userId, person => {
    const scope = attachScope(storage.sql, person, target)
    if (isFailure(scope)) return scope
    return { roomId: scope.room.id, maxBytes: maxUploadBytes(storage.sql) }
  })
}

export type StoredObject = { key: string; name: string; mimeType: string; size: number }

/** After the object is in R2: its row (checked again, in the write). */
export function addFile(storage: Storage, userId: number, target: { targetType: FileTarget; targetId: number }, object: StoredObject): FileInfo | Failure {
  return asPerson(storage, userId, person => {
    const scope = attachScope(storage.sql, person, target)
    if (isFailure(scope)) return scope
    const at = Date.now()
    const row = storage.sql.exec<FileRow>(`INSERT INTO rt_files (room_id, key, name, kind, mime_type, size, target_type, target_id, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, room_id, key, name, kind, mime_type, size, target_type, target_id, created_by, created_at, NULL AS full_name`,
    scope.room.id, object.key, object.name, fileKind(object.mimeType, object.name), object.mimeType, object.size, target.targetType, target.targetId, person.id, at, at).one()
    storage.sql.exec('UPDATE rt_cards SET updated_at = ? WHERE id = ?', at, scope.card.id)
    logActivity(storage.sql, { roomId: scope.room.id, actorId: person.id, action: 'file.upload', targetType: 'file', targetId: row.id, summary: { name: object.name, card: scope.card.name } }, at)
    return fileInfoOf({ ...row, full_name: person.fullName })
  })
}

/** A file and the card scope that decides who sees it, or 404. */
export function fileScope(sql: SqlStorage, person: Person, fileId: number): { file: FileRow; scope: CardScope } | Failure {
  const file = sql.exec<FileRow>(`SELECT ${FILE_COLUMNS} FROM rt_files f LEFT JOIN rt_members m ON m.user_id = f.created_by
    WHERE f.id = ? AND f.deleted_at IS NULL`, fileId).toArray()[0]
  if (!file || (file.target_type !== 'card' && file.target_type !== 'checklist_item')) return fileNotFound
  const cardId = cardOfTarget(sql, { targetType: file.target_type, targetId: file.target_id })
  const scope = cardId === null ? fileNotFound : cardScope(sql, person, cardId)
  return isFailure(scope) ? fileNotFound : { file, scope }
}

/** What the download route needs, when `userId` may see the file. */
export function fileForDownload(storage: Storage, userId: number, fileId: number): { key: string; name: string; mimeType: string; kind: FileKind } | Failure {
  return asPerson(storage, userId, person => {
    const found = fileScope(storage.sql, person, fileId)
    if (isFailure(found)) return found
    return { key: found.file.key, name: found.file.name, mimeType: found.file.mime_type, kind: found.file.kind }
  })
}

/** Renames (`name`) or deletes (`name` null) a file: its uploader, or whoever may edit any item in the room. */
export function changeFile(storage: Storage, userId: number, fileId: number, name: string | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const found = fileScope(storage.sql, person, fileId)
    if (isFailure(found)) return found
    const { file, scope } = found
    if (scope.room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!can(scope.room.role, 'item.edit', { own: file.created_by === person.id })) return forbidden
    const at = Date.now()
    if (name === null) {
      storage.sql.exec('UPDATE rt_files SET deleted_at = ?, updated_at = ? WHERE id = ?', at, at, fileId)
      storage.sql.exec('UPDATE rt_cards SET cover_file_id = NULL WHERE cover_file_id = ?', fileId)
      logActivity(storage.sql, { roomId: scope.room.id, actorId: person.id, action: 'file.delete', targetType: 'file', targetId: fileId, summary: { name: file.name, card: scope.card.name } }, at)
    } else {
      storage.sql.exec('UPDATE rt_files SET name = ?, updated_at = ? WHERE id = ?', name, at, fileId)
    }
    return { success: true }
  })
}
