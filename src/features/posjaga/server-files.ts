// Photos and recordings: the rows that point to R2 objects, and who may add or read one. Runs in the Durable Object.
import { MAX_PHOTOS, type FileInput, type FileOwner } from './contract'

export type StoredFile = { r2_key: string; thumb_key: string | null; mime: string; size: number }
type FileRow = FileInput & StoredFile & { user_id: number }

function idsByOwner(sql: SqlStorage, kind: 'photo' | 'audio', owners: string[]): Map<string, string[]> {
  if (!owners.length) return new Map()
  const rows = sql.exec<{ id: string; owner_id: string }>('SELECT id, owner_id FROM pj_files WHERE kind = ? AND owner_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, rowid',
    kind, JSON.stringify(owners)).toArray()
  return new Map([...Map.groupBy(rows, (row) => row.owner_id)].map(([owner, files]) => [owner, files.map((file) => file.id)]))
}
/** Photo ids by the visit, incident, or update they belong to, oldest first. */
export const photosOf = (sql: SqlStorage, owners: string[]) => idsByOwner(sql, 'photo', owners)
export const audioOf = (sql: SqlStorage, incidents: string[]) => idsByOwner(sql, 'audio', incidents)

const OWNER_TABLE: Record<FileOwner, string> = { visit: 'pj_visits', incident: 'pj_incidents', incident_update: 'pj_incident_updates' }

export type FileCheck = { ok: true; existing: StoredFile | null } | { ok: false; status: 404 | 409; error: string }

/** Whether this officer may store `file`: in their own open shift, on a record they made in it. */
export function checkFile(sql: SqlStorage, userId: number, file: FileInput): FileCheck {
  const existing = sql.exec<FileRow>('SELECT * FROM pj_files WHERE id = ?', file.id).toArray()[0]
  if (existing) {
    // The same file again: its answer was lost. Anything else under this id is refused.
    const same = existing.user_id === userId && existing.owner_id === file.owner_id && existing.kind === file.kind
    return same ? { ok: true, existing } : { ok: false, status: 409, error: 'File ini sudah dipakai untuk catatan lain.' }
  }
  const shift = sql.exec<{ status: string }>('SELECT status FROM pj_shifts WHERE id = ? AND user_id = ?', file.shift_id, userId).toArray()[0]
  if (!shift) return { ok: false, status: 404, error: 'Shift tidak ditemukan.' }
  if (shift.status !== 'draft') return { ok: false, status: 409, error: 'Shift sudah dikirim, file tidak bisa ditambah.' }
  if (!sql.exec(`SELECT 1 FROM ${OWNER_TABLE[file.owner_type]} WHERE id = ? AND user_id = ? AND shift_id = ?`, file.owner_id, userId, file.shift_id).toArray().length) {
    return { ok: false, status: 404, error: 'Catatan untuk file ini tidak ditemukan.' }
  }
  const count = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM pj_files WHERE owner_id = ? AND kind = ?', file.owner_id, file.kind).one().n
  if (count >= (file.kind === 'photo' ? MAX_PHOTOS : 1)) return { ok: false, status: 409, error: file.kind === 'photo' ? `Maksimal ${MAX_PHOTOS} foto.` : 'Kejadian ini sudah punya rekaman.' }
  return { ok: true, existing: null }
}

/** Checks again and stores the row. `existing` in the answer: another upload of it won, the new objects are not used. */
export const saveFile = (storage: DurableObjectStorage, userId: number, file: FileInput & StoredFile): FileCheck =>
  storage.transactionSync(() => {
    const checked = checkFile(storage.sql, userId, file)
    if (!checked.ok || checked.existing) return checked
    storage.sql.exec('INSERT INTO pj_files (id, user_id, shift_id, kind, owner_type, owner_id, r2_key, thumb_key, mime, size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      file.id, userId, file.shift_id, file.kind, file.owner_type, file.owner_id, file.r2_key, file.thumb_key, file.mime, file.size)
    return checked
  })

/**
 * The file if this user may read it: admins and the uploader always; another officer while the guest is inside or the
 * incident is open, or when that officer recorded the guest or incident. Otherwise null, like a missing one.
 */
export function readableFile(sql: SqlStorage, userId: number, isAdmin: boolean, id: string): StoredFile | null {
  const file = sql.exec<FileRow>('SELECT * FROM pj_files WHERE id = ?', id).toArray()[0]
  if (!file) return null
  if (isAdmin || file.user_id === userId) return file
  const visible = file.owner_type === 'visit'
    ? sql.exec(`SELECT 1 FROM pj_visits v WHERE v.id = ? AND (v.user_id = ?
        OR v.people > (SELECT COALESCE(SUM(x.people), 0) FROM pj_visit_exits x WHERE x.visit_id = v.id))`, file.owner_id, userId)
    : sql.exec(`SELECT 1 FROM pj_incidents i WHERE (i.user_id = ?1 OR i.status <> 'closed')
        AND i.id = COALESCE((SELECT incident_id FROM pj_incident_updates WHERE id = ?2), ?2)`, userId, file.owner_id)
  return visible.toArray().length ? file : null
}
