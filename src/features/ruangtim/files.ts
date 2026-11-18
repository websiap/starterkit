// Files: rows in rt_files, objects in R2 (binding FILES, written by the routes). Attached to a card, a checklist item,
// an announcement, a document, or a chat message, or standing in a folder of Dokumen & File (no target). The key never
// changes; renaming changes `name`; deleting sets `deleted_at` (the scheduler removes the object later, phase 3). Who
// sees a file follows what it belongs to (targets.ts). Runs inside the Durable Object.
import { can } from './access'
import { logActivity } from './activity'
import { cheersFor } from './cheers'
import type { Failure, Ok } from './contract'
import { fileKind, type FileInfo, type FileKind, type FileTarget } from './contract-tasks'
import type { Person } from './person'
import { changed, type ItemRef } from './realtime'
import { asPerson, forbidden, isFailure, writableRoom, type Storage } from './scope'
import { fileNotFound, folderScope, targetScope } from './targets'

const MB = 1024 * 1024

type FileRow = { id: number; room_id: number | null; key: string; name: string; kind: FileKind; mime_type: string; size: number; target_type: string | null; target_id: number | null; created_by: number | null; created_at: number; full_name: string | null }
const FILE_COLUMNS = 'f.id, f.room_id, f.key, f.name, f.kind, f.mime_type, f.size, f.target_type, f.target_id, f.created_by, f.created_at, m.full_name'

/** Attachments of targets, oldest first, with their cheers. */
export function filesFor(sql: SqlStorage, type: FileTarget | 'message', ids: number[], viewerId: number): Map<number, FileInfo[]> {
  const result = new Map<number, FileInfo[]>()
  if (!ids.length) return result
  const rows = sql.exec<FileRow>(`SELECT ${FILE_COLUMNS} FROM rt_files f LEFT JOIN rt_members m ON m.user_id = f.created_by
    WHERE f.target_type = ? AND f.target_id IN (${ids.map(() => '?').join(', ')}) AND f.deleted_at IS NULL ORDER BY f.id`, type, ...ids).toArray()
  const cheers = cheersFor(sql, 'file', rows.map(row => row.id), viewerId)
  for (const row of rows) {
    const list = result.get(row.target_id!) ?? []
    list.push(fileInfoOf(row, cheers.get(row.id) ?? []))
    result.set(row.target_id!, list)
  }
  return result
}

/** Files by id (not deleted), with their cheers. */
export function filesById(sql: SqlStorage, ids: number[], viewerId: number): Map<number, FileInfo> {
  const result = new Map<number, FileInfo>()
  if (!ids.length) return result
  const rows = sql.exec<FileRow>(`SELECT ${FILE_COLUMNS} FROM rt_files f LEFT JOIN rt_members m ON m.user_id = f.created_by
    WHERE f.id IN (${ids.map(() => '?').join(', ')}) AND f.deleted_at IS NULL`, ...ids).toArray()
  const cheers = cheersFor(sql, 'file', rows.map(row => row.id), viewerId)
  for (const row of rows) result.set(row.id, fileInfoOf(row, cheers.get(row.id) ?? []))
  return result
}

export const fileInfoOf = (row: FileRow, cheers: FileInfo['cheers'] = []): FileInfo => ({
  id: row.id, name: row.name, kind: row.kind, mimeType: row.mime_type, size: row.size, createdAt: row.created_at, cheers,
  createdBy: row.created_by === null ? null : { id: row.created_by, fullName: row.full_name ?? 'Mantan anggota' },
})

/** Where an upload goes once it is allowed: the room of its key and its row's target or folder. */
type Placement = {
  roomId: number
  targetType: 'card' | 'checklist_item' | 'post' | 'doc' | 'event' | 'checkin_answer' | null
  targetId: number | null
  folderId: number | null
  /** The card, announcement, or document it belongs to (activity, live events, "touch"). */
  item: ItemRef | null
  name: string
}

