// Dokumen & File (SPEC "Dokumen & File"): a tree of folders per room holding documents written in the app, uploaded
// files, and subfolders. A document keeps its earlier versions (each save keeps the previous body, at most 20, for 30
// days). Runs inside the Durable Object.
import { can } from './access'
import { createIdSql, recordCreate, replayCreate } from './task-creates'
import { logActivity } from './activity'
import { cheersFor } from './cheers'
import type { Failure, Ok } from './contract'
import { COMM_LIMITS, type DocChange, type DocDetail, type DocEntry, type DocInput, type DocVersion, type FolderChange, type FolderInput, type FolderPage } from './contract-comm'
import { filesFor, fileInfoOf } from './files'
import { notify, readNotificationsOf } from './notifications'
import type { Person } from './person'
import type { RichDoc } from './richtext'
import { asPerson, forbidden, isFailure, roomPeople, roomScope, writableRoom, type Storage } from './scope'
import { docLink, docScope, folderNotFound, folderScope } from './targets'

const DAY = 86_400_000

/** SQL condition: doc `d` is visible to `person` (secret documents: their author and Pengelolaan). Binds `person.id` as ?1. */
const visibleDocSql = (person: Person) => can(person.role, 'secret.seeAll') ? '?1 > 0' : '(d.secret = 0 OR d.created_by = ?1)'

/** The folders from the root down to `folderId` (included). */
function pathTo(sql: SqlStorage, folderId: number | null): { id: number; name: string }[] {
  const path: { id: number; name: string }[] = []
  let id = folderId
  for (let depth = 0; id !== null && depth < 50; depth++) {
    const folder = sql.exec<{ id: number; name: string; parent_id: number | null }>('SELECT id, name, parent_id FROM rt_folders WHERE id = ?', id).toArray()[0]
    if (!folder) break
    path.unshift({ id: folder.id, name: folder.name })
    id = folder.parent_id
  }
  return path
}

/** A folder's content (the room's root when `folderId` is null): folders first, then documents and files by name. */
export function folderPage(storage: Storage, userId: number, roomId: number, folderId: number | null, archived: boolean): FolderPage | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    let folder: FolderPage['folder'] = null
    if (folderId !== null) {
      const found = folderScope(sql, person, folderId)
      if (isFailure(found)) return found
      if (found.folder.room_id !== roomId) return folderNotFound
      folder = { id: found.folder.id, name: found.folder.name, parentId: found.folder.parent_id }
    }
    const room = roomScope(sql, person, roomId)
    if (isFailure(room)) return room
    const archivedSql = archived ? 'IS NOT NULL' : 'IS NULL'
    const parent = folderId === null ? 'IS NULL' : '= ?2'
    const entries: DocEntry[] = []
    for (const row of sql.exec<{ id: number; name: string; updated_at: number; items: number; client_id: string | null }>(`SELECT f.id, f.name, f.updated_at,
        ${createIdSql('folder', 'f', person.id)},
        (SELECT count(*) FROM rt_folders c WHERE c.parent_id = f.id AND c.archived_at IS NULL)
        + (SELECT count(*) FROM rt_docs d WHERE d.folder_id = f.id AND d.archived_at IS NULL)
        + (SELECT count(*) FROM rt_files x WHERE x.folder_id = f.id AND x.target_type IS NULL AND x.deleted_at IS NULL) AS items
      FROM rt_folders f WHERE f.room_id = ?3 AND f.parent_id ${parent} AND f.archived_at ${archivedSql} AND ?1 > 0 ORDER BY f.name COLLATE NOCASE`,
    person.id, folderId ?? 0, roomId).toArray()) {
      entries.push({ type: 'folder', id: row.id, name: row.name, updatedAt: row.updated_at, items: row.items, ...(row.client_id ? { clientId: row.client_id } : {}) })
    }
    for (const row of sql.exec<{ id: number; title: string; updated_at: number; secret: number; author: string | null }>(`SELECT d.id, d.title, d.updated_at, d.secret, m.full_name AS author
      FROM rt_docs d LEFT JOIN rt_members m ON m.user_id = d.created_by
      WHERE d.room_id = ?3 AND d.folder_id ${parent} AND d.archived_at ${archivedSql} AND ${visibleDocSql(person)} ORDER BY d.title COLLATE NOCASE`,
    person.id, folderId ?? 0, roomId).toArray()) {
      entries.push({ type: 'doc', id: row.id, name: row.title, updatedAt: row.updated_at, secret: row.secret === 1, author: row.author })
    }
    if (!archived) {
      type FileRow = Parameters<typeof fileInfoOf>[0]
      for (const row of sql.exec<FileRow>(`SELECT f.id, f.room_id, f.key, f.name, f.kind, f.mime_type, f.size, f.target_type, f.target_id, f.created_by, f.created_at, m.full_name
        FROM rt_files f LEFT JOIN rt_members m ON m.user_id = f.created_by
        WHERE f.room_id = ?3 AND f.target_type IS NULL AND f.folder_id ${parent} AND f.deleted_at IS NULL AND ?1 > 0 ORDER BY f.name COLLATE NOCASE`,
      person.id, folderId ?? 0, roomId).toArray()) {
        entries.push({ type: 'file', id: row.id, name: row.name, updatedAt: row.created_at, file: fileInfoOf(row) })
      }
    }
    return {
      roomId, folder, path: folderId === null ? [] : pathTo(sql, folder!.parentId), entries,
      allowed: { create: !room.archived && can(room.role, 'item.create') && (folder === null || !archived) },
    }
  })
}

