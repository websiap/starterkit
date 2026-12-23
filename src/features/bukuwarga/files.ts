import { changing, seeing } from './access'
import { lockProblem } from './cash'
import { HIDDEN, conflict, isError, notFound, type AppError, type Area, type StoredFile } from './contract'
import { houseOf } from './session'

// Which file is whose (SPEC 7). The bytes are in R2; the routes put and read them (file-store.ts).

export const addFile = (sql: SqlStorage, purpose: 'proof' | 'entry' | 'signature', file: StoredFile) =>
  sql.exec<{ id: number }>('INSERT INTO bukuwarga_files (key, purpose, content_type, size) VALUES (?, ?, ?, ?) RETURNING id', file.key, purpose, file.type, file.size).one().id

const AREA: Record<string, Area> = { proof: 'proofs', entry: 'cash', signature: 'letters' }
const FILE = 'SELECT f.key, f.content_type AS type, f.size, f.purpose FROM bukuwarga_files f'
/** A file an officer may open. Anyone else gets the same answer as for a file that does not exist. */
export function fileFor(sql: SqlStorage, userId: number, id: number): StoredFile | AppError {
  const row = sql.exec<StoredFile & { purpose: string }>(`${FILE} WHERE f.id = ?`, id).toArray()[0]
  if (!row || isError(seeing(sql, userId, AREA[row.purpose]!))) return HIDDEN
  return { key: row.key, type: row.type, size: row.size }
}
/** The photo of the house's own proof `id`, or the signature on its own letter `id`. */
export function fileForHouse(sql: SqlStorage, token: string, session: string, of: 'proof' | 'letter', id: number): StoredFile | AppError {
  const house = houseOf(sql, token, session)
  if (house === null) return HIDDEN
  const row = sql.exec<StoredFile & { purpose: string }>(`${FILE} JOIN ${of === 'proof' ? 'bukuwarga_proofs p ON p.file_id' : 'bukuwarga_letters p ON p.signature_id'} = f.id WHERE p.id = ? AND p.house_id = ?`, id, house).toArray()[0]
  return row ? { key: row.key, type: row.type, size: row.size } : HIDDEN
}
/** The keys no record refers to. */
export const unknownKeys = (sql: SqlStorage, keys: string[]) => keys.filter(key => !sql.exec('SELECT 1 FROM bukuwarga_files WHERE key = ?', key).toArray().length)

/** The photo of a cash entry. `old` is the key of the one it replaces. */
export function setEntryPhoto(sql: SqlStorage, userId: number, id: number, file: StoredFile): { photo: number; old: string | null } | AppError {
  const actor = changing(sql, userId, 'cash', 'cash')
  if (isError(actor)) return actor
  const entry = sql.exec<{ date: string; voided_at: string | null; payment_id: number | null; file_id: number | null; key: string | null }>('SELECT e.date, e.voided_at, e.payment_id, e.file_id, f.key FROM bukuwarga_entries e LEFT JOIN bukuwarga_files f ON f.id = e.file_id WHERE e.id = ?', id).toArray()[0]
  if (!entry) return notFound('Catatan kas')
  if (entry.payment_id) return conflict('Catatan ini berasal dari pembayaran iuran.')
  if (entry.voided_at) return conflict('Catatan ini sudah dibatalkan.')
  const problem = lockProblem(sql, entry.date)
  if (problem) return conflict(problem)
  const photo = addFile(sql, 'entry', file)
  sql.exec('UPDATE bukuwarga_entries SET file_id = ? WHERE id = ?', photo, id)
  if (entry.file_id) sql.exec('DELETE FROM bukuwarga_files WHERE id = ?', entry.file_id)
  return { photo, old: entry.key }
}
