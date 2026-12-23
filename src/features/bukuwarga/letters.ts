import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { changing, communityOf, seeing, type Actor } from './access'
import { writeAudit } from './audit'
import {
  HIDDEN, LETTER_DECIDED, REASON_REQUIRED, SESSION_ENDED, asRecord, conflict, invalid, isError, notFound, parseId, text,
  type AppError, type Letter, type LetterRow, type LetterStatus, type StoredFile,
} from './contract'
import { nextNumber } from './counter'
import { addFile } from './files'
import { renderNumber } from './numbers'
import { houseOf } from './session'
import { localDate, today } from './time'

// Cover letters (SPEC 8.3). The number, letterhead, names, address, and signature are set at approval and never change after.

const MAX_OPEN = 3

function add(sql: SqlStorage, houseId: number, value: unknown, userId: number | null): { id: number } | AppError {
  const input = asRecord(value), name = text(input.residentName, 100), purpose = text(input.purpose, 200), details = text(input.details, 1000, true)
  if (!name) return invalid('Isi nama warga, paling banyak 100 karakter.')
  if (!purpose) return invalid('Isi keperluan surat, paling banyak 200 karakter.')
  if (details === null) return invalid('Keterangan paling banyak 1.000 karakter.')
  if (sql.exec("SELECT 1 FROM bukuwarga_letters WHERE house_id = ? AND status = 'diajukan'", houseId).toArray().length >= MAX_OPEN) return conflict(`Masih ada ${MAX_OPEN} pengajuan yang menunggu.`)
  return sql.exec<{ id: number }>('INSERT INTO bukuwarga_letters (house_id, resident_name, purpose, details, created_by) VALUES (?, ?, ?, ?, ?) RETURNING id', houseId, name, purpose, details, userId).one()
}
/** `{ houseId, residentName, purpose, details? }`, by an officer. */
export function createLetter(sql: SqlStorage, userId: number, value: unknown): { id: number } | AppError {
  const actor = changing(sql, userId, 'letters', 'letters')
  if (isError(actor)) return actor
  const house = parseId(asRecord(value).houseId)
  if (!house || !sql.exec('SELECT 1 FROM bukuwarga_houses WHERE id = ?', house).toArray().length) return notFound('Rumah')
  return add(sql, house, value, userId)
}
/** The same without `houseId`, by a house. */
export function requestLetter(sql: SqlStorage, token: string, session: string, value: unknown): { id: number } | AppError {
  const house = houseOf(sql, token, session)
  return house === null ? SESSION_ENDED : add(sql, house, value, null)
}

const SPEC: ListSpec = {
  search: "(h.number || ' ' || l.resident_name || ' ' || l.purpose || ' ' || coalesce(l.number, ''))", sort: { at: 'l.id' }, defaultSort: '-at', tieBreaker: 'l.id',
  facets: { status: { column: 'l.status', values: { diajukan: 'diajukan', disetujui: 'disetujui', ditolak: 'ditolak' } } },
}
type Row = { id: number; at: string; houseId: number; houseNumber: string; residentName: string; purpose: string; details: string; status: LetterStatus; reason: string; number: string | null; decidedBy: string | null }
function page(sql: SqlStorage, search: string, house: number | null): ListPage<LetterRow> {
  const found = listPage<Row>(sql, 'bukuwarga_letters l JOIN bukuwarga_houses h ON h.id = l.house_id LEFT JOIN users u ON u.id = l.decided_by',
    `l.id, l.created_at AS at, l.house_id AS houseId, h.number AS houseNumber, l.resident_name AS residentName, l.purpose, l.details, l.status, l.reason, l.number, coalesce(nullif(u.display_name, ''), u.username) AS decidedBy`,
    SPEC, parseListQuery(new URLSearchParams(search), SPEC), house ? { where: 'l.house_id = ?', params: [house] } : undefined)
  return { total: found.total, items: found.items.map(row => ({ ...row, at: localDate(sql, row.at) })) }
}
/** Newest first; with `house` in the search only that house's. */
export function listLetters(sql: SqlStorage, userId: number, search: string): ListPage<LetterRow> | AppError {
  const actor = seeing(sql, userId, 'letters')
  return isError(actor) ? actor : page(sql, search, parseId(new URLSearchParams(search).get('house')))
}
export const houseLetters = (sql: SqlStorage, house: number) => page(sql, '?size=20', house).items

function open(sql: SqlStorage, userId: number, id: number): { actor: Actor; subject: string; house: string; rt: string } | AppError {
  const actor = changing(sql, userId, 'decideLetters', 'letters')
  if (isError(actor)) return actor
  const row = sql.exec<{ status: LetterStatus; name: string; house: string; rt: string }>('SELECT l.status, l.resident_name AS name, h.number AS house, h.rt FROM bukuwarga_letters l JOIN bukuwarga_houses h ON h.id = l.house_id WHERE l.id = ?', id).toArray()[0]
  if (!row) return notFound('Surat')
  return row.status === 'diajukan' ? { actor, house: row.house, rt: row.rt, subject: `Rumah ${row.house}, ${row.name}` } : conflict(LETTER_DECIDED)
}
const signature = (sql: SqlStorage) => sql.exec<{ id: number; key: string }>('SELECT f.id, f.key FROM bukuwarga_signature s JOIN bukuwarga_files f ON f.id = s.file_id').toArray()[0] ?? null