/** Checks a parent folder of the room (null: the root). */
function parentFolder(sql: SqlStorage, person: Person, roomId: number, parentId: number | null): Failure | null {
  if (parentId === null) return null
  const parent = folderScope(sql, person, parentId)
  if (isFailure(parent)) return parent
  if (parent.folder.room_id !== roomId) return folderNotFound
  if (parent.folder.archived_at !== null) return { error: 'Folder ini diarsipkan.', status: 409 }
  return null
}

export function createFolder(storage: Storage, userId: number, input: FolderInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const room = writableRoom(sql, person, input.roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'item.create')) return forbidden
    const parent = parentFolder(sql, person, room.id, input.parentId)
    if (parent) return parent
    const destination = `${room.id}:${input.parentId ?? 0}`
    const replay = replayCreate(sql, person.id, 'folder.create', destination, input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const folder = folderScope(sql, person, replay.id)
      return isFailure(folder) ? folder : { id: replay.id }
    }
    const at = Date.now()
    const id = sql.exec<{ id: number }>('INSERT INTO rt_folders (room_id, parent_id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
      room.id, input.parentId, input.name, person.id, at, at).one().id
    recordCreate(sql, person.id, 'folder.create', destination, input.clientId, 'folder', { id })
    logActivity(sql, { roomId: room.id, actorId: person.id, action: 'folder.create', targetType: 'folder', targetId: id, summary: { name: input.name } }, at)
    return { id }
  })
}

export function changeFolder(storage: Storage, userId: number, folderId: number, change: FolderChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const found = folderScope(sql, person, folderId)
    if (isFailure(found)) return found
    if (found.room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!found.canEdit) return forbidden
    const { folder } = found
    if (change.parentId !== undefined) {
      const parent = parentFolder(sql, person, folder.room_id, change.parentId)
      if (parent) return parent
      // A folder cannot go inside itself or one of its subfolders.
      if (change.parentId !== null && pathTo(sql, change.parentId).some(step => step.id === folderId)) return { error: 'Folder tidak bisa dipindah ke dalam dirinya sendiri.', status: 409 }
    }
    const at = Date.now()
    if (change.name !== undefined) sql.exec('UPDATE rt_folders SET name = ? WHERE id = ?', change.name, folderId)
    if (change.parentId !== undefined) sql.exec('UPDATE rt_folders SET parent_id = ? WHERE id = ?', change.parentId, folderId)
    if (change.archived !== undefined) sql.exec('UPDATE rt_folders SET archived_at = ? WHERE id = ?', change.archived ? at : null, folderId)
    sql.exec('UPDATE rt_folders SET updated_at = ? WHERE id = ?', at, folderId)
    const action = change.archived === true ? 'folder.archive' : change.archived === false ? 'folder.restore' : 'folder.update'
    logActivity(sql, { roomId: folder.room_id, actorId: person.id, action, targetType: 'folder', targetId: folderId, summary: { name: change.name ?? folder.name } }, at)
    return { success: true }
  })
}

// ---- Documents ----

