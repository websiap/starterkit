// Participants and groups (SPEC 5), and a participant's login with number and PIN (SPEC 8).
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { NO_STAFF, adminOnly, staff } from './access'
import { LIMITS, conflict, forbidden, invalid, isError, missing, text, type AppError, type Group, type ImportedRow, type LoginCard, type ParticipantRow } from './contract'
import { wordsOf } from './kinds'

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

const words = (sql: SqlStorage) => wordsOf(getSetting(sql, 'ujian.kind'))
const cleanGroup = (value: unknown) => text(value).replace(/\s+/g, ' ')

export function saveGroup(sql: SqlStorage, userId: number, input: Record<string, unknown>, id: number | null = null): { id: number } | AppError {
  const refused = adminOnly(sql, userId), name = cleanGroup(input.name)
  if (refused) return refused
  if (!name || name.length > 60) return invalid('Isi nama, paling panjang 60 karakter.')
  if (sql.exec('SELECT 1 FROM ujian_groups WHERE name = ? AND id IS NOT ?', name, id).toArray().length) return conflict('Nama ini sudah dipakai.')
  return (id === null ? sql.exec<{ id: number }>('INSERT INTO ujian_groups (name) VALUES (?) RETURNING id', name)
    : sql.exec<{ id: number }>('UPDATE ujian_groups SET name = ? WHERE id = ? RETURNING id', name, id)).toArray()[0] ?? missing(words(sql).group)
}
/** Its participants stay, without a group. */
export function deleteGroup(sql: SqlStorage, userId: number, id: number): { ok: true } | AppError {
  const refused = adminOnly(sql, userId)
  if (refused) return refused
  return sql.exec('DELETE FROM ujian_groups WHERE id = ? RETURNING id', id).toArray().length ? { ok: true } : missing(words(sql).group)
}
export function listGroups(sql: SqlStorage, userId: number): { groups: Group[] } | AppError {
  if (!staff(sql, userId)) return NO_STAFF
  return { groups: sql.exec<Group>('SELECT g.id, g.name, (SELECT count(*) FROM ujian_participants p WHERE p.group_id = g.id) AS participants FROM ujian_groups g').toArray().sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true })) }
}

