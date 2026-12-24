// Participants and groups (SPEC 5), and a participant's login with number and PIN (SPEC 8).
import { adminOnly } from './access'
import { conflict, forbidden, invalid, isError, text, type AppError } from './contract'

const LOGIN_MS = 12 * 3600_000
const WINDOW_MS = 15 * 60_000
const MAX_WRONG = 5

/** Six random digits; every value as likely as any other. */
export function sixDigits(): string {
  const limit = Math.floor(2 ** 32 / 1_000_000) * 1_000_000
  for (;;) { const value = crypto.getRandomValues(new Uint32Array(1))[0]!; if (value < limit) return String(value % 1_000_000).padStart(6, '0') }
}

export function checkNumber(value: unknown): { number: string } | AppError {
  const number = typeof value === 'number' ? String(value) : text(value)
  if (!number) return invalid('Nomor wajib diisi.')
  if (!/^[A-Za-z0-9./-]+$/.test(number)) return invalid('Nomor hanya boleh berisi huruf, angka, tanda hubung, titik, dan garis miring.')
  return number.length > 30 ? invalid('Nomor paling panjang 30 karakter.') : { number }
}
export function checkName(value: unknown): { name: string } | AppError {
  const name = text(value).replace(/\s+/g, ' ')
  if (!name) return invalid('Nama wajib diisi.')
  return name.length > 100 ? invalid('Nama paling panjang 100 karakter.') : { name }
}

export function createGroup(sql: SqlStorage, userId: number, input: Record<string, unknown>): { id: number } | AppError {
  const refused = adminOnly(sql, userId), name = text(input.name).replace(/\s+/g, ' ')
  if (refused) return refused
  if (!name || name.length > 60) return invalid('Isi nama, paling panjang 60 karakter.')
  if (sql.exec('SELECT 1 FROM ujian_groups WHERE name = ?', name).toArray().length) return conflict('Nama ini sudah dipakai.')
  return sql.exec<{ id: number }>('INSERT INTO ujian_groups (name) VALUES (?) RETURNING id', name).one()
}

export function createParticipant(sql: SqlStorage, userId: number, input: Record<string, unknown>): { id: number; pin: string } | AppError {
  const refused = adminOnly(sql, userId), number = checkNumber(input.number), name = checkName(input.name), group = input.group_id ?? null
  if (refused) return refused
  if (isError(number)) return number
  if (isError(name)) return name
  if (group !== null && !sql.exec('SELECT 1 FROM ujian_groups WHERE id = ?', Number(group)).toArray().length) return invalid('Pilihan kelompok tidak ditemukan.')
  if (sql.exec('SELECT 1 FROM ujian_participants WHERE number = ?', number.number).toArray().length) return conflict('Nomor sudah dipakai.')
  const pin = sixDigits()
  const { id } = sql.exec<{ id: number }>('INSERT INTO ujian_participants (number, name, pin, group_id) VALUES (?, ?, ?, ?) RETURNING id', number.number, name.name, pin, group === null ? null : Number(group)).one()
  return { id, pin }
}

export type Participant = { id: number; number: string; name: string; active: number; group_id: number | null; group_name: string }
const SELECT = "SELECT p.id, p.number, p.name, p.active, p.group_id, coalesce(g.name, '') AS group_name FROM ujian_participants p LEFT JOIN ujian_groups g ON g.id = p.group_id"

/** Numbers and PINs are typed on phones, so case and spaces around them do not count. */
export function login(sql: SqlStorage, numberTyped: unknown, pinTyped: unknown, tokenHash: string): { id: number } | AppError {
  const number = text(numberTyped), pin = text(pinTyped), now = Date.now()
  if (!number || number.length > 30 || !/^\d{6}$/.test(pin)) return forbidden('Nomor atau PIN salah.')
  const key = number.toLowerCase()
  // Per number, also one that does not exist: the whole school shares one address, and the answer must not tell which numbers exist.
  const failed = sql.exec<{ failures: number }>('SELECT failures FROM ujian_login_failures WHERE key = ? AND reset_at > ?', key, now).toArray()[0]?.failures ?? 0
  if (failed >= MAX_WRONG) return { error: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi, atau minta PIN baru.', status: 429 }
  const found = sql.exec<{ id: number; pin: string; active: number }>('SELECT id, pin, active FROM ujian_participants WHERE number = ?', number).toArray()[0]
  if (!found || found.pin !== pin) {
    sql.exec('DELETE FROM ujian_login_failures WHERE reset_at <= ?', now)
    sql.exec('INSERT INTO ujian_login_failures (key, failures, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET failures = failures + 1', key, now + WINDOW_MS)
    return forbidden('Nomor atau PIN salah.')
  }
  if (!found.active) return forbidden('Akun peserta ini tidak aktif. Hubungi panitia.')
  if (failed) sql.exec('DELETE FROM ujian_login_failures WHERE key = ?', key)
  sql.exec('INSERT INTO ujian_logins (token_hash, participant_id, expires_at) VALUES (?, ?, ?)', tokenHash, found.id, now + LOGIN_MS)
  return { id: found.id }
}
export function logout(sql: SqlStorage, tokenHash: string | null): { ok: true } {
  if (tokenHash) sql.exec('DELETE FROM ujian_logins WHERE token_hash = ?', tokenHash)
  return { ok: true }
}
/** The active participant behind a login. */
export const loggedIn = (sql: SqlStorage, tokenHash: string | null): Participant | null => tokenHash
  ? sql.exec<Participant>(`${SELECT} JOIN ujian_logins l ON l.participant_id = p.id WHERE l.token_hash = ? AND l.expires_at > ? AND p.active = 1`, tokenHash, Date.now()).toArray()[0] ?? null : null

export const NOT_LOGGED_IN: AppError = { error: 'Masuk dulu dengan nomor dan PIN.', status: 401, code: 'login' }