export function createDoc(storage: Storage, userId: number, input: DocInput): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const room = writableRoom(sql, person, input.roomId)
    if (isFailure(room)) return room
    if (!can(room.role, 'item.create')) return forbidden
    const parent = parentFolder(sql, person, room.id, input.folderId)
    if (parent) return parent
    const destination = `${room.id}:${input.folderId ?? 0}`
    const replay = replayCreate(sql, person.id, 'doc.create', destination, input.clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const doc = docScope(sql, person, replay.id)
      return isFailure(doc) ? doc : { id: replay.id }
    }
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_docs (room_id, folder_id, title, body, body_text, secret, created_by, updated_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, room.id, input.folderId, input.title, input.body.doc ? JSON.stringify(input.body.doc) : null, input.body.text,
    input.secret ? 1 : 0, person.id, person.id, at, at).one().id
    recordCreate(sql, person.id, 'doc.create', destination, input.clientId, 'doc', { id })
    const mentioned = saveMentions(sql, id, room.id, input.body.mentions, input.secret)
    logActivity(sql, { roomId: room.id, actorId: person.id, action: 'doc.create', targetType: 'doc', targetId: id, summary: { name: input.title } }, at)
    notify(sql, { kind: 'mention', userIds: mentioned, actorId: person.id, targetType: 'doc', targetId: id, roomId: room.id, link: docLink(room.id, id), summary: { name: input.title } }, at)
    return { id }
  })
}

/** Saves mentions (only people who see the document); answers who is newly mentioned. */
function saveMentions(sql: SqlStorage, docId: number, roomId: number, ids: number[], secret: boolean): number[] {
  const before = new Set(sql.exec<{ user_id: number }>("SELECT user_id FROM rt_mentions WHERE source_type = 'doc' AND source_id = ?", docId).toArray().map(row => row.user_id))
  sql.exec("DELETE FROM rt_mentions WHERE source_type = 'doc' AND source_id = ?", docId)
  // A secret document is seen by its author and Pengelolaan only: mention nobody else.
  const people = secret ? [] : roomPeople(sql, roomId, ids)
  for (const user of people) sql.exec("INSERT OR IGNORE INTO rt_mentions (source_type, source_id, user_id) VALUES ('doc', ?, ?)", docId, user)
  return people.filter(user => !before.has(user))
}

export function docDetail(storage: Storage, userId: number, docId: number): DocDetail | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = docScope(sql, person, docId)
    if (isFailure(scope)) return scope
    const row = sql.exec<{ body: string | null; created_at: number; updated_at: number; author: string | null; editor: string | null; updated_by: number | null }>(`SELECT d.body, d.created_at,
        d.updated_at, a.full_name AS author, e.full_name AS editor, d.updated_by FROM rt_docs d LEFT JOIN rt_members a ON a.user_id = d.created_by
      LEFT JOIN rt_members e ON e.user_id = d.updated_by WHERE d.id = ?`, docId).one()
    const { doc } = scope
    return {
      id: docId, roomId: doc.room_id, folderId: doc.folder_id, title: doc.title, body: row.body ? JSON.parse(row.body) as RichDoc : null, secret: doc.secret === 1,
      author: doc.created_by === null ? null : { id: doc.created_by, fullName: row.author ?? 'Mantan anggota' },
      updatedBy: row.updated_by === null ? null : row.editor ?? 'Mantan anggota',
      createdAt: row.created_at, updatedAt: row.updated_at, archived: doc.archived_at !== null,
      files: filesFor(sql, 'doc', [docId], person.id).get(docId) ?? [],
      cheers: cheersFor(sql, 'doc', [docId], person.id).get(docId) ?? [],
      seenBy: sql.exec<{ id: number; full_name: string; seen_at: number }>(`SELECT s.user_id AS id, m.full_name, s.seen_at FROM rt_seen s JOIN rt_members m ON m.user_id = s.user_id
        WHERE s.target_type = 'doc' AND s.target_id = ? ORDER BY s.seen_at`, docId).toArray().map(seen => ({ id: seen.id, fullName: seen.full_name, at: seen.seen_at })),
      path: pathTo(sql, doc.folder_id),
      allowed: { edit: scope.canEdit, comment: scope.canReact },
    }
  })
}

/** "Dilihat oleh": once per person; also answers my notifications about it. */
export function markDocSeen(storage: Storage, userId: number, docId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const scope = docScope(storage.sql, person, docId)
    if (isFailure(scope)) return scope
    storage.sql.exec("INSERT OR IGNORE INTO rt_seen (target_type, target_id, user_id, seen_at) VALUES ('doc', ?, ?, ?)", docId, person.id, Date.now())
    readNotificationsOf(storage.sql, person.id, [{ type: 'doc', id: docId }])
    return { success: true }
  })
}

/** Keeps the previous title and body as a version; drops versions past the cap or older than 30 days. */
function keepVersion(sql: SqlStorage, docId: number, at: number) {
  sql.exec('INSERT INTO rt_doc_versions (doc_id, title, body, saved_by, saved_at) SELECT id, title, body, updated_by, updated_at FROM rt_docs WHERE id = ?', docId)
  sql.exec('DELETE FROM rt_doc_versions WHERE doc_id = ? AND saved_at < ?', docId, at - COMM_LIMITS.versionDays * DAY)
  sql.exec(`DELETE FROM rt_doc_versions WHERE doc_id = ? AND id NOT IN (SELECT id FROM rt_doc_versions WHERE doc_id = ? ORDER BY id DESC LIMIT ?)`, docId, docId, COMM_LIMITS.docVersions)
}