function checkParticipant(sql: SqlStorage, input: Record<string, unknown>, id: number | null): { number: string; name: string; group: number | null } | AppError {
  const number = checkNumber(input.number), name = checkName(input.name), group = input.group_id === undefined || input.group_id === null ? null : Number(input.group_id)
  if (isError(number)) return number
  if (isError(name)) return name
  if (group !== null && !sql.exec('SELECT 1 FROM ujian_groups WHERE id = ?', group).toArray().length) return invalid(`Pilihan ${words(sql).group.toLowerCase()} tidak ditemukan.`)
  if (sql.exec('SELECT 1 FROM ujian_participants WHERE number = ? AND id IS NOT ?', number.number, id).toArray().length) return conflict('Nomor sudah dipakai.')
  return { ...number, ...name, group }
}
const add = (sql: SqlStorage, number: string, name: string, group: number | null) => {
  const pin = sixDigits()
  return { id: sql.exec<{ id: number }>('INSERT INTO ujian_participants (number, name, pin, group_id) VALUES (?, ?, ?, ?) RETURNING id', number, name, pin, group).one().id, pin }
}
export function createParticipant(sql: SqlStorage, userId: number, input: Record<string, unknown>): { id: number; pin: string } | AppError {
  const refused = adminOnly(sql, userId), checked = refused ?? checkParticipant(sql, input, null)
  return isError(checked) ? checked : add(sql, checked.number, checked.name, checked.group)
}
export function updateParticipant(sql: SqlStorage, userId: number, id: number, input: Record<string, unknown>): { id: number } | AppError {
  const refused = adminOnly(sql, userId), old = sql.exec<{ number: string; name: string; group_id: number | null; active: number }>('SELECT number, name, group_id, active FROM ujian_participants WHERE id = ?', id).toArray()[0]
  if (refused) return refused
  if (!old) return missing(words(sql).participant)
  const checked = checkParticipant(sql, { ...old, ...input }, id)
  if (isError(checked)) return checked
  sql.exec('UPDATE ujian_participants SET number = ?, name = ?, group_id = ?, active = ? WHERE id = ?', checked.number, checked.name, checked.group, Number(typeof input.active === 'boolean' ? input.active : old.active), id)
  return { id }
}
/** A new random PIN. It also ends the wait after wrong PINs. */
export function renewPin(sql: SqlStorage, userId: number, id: number): { pin: string } | AppError {
  const refused = adminOnly(sql, userId), pin = sixDigits()
  if (refused) return refused
  const row = sql.exec<{ number: string }>('UPDATE ujian_participants SET pin = ? WHERE id = ? RETURNING number', pin, id).toArray()[0]
  if (!row) return missing(words(sql).participant)
  sql.exec('DELETE FROM ujian_login_failures WHERE key = ?', row.number.toLowerCase())
  return { pin }
}
export function deleteParticipant(sql: SqlStorage, userId: number, id: number): { ok: true } | AppError {
  const refused = adminOnly(sql, userId)
  if (refused) return refused
  if (sql.exec('SELECT 1 FROM ujian_attempts WHERE participant_id = ? LIMIT 1', id).toArray().length) return conflict(`${words(sql).participant} ini punya hasil ujian. Nonaktifkan saja.`)
  return sql.exec('DELETE FROM ujian_participants WHERE id = ? RETURNING id', id).toArray().length ? { ok: true } : missing(words(sql).participant)
}
/** Moves several to a group (or to none), or switches them on or off. */
export function changeParticipants(sql: SqlStorage, userId: number, input: Record<string, unknown>): { changed: number } | AppError {
  const refused = adminOnly(sql, userId), ids = JSON.stringify(Array.isArray(input.ids) ? input.ids.filter(id => Number.isSafeInteger(id)) : [])
  if (refused) return refused
  if ('group_id' in input) {
    if (input.group_id !== null && !sql.exec('SELECT 1 FROM ujian_groups WHERE id = ?', Number(input.group_id)).toArray().length) return missing(words(sql).group)
    return { changed: sql.exec('UPDATE ujian_participants SET group_id = ? WHERE id IN (SELECT value FROM json_each(?)) RETURNING id', input.group_id === null ? null : Number(input.group_id), ids).toArray().length }
  }
  if (typeof input.active !== 'boolean') return invalid('Tidak ada yang diubah.')
  return { changed: sql.exec('UPDATE ujian_participants SET active = ? WHERE id IN (SELECT value FROM json_each(?)) RETURNING id', Number(input.active), ids).toArray().length }
}

/** PINs only for admins (SPEC 2): for everybody else the column is not even read. */
export function listParticipants(sql: SqlStorage, userId: number, search: string): ListPage<ParticipantRow> | AppError {
  const me = staff(sql, userId)
  if (!me) return NO_STAFF
  const groups = Object.fromEntries(sql.exec<{ id: number }>('SELECT id FROM ujian_groups').toArray().map(({ id }) => [String(id), id]))
  const spec: ListSpec = { search: 'search', sort: { number: 'number COLLATE NOCASE', name: 'name COLLATE NOCASE', group_name: 'group_name COLLATE NOCASE' }, defaultSort: 'name', facets: { group: { column: 'group_id', values: { none: 0, ...groups } }, status: { column: 'active', values: { active: 1, off: 0 } } } }
  const page = listPage<Omit<ParticipantRow, 'active'> & { active: number }>(sql, `(SELECT p.id, p.number, p.name, coalesce(p.group_id, 0) AS group_id, p.active, p.pin, p.number || ' ' || p.name AS search, coalesce(g.name, '') AS group_name FROM ujian_participants p LEFT JOIN ujian_groups g ON g.id = p.group_id)`,
    `id, number, name, nullif(group_id, 0) AS group_id, group_name, active${me.admin ? ', pin' : ''}`, spec, parseListQuery(new URLSearchParams(search), spec))
  return { total: page.total, items: page.items.map(row => ({ ...row, active: !!row.active })) }
}

