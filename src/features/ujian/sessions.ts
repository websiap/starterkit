// Sessions (SPEC 7): when, where, and for whom an exam is open.
import { getSetting } from '@/features/settings/read'
import { ownExam } from './exams'
import { sessionEnd, type SessionTimes } from './clock'
import { conflict, integer, invalid, isError, missing, text, type AppError } from './contract'
import { wordsOf } from './kinds'
import type { Participant } from './participants'

export type Session = SessionTimes & {
  id: number; exam_id: number; name: string; room: string; entry: 'registered' | 'open'; code: string; token: string | null
  max_open: number; ask_group: number; created_at: string
}
export const NO_SESSION = missing('Sesi')

/** Random letters and digits without those that look alike (0/O, 1/I/L). 31 of them. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ', CODE = `${LETTERS}23456789`
export function pick(length: number, from = CODE): string {
  let out = ''
  while (out.length < length) for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) if (byte < Math.floor(256 / from.length) * from.length && out.length < length) out += from[byte % from.length]
  return out
}
export const newToken = () => pick(6, LETTERS)

export const sessionOf = (sql: SqlStorage, id: number) => sql.exec<Session>('SELECT * FROM ujian_sessions WHERE id = ?', id).toArray()[0] ?? null
export const sessionByCode = (sql: SqlStorage, code: unknown) => typeof code === 'string' && /^[A-Za-z0-9]{10}$/.test(code)
  ? sql.exec<Session>('SELECT * FROM ujian_sessions WHERE code = ?', code.toUpperCase()).toArray()[0] ?? null : null

/** "Is this participant in the session `s.id`", for a query that has `s` and `p`. */
export const MEMBER = `(EXISTS (SELECT 1 FROM ujian_session_participants m WHERE m.session_id = s.id AND m.participant_id = p.id)
  OR EXISTS (SELECT 1 FROM ujian_session_groups m WHERE m.session_id = s.id AND m.group_id = p.group_id))`
export const isMember = (sql: SqlStorage, sessionId: number, participant: Participant) =>
  sql.exec(`SELECT 1 FROM ujian_sessions s JOIN ujian_participants p ON p.id = ? WHERE s.id = ? AND ${MEMBER}`, participant.id, sessionId).toArray().length > 0

const ids = (value: unknown): number[] => Array.isArray(value) ? [...new Set(value.filter((id): id is number => Number.isSafeInteger(id) && id > 0))] : []
const instant = (value: unknown): string | null => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value) && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null

export type SessionInput = { name: string; room: string; entry: 'registered' | 'open'; starts_at: string; ends_at: string; max_open: number; ask_group: number; needsToken: boolean; groups: number[]; participants: number[]; proctors: number[] }
export function checkSession(sql: SqlStorage, input: Record<string, unknown>): SessionInput | AppError {
  const name = text(input.name), room = text(input.room), starts_at = instant(input.starts_at), ends_at = instant(input.ends_at)
  if (!name || name.length > 60) return invalid('Isi nama sesi, paling panjang 60 karakter.')
  if (room.length > 60) return invalid('Nama ruang paling panjang 60 karakter.')
  if (input.entry !== 'registered' && input.entry !== 'open') return invalid('Pilih cara masuk peserta.')
  if (!starts_at || !ends_at) return invalid('Isi waktu mulai dan selesai.')
  if (ends_at <= starts_at) return invalid('Waktu selesai harus setelah waktu mulai.')
  const max_open = integer(input.max_open ?? 300, 1, 1000)
  if (max_open === null) return invalid('Peserta paling banyak harus 1 sampai 1.000.')
  const registered = input.entry === 'registered'
  const groups = registered ? ids(input.groups) : [], participants = registered ? ids(input.participants) : [], proctors = ids(input.proctors)
  const known = (table: string, list: number[]) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`, JSON.stringify(list)).one().n === list.length
  if (!known('ujian_groups', groups) || !known('ujian_participants', participants) || !known('users', proctors)) return invalid('Ada pilihan yang sudah dihapus. Muat ulang halaman.')
  return { name, room, entry: input.entry, starts_at, ends_at, max_open, ask_group: Number(input.ask_group !== false && input.ask_group !== 0), needsToken: input.needsToken === true, groups, participants, proctors }
}

/** Names of those already in another open or coming session of this exam. */
export function takenBy(sql: SqlStorage, examId: number, groups: number[], participants: number[], except: number | null): string[] {
  const now = Date.now()
  const others = sql.exec<Session>('SELECT * FROM ujian_sessions WHERE exam_id = ?', examId).toArray().filter(session => session.id !== except && !session.closed_at && now < sessionEnd(session, now)).map(session => session.id)
  if (!others.length) return []
  return sql.exec<{ name: string }>(`SELECT DISTINCT p.name FROM ujian_participants p JOIN ujian_sessions s ON s.id IN (SELECT value FROM json_each(?))
    WHERE (p.id IN (SELECT value FROM json_each(?)) OR p.group_id IN (SELECT value FROM json_each(?))) AND ${MEMBER} ORDER BY p.name`, JSON.stringify(others), JSON.stringify(participants), JSON.stringify(groups)).toArray().map(row => row.name)
}

export function linkSession(sql: SqlStorage, id: number, input: Pick<SessionInput, 'groups' | 'participants' | 'proctors'>) {
  for (const [table, column, list] of [['groups', 'group_id', input.groups], ['participants', 'participant_id', input.participants], ['proctors', 'user_id', input.proctors]] as const) {
    const json = JSON.stringify(list)
    sql.exec(`DELETE FROM ujian_session_${table} WHERE session_id = ? AND ${column} NOT IN (SELECT value FROM json_each(?))`, id, json)
    sql.exec(`INSERT OR IGNORE INTO ujian_session_${table} (session_id, ${column}) SELECT ?, value FROM json_each(?)`, id, json)
  }
}

export const takenError = (names: string[], word: string) =>
  conflict(`${names.length} ${word} sudah ada di sesi lain ujian ini: ${names.slice(0, 5).join(', ')}${names.length > 5 ? `, dan ${names.length - 5} lainnya` : ''}.`)

export function createSession(sql: SqlStorage, userId: number, examId: number, raw: Record<string, unknown>): { id: number; code: string; token: string | null } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  if (own.exam.status !== 'published') return conflict('Terbitkan ujian dulu sebelum membuat sesi.')
  const input = checkSession(sql, raw)
  if (isError(input)) return input
  if (Date.parse(input.ends_at) <= Date.now()) return invalid('Waktu selesai sudah lewat.')
  const taken = takenBy(sql, examId, input.groups, input.participants, null)
  if (taken.length) return takenError(taken, wordsOf(getSetting(sql, 'ujian.kind')).participant.toLowerCase())
  const code = pick(10), token = input.needsToken ? newToken() : null
  const { id } = sql.exec<{ id: number }>(`INSERT INTO ujian_sessions (exam_id, name, room, entry, code, token, starts_at, ends_at, max_open, ask_group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    examId, input.name, input.room, input.entry, code, token, input.starts_at, input.ends_at, input.max_open, input.ask_group).one()
  linkSession(sql, id, input)
  return { id, code, token }
}