export function changeDoc(storage: Storage, userId: number, docId: number, change: DocChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const scope = docScope(sql, person, docId)
    if (isFailure(scope)) return scope
    const { doc } = scope
    const room = scope.room!
    if (room.archived) return { error: 'Ruang ini diarsipkan.', status: 409 }
    if (!scope.canEdit) return forbidden
    if (change.folderId !== undefined) {
      const parent = parentFolder(sql, person, room.id, change.folderId)
      if (parent) return parent
    }
    // Only its author keeps seeing a secret document (with Pengelolaan): others cannot make it secret.
    if (change.secret === true && doc.created_by !== person.id && !can(person.role, 'secret.seeAll')) {
      return { error: 'Hanya pembuat dokumen yang bisa merahasiakannya.', status: 409 }
    }
    const at = Date.now()
    const log = (action: string) => logActivity(sql, { roomId: room.id, actorId: person.id, action, targetType: 'doc', targetId: docId, summary: { name: change.title ?? doc.title } }, at)
    if (change.title !== undefined || change.body !== undefined) {
      keepVersion(sql, docId, at)
      if (change.title !== undefined) sql.exec('UPDATE rt_docs SET title = ? WHERE id = ?', change.title, docId)
      if (change.body !== undefined) {
        sql.exec('UPDATE rt_docs SET body = ?, body_text = ? WHERE id = ?', change.body.doc ? JSON.stringify(change.body.doc) : null, change.body.text, docId)
        const mentioned = saveMentions(sql, docId, room.id, change.body.mentions, (change.secret ?? doc.secret === 1))
        notify(sql, { kind: 'mention', userIds: mentioned, actorId: person.id, targetType: 'doc', targetId: docId, roomId: room.id, link: docLink(room.id, docId), summary: { name: change.title ?? doc.title } }, at)
      }
      sql.exec('UPDATE rt_docs SET updated_by = ?, updated_at = ? WHERE id = ?', person.id, at, docId)
      log('doc.update')
    }
    if (change.folderId !== undefined) {
      sql.exec('UPDATE rt_docs SET folder_id = ? WHERE id = ?', change.folderId, docId)
      log('doc.move')
    }
    if (change.secret !== undefined && change.secret !== (doc.secret === 1)) {
      sql.exec('UPDATE rt_docs SET secret = ? WHERE id = ?', change.secret ? 1 : 0, docId)
      log(change.secret ? 'doc.secret' : 'doc.public')
    }
    if (change.archived !== undefined && change.archived !== (doc.archived_at !== null)) {
      sql.exec('UPDATE rt_docs SET archived_at = ? WHERE id = ?', change.archived ? at : null, docId)
      log(change.archived ? 'doc.archive' : 'doc.restore')
    }
    return { success: true }
  })
}

export function docVersions(storage: Storage, userId: number, docId: number): DocVersion[] | Failure {
  return asPerson(storage, userId, person => {
    const scope = docScope(storage.sql, person, docId)
    if (isFailure(scope)) return scope
    return storage.sql.exec<{ id: number; title: string; full_name: string | null; saved_by: number | null; saved_at: number }>(`SELECT v.id, v.title, m.full_name, v.saved_by, v.saved_at
      FROM rt_doc_versions v LEFT JOIN rt_members m ON m.user_id = v.saved_by WHERE v.doc_id = ? AND v.saved_at >= ? ORDER BY v.id DESC`, docId, Date.now() - COMM_LIMITS.versionDays * DAY).toArray()
      .map(row => ({ id: row.id, title: row.title, savedBy: row.saved_by === null ? null : row.full_name ?? 'Mantan anggota', savedAt: row.saved_at }))
  })
}

export function docVersion(storage: Storage, userId: number, docId: number, versionId: number): { title: string; body: RichDoc | null; savedAt: number } | Failure {
  return asPerson(storage, userId, person => {
    const scope = docScope(storage.sql, person, docId)
    if (isFailure(scope)) return scope
    const row = storage.sql.exec<{ title: string; body: string | null; saved_at: number }>('SELECT title, body, saved_at FROM rt_doc_versions WHERE id = ? AND doc_id = ?', versionId, docId).toArray()[0]
    if (!row) return { error: 'Versi tidak ditemukan.', status: 404 }
    return { title: row.title, body: row.body ? JSON.parse(row.body) as RichDoc : null, savedAt: row.saved_at }
  })
}