export function approveLetter(sql: SqlStorage, userId: number, id: number): { id: number; number: string } | AppError {
  const letter = open(sql, userId, id)
  if (isError(letter)) return letter
  const date = today(sql), format = getSetting(sql, 'bukuwarga.letterFormat'), community = communityOf(sql)
  // A changed format may render a number that was used before; the next one is taken then.
  let number = ''
  do number = renderNumber(format, date, nextNumber(sql, 'letter', date.slice(0, 4)))
  while (sql.exec('SELECT 1 FROM bukuwarga_letters WHERE number = ?', number).toArray().length)
  sql.exec("UPDATE bukuwarga_letters SET status = 'disetujui', number = ?, date = ?, letterhead = ?, signed_name = ?, signature_id = ?, paper = ?, decided_by = ? WHERE id = ?",
    number, date, getSetting(sql, 'bukuwarga.letterhead').trim() || [community.name, community.address].filter(Boolean).join('\n'), getSetting(sql, 'bukuwarga.ketua').trim(), signature(sql)?.id ?? null, JSON.stringify({ houseNumber: letter.house, rt: letter.rt, community }), userId, id)
  writeAudit(sql, letter.actor, 'letters', 'Surat disetujui', letter.subject, 'Diajukan', number)
  return { id, number }
}
/** `{ reason }`, which the house sees. */
export function rejectLetter(sql: SqlStorage, userId: number, id: number, value: unknown): { rejected: true } | AppError {
  const letter = open(sql, userId, id), reason = text(asRecord(value).reason, 200)
  if (isError(letter)) return letter
  if (!reason) return invalid(REASON_REQUIRED)
  sql.exec("UPDATE bukuwarga_letters SET status = 'ditolak', reason = ?, date = ?, decided_by = ? WHERE id = ?", reason, today(sql), userId, id)
  writeAudit(sql, letter.actor, 'letters', 'Surat ditolak', letter.subject, 'Diajukan', reason)
  return { rejected: true }
}

/** The paper: only an approved letter has one. */
function paper(sql: SqlStorage, id: number, house?: number): Letter | AppError {
  const row = sql.exec<Omit<Letter, 'community'> & { house_id: number; paper: string | null }>(
    `SELECT l.number, l.date, l.letterhead, l.signed_name AS signedName, l.signature_id AS signature, h.number AS houseNumber, h.rt, l.resident_name AS residentName, l.purpose, l.details, l.house_id, l.paper
      FROM bukuwarga_letters l JOIN bukuwarga_houses h ON h.id = l.house_id WHERE l.id = ? AND l.status = 'disetujui'`, id).toArray()[0]
  if (!row || (house !== undefined && row.house_id !== house)) return notFound('Surat')
  const { house_id: _, paper: kept, ...letter } = row
  return { ...letter, community: communityOf(sql), ...(kept ? JSON.parse(kept) as Pick<Letter, 'houseNumber' | 'rt' | 'community'> : {}) }
}
export function getLetter(sql: SqlStorage, userId: number, id: number): Letter | AppError {
  const actor = seeing(sql, userId, 'letters')
  return isError(actor) ? actor : paper(sql, id)
}
export function houseLetter(sql: SqlStorage, token: string, session: string, id: number): Letter | AppError {
  const house = houseOf(sql, token, session)
  return house === null ? HIDDEN : paper(sql, id, house)
}

// ---------- The ketua's signature ----------

export function getSignature(sql: SqlStorage, userId: number): { photo: number | null } | AppError {
  const actor = seeing(sql, userId, 'letters')
  return isError(actor) ? actor : { photo: signature(sql)?.id ?? null }
}
/** Takes the signature away from new letters. Returns the key of its file when no letter uses it. */
function drop(sql: SqlStorage): string | null {
  const old = signature(sql)
  sql.exec('DELETE FROM bukuwarga_signature')
  if (!old || sql.exec('SELECT 1 FROM bukuwarga_letters WHERE signature_id = ? LIMIT 1', old.id).toArray().length) return null
  sql.exec('DELETE FROM bukuwarga_files WHERE id = ?', old.id)
  return old.key
}
export function setSignature(sql: SqlStorage, userId: number, file: StoredFile): { photo: number; old: string | null } | AppError {
  const actor = changing(sql, userId, 'decideLetters', 'letters')
  if (isError(actor)) return actor
  const old = drop(sql), photo = addFile(sql, 'signature', file)
  sql.exec('INSERT INTO bukuwarga_signature (id, file_id) VALUES (1, ?)', photo)
  return { photo, old }
}
export function removeSignature(sql: SqlStorage, userId: number): { old: string | null } | AppError {
  const actor = changing(sql, userId, 'decideLetters', 'letters')
  return isError(actor) ? actor : { old: drop(sql) }
}