/** Everybody who can log in, of one group or picked by hand, for the printed cards. */
export function loginCards(sql: SqlStorage, userId: number, { group, ids }: { group: number | null; ids: number[] | null }): { cards: LoginCard[] } | AppError {
  const refused = adminOnly(sql, userId)
  if (refused) return refused
  const cards = sql.exec<LoginCard>(`SELECT p.id, p.number, p.name, coalesce(g.name, '') AS "group", p.pin FROM ujian_participants p LEFT JOIN ujian_groups g ON g.id = p.group_id
    WHERE p.active = 1 AND (?1 IS NULL OR p.group_id = ?1) AND (?2 IS NULL OR p.id IN (SELECT value FROM json_each(?2)))`, group, ids && JSON.stringify(ids)).toArray()
  return { cards: cards.sort((a, b) => a.group.localeCompare(b.group, 'id', { numeric: true }) || a.name.localeCompare(b.name, 'id')) }
}

/** What an import would do with each row, or, with `commit`, does. Known numbers keep their PIN. */
export function importParticipants(sql: SqlStorage, userId: number, input: Record<string, unknown>, commit: boolean): { rows: ImportedRow[]; groups: string[] } | AppError {
  const refused = adminOnly(sql, userId)
  if (refused) return refused
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > LIMITS.importRows) return invalid(`Kirim 1 sampai ${LIMITS.importRows} baris.`)
  const seen = new Set<string>(), fresh = new Map<string, string>(), known = new Map(sql.exec<{ id: number; name: string }>('SELECT id, name FROM ujian_groups').toArray().map(group => [group.name.toLowerCase(), group]))
  const rows = input.rows.map((raw): ImportedRow & { number: string; name: string; group: string; id: number | null } => {
    const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}, number = checkNumber(row.number), name = checkName(row.name), group = cleanGroup(row.group)
    const wrong = (field: ImportedRow['field'], message: string) => ({ state: 'wrong' as const, field, message, number: '', name: '', group: '', id: null })
    if (isError(number)) return wrong('number', number.error)
    if (isError(name)) return wrong('name', name.error)
    if (group.length > 60) return wrong('group', 'Nama paling panjang 60 karakter.')
    if (seen.has(number.number.toLowerCase())) return wrong('number', 'Nomor ini muncul dua kali di berkas.')
    seen.add(number.number.toLowerCase())
    if (group && !known.has(group.toLowerCase()) && !fresh.has(group.toLowerCase())) fresh.set(group.toLowerCase(), group)
    const old = sql.exec<{ id: number; name: string; group_name: string }>("SELECT p.id, p.name, coalesce(g.name, '') AS group_name FROM ujian_participants p LEFT JOIN ujian_groups g ON g.id = p.group_id WHERE p.number = ?", number.number).toArray()[0]
    // An empty group cell leaves the group as it is.
    const state = !old ? 'new' : old.name === name.name && (!group || old.group_name.toLowerCase() === group.toLowerCase()) ? 'same' : 'changed'
    return { state, number: number.number, name: name.name, group, id: old?.id ?? null }
  })
  if (commit) {
    const wrong = rows.find(row => row.state === 'wrong')
    if (wrong) return invalid(wrong.message!)
    for (const [key, name] of fresh) known.set(key, { id: sql.exec<{ id: number }>('INSERT INTO ujian_groups (name) VALUES (?) RETURNING id', name).one().id, name })
    for (const row of rows) {
      const group = row.group ? known.get(row.group.toLowerCase())!.id : null
      if (row.id === null) add(sql, row.number, row.name, group)
      else if (row.state === 'changed') sql.exec('UPDATE ujian_participants SET name = ?, group_id = coalesce(?, group_id) WHERE id = ?', row.name, group, row.id)
    }
  }
  return { rows: rows.map(({ state, field, message }) => ({ state, ...(message ? { field, message } : {}) })), groups: [...fresh.values()] }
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