/** Checks that `person` may add a file to `target`; answers where it goes. */
function placement(sql: SqlStorage, person: Person, target: { targetType: FileTarget; targetId: number }): Placement | Failure {
  const { targetType, targetId } = target
  if (targetType === 'folder' || targetType === 'room') {
    const found = targetType === 'folder' ? folderScope(sql, person, targetId) : null
    if (found && isFailure(found)) return found
    if (found && found.folder.archived_at !== null) return { error: 'Folder ini diarsipkan.', status: 409 }
    const room = writableRoom(sql, person, found ? found.folder.room_id : targetId)
    if (isFailure(room)) return room
    if (!can(room.role, 'item.create')) return forbidden
    return { roomId: room.id, targetType: null, targetId: null, folderId: found ? found.folder.id : null, item: null, name: found ? found.folder.name : 'Dokumen & File' }
  }
  const scope = targetScope(sql, person, targetType, targetId)
  if (isFailure(scope)) return scope
  if (!scope.room) return fileNotFound
  if (scope.room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
  if (!scope.canEdit) return forbidden
  const item = targetType === 'checklist_item' ? { type: 'card' as const, id: scope.parent!.id } : scope.item ?? null
  return { roomId: scope.room.id, targetType, targetId, folderId: null, item, name: scope.name }
}

const maxUploadBytes = (sql: SqlStorage) => {
  const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'ruangtim.maxUploadMb'").toArray()[0]
  return (row ? Number(JSON.parse(row.value)) : 25) * MB
}

/** Before an upload: the room its key goes under and the size limit, when `userId` may attach to `target`. */
export function prepareUpload(storage: Storage, userId: number, target: { targetType: FileTarget; targetId: number }): { roomId: number; maxBytes: number } | Failure {
  return asPerson(storage, userId, person => {
    const place = placement(storage.sql, person, target)
    if (isFailure(place)) return place
    return { roomId: place.roomId, maxBytes: maxUploadBytes(storage.sql) }
  })
}

export type StoredObject = { key: string; name: string; mimeType: string; size: number }

const TOUCH: Record<string, string> = { card: 'rt_cards', post: 'rt_posts', doc: 'rt_docs', event: 'rt_events', checkin: 'rt_checkins' }

/** After the object is in R2: its row (checked again, in the write). */
export function addFile(storage: Storage, userId: number, target: { targetType: FileTarget; targetId: number }, object: StoredObject): FileInfo | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const place = placement(sql, person, target)
    if (isFailure(place)) return place
    const at = Date.now()
    const row = sql.exec<FileRow>(`INSERT INTO rt_files (room_id, key, name, kind, mime_type, size, target_type, target_id, folder_id, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, room_id, key, name, kind, mime_type, size, target_type, target_id, created_by, created_at, NULL AS full_name`,
    place.roomId, object.key, object.name, fileKind(object.mimeType, object.name), object.mimeType, object.size, place.targetType, place.targetId, place.folderId, person.id, at, at).one()
    if (place.item) sql.exec(`UPDATE ${TOUCH[place.item.type]} SET updated_at = ? WHERE id = ?`, at, place.item.id)
    if (place.folderId) sql.exec('UPDATE rt_folders SET updated_at = ? WHERE id = ?', at, place.folderId)
    logActivity(sql, {
      roomId: place.roomId, actorId: person.id, action: 'file.upload', targetType: 'file', targetId: row.id, ...(place.item ? { item: place.item } : { what: 'docs' }),
      summary: { name: object.name, [place.item?.type ?? 'folder']: place.name },
    }, at)
    return fileInfoOf({ ...row, full_name: person.fullName })
  })
}

/** What the download route needs, when `userId` may see the file. */
export function fileForDownload(storage: Storage, userId: number, fileId: number): { key: string; name: string; mimeType: string; kind: FileKind } | Failure {
  return asPerson(storage, userId, person => {
    const scope = targetScope(storage.sql, person, 'file', fileId)
    if (isFailure(scope)) return scope
    const file = storage.sql.exec<{ key: string; name: string; mime_type: string; kind: FileKind }>('SELECT key, name, mime_type, kind FROM rt_files WHERE id = ?', fileId).one()
    return { key: file.key, name: file.name, mimeType: file.mime_type, kind: file.kind }
  })
}

/**
 * Renames (`name`) or deletes (`name` null) a file: its uploader, or whoever may edit any item in the room. A chat
 * file goes with its message, not here.
 */
export function changeFile(storage: Storage, userId: number, fileId: number, name: string | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = targetScope(sql, person, 'file', fileId)
    if (isFailure(scope)) return scope
    const file = sql.exec<{ name: string; target_type: string | null }>('SELECT name, target_type FROM rt_files WHERE id = ?', fileId).one()
    if (file.target_type === 'message') return { error: 'Hapus pesannya untuk menghapus berkas ini.', status: 409 }
    if (scope.room?.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!scope.canEdit) return forbidden
    const at = Date.now()
    const item = scope.parent ?? undefined
    if (name === null) {
      sql.exec('UPDATE rt_files SET deleted_at = ?, updated_at = ? WHERE id = ?', at, at, fileId)
      sql.exec('UPDATE rt_cards SET cover_file_id = NULL WHERE cover_file_id = ?', fileId)
      logActivity(sql, { roomId: scope.room?.id ?? null, actorId: person.id, action: 'file.delete', targetType: 'file', targetId: fileId, what: scope.what, ...(item ? { item } : {}), summary: { name: file.name } }, at)
    } else {
      sql.exec('UPDATE rt_files SET name = ?, updated_at = ? WHERE id = ?', name, at, fileId)
      if (scope.room) changed(sql, { t: 'room', roomId: scope.room.id, what: scope.what, ...(item ? { item } : {}) })
    }
    return { success: true }
  })
}
