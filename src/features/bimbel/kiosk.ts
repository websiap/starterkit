import { getSetting } from '@/features/settings/read'
import { actorOf, allow, branchOf, reaches, scopeBranch, type Actor } from './access'
import { branchCounts } from './attendance'
import { writeAudit } from './audit'
import { asRecord, conflict, forbidden, invalid, isError, notFound, parseId, text, type BimbelError, type KioskDevice, type KioskLookup, type KioskState } from './contract'
import { windowEnds, tokensFor, windowOf } from './token'

// Kiosk devices (SPEC 8.4): a branch screen with no account, paired once with a code a branch admin enters. The screen
// is known by the hash of a secret in its cookie; the cookie opens only `bimbelKioskState` and nothing else.

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/I/L
const PAIRING_MINUTES = 10
const MAX_PENDING = 100
const SEEN_EVERY_MS = 60_000

/** A fresh 8-character pairing code (no modulo bias: 248 is a multiple of 31). */
function newCode(): string {
  let code = ''
  while (code.length < 8) for (const byte of crypto.getRandomValues(new Uint8Array(16))) if (byte < 248 && code.length < 8) code += CODE_ALPHABET[byte % 31]
  return code
}

/** A code typed in any case, with dashes and spaces ignored. */
export const normalizeCode = (value: string) => value.toUpperCase().replace(/[\s-]/g, '')

/** "Chrome 121 · Windows" from a User-Agent, at most 120 characters: what the admin compares with the screen. */
export function describeAgent(ua: string): string {
  const browser = /Edg\/(\d+)/.exec(ua)?.[1] ? `Edge ${/Edg\/(\d+)/.exec(ua)![1]}` : /OPR\/(\d+)/.exec(ua) ? `Opera ${/OPR\/(\d+)/.exec(ua)![1]}` : /Firefox\/(\d+)/.exec(ua) ? `Firefox ${/Firefox\/(\d+)/.exec(ua)![1]}`
    : /Chrome\/(\d+)/.exec(ua) ? `Chrome ${/Chrome\/(\d+)/.exec(ua)![1]}` : /Version\/(\d+).*Safari/.exec(ua) ? `Safari ${/Version\/(\d+)/.exec(ua)![1]}` : 'Peramban'
  const system = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux|X11/.test(ua) ? 'Linux' : 'sistem tak dikenal'
  return `${browser} · ${system}`.slice(0, 120)
}

const purge = (sql: SqlStorage) => sql.exec('DELETE FROM bimbel_kiosk_pairings WHERE expires_at <= ?', new Date().toISOString())

/** The screen asks for a code: a new pending request for `tokenHash`, or 429 when too many are waiting. */
export function pair(sql: SqlStorage, tokenHash: string, agent: string): { code: string; expiresAt: string } | BimbelError {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) return invalid('Permintaan tidak valid.')
  purge(sql)
  if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_kiosk_pairings').one().n >= MAX_PENDING) return { error: 'Terlalu banyak permintaan pemasangan. Coba lagi beberapa menit lagi.', status: 429 }
  const created = new Date()
  const expiresAt = new Date(created.getTime() + PAIRING_MINUTES * 60_000).toISOString()
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode()
    if (sql.exec('SELECT 1 FROM bimbel_kiosk_pairings WHERE code = ?', code).toArray().length) continue
    sql.exec('INSERT INTO bimbel_kiosk_pairings (token_hash, code, agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', tokenHash, code, agent.slice(0, 120), created.toISOString(), expiresAt)
    return { code, expiresAt }
  }
  return { error: 'Gagal membuat kode. Coba lagi.', status: 429 }
}

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

/** While the admin types a code: the browser and system that asked for it, to compare with the screen. */
export function lookup(sql: SqlStorage, userId: number, code: unknown): KioskLookup | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = typeof code === 'string' ? sql.exec<{ agent: string; created_at: string; expires_at: string }>('SELECT agent, created_at, expires_at FROM bimbel_kiosk_pairings WHERE code = ? AND expires_at > ?', normalizeCode(code), new Date().toISOString()).toArray()[0] : undefined
  return row ? { agent: row.agent, createdAt: row.created_at, expiresAt: row.expires_at } : notFound('Kode')
}

const NO_CODE: BimbelError = { error: 'Kode tidak ditemukan atau sudah kedaluwarsa.', status: 404 }

/** `{ code, branchId, name }`: pairs the screen that showed `code` with a branch. A branch admin pairs only for their own branch. */
export function approve(sql: SqlStorage, userId: number, value: unknown): KioskDevice | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const input = asRecord(value)
  const name = text(input?.name, 60)
  if (!name) return invalid('Beri nama perangkat (misalnya Meja depan).')
  const branchId = actor.role === 'cabang' ? actor.branchId : parseId(input?.branchId)
  if (branchId === null) return invalid('Pilih cabang.')
  if (actor.role === 'cabang' && input?.branchId !== undefined && parseId(input.branchId) !== null && parseId(input.branchId) !== actor.branchId) return forbidden
  purge(sql)
  const request = typeof input?.code === 'string' ? sql.exec<{ token_hash: string }>('SELECT token_hash FROM bimbel_kiosk_pairings WHERE code = ?', normalizeCode(input.code)).toArray()[0] : undefined
  if (!request) return NO_CODE
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  if (scope.branch!.active !== 1) return conflict(`Cabang ${scope.branch!.name} sudah dinonaktifkan.`)
  const id = sql.exec<{ id: number }>('INSERT INTO bimbel_kiosks (branch_id, name, token_hash, approved_by) VALUES (?, ?, ?, ?) RETURNING id', scope.branch!.id, name, request.token_hash, userId).one().id
  sql.exec('DELETE FROM bimbel_kiosk_pairings WHERE token_hash = ?', request.token_hash)
  writeAudit(sql, actor, { action: 'Kiosk dipasangkan', branchId: scope.branch!.id, detail: { kioskId: id, name } })
  return list(sql, userId, null).items.find(item => item.id === id)!
}

type DeviceRow = { id: number; name: string; branch_id: number; branch_name: string; approved: string | null; created_at: string; last_seen_at: string | null; revoked_at: string | null }
const DEVICES = `SELECT k.id, k.name, k.branch_id, b.name AS branch_name, u.username AS approved, k.created_at, k.last_seen_at, k.revoked_at
  FROM bimbel_kiosks k JOIN bimbel_branches b ON b.id = k.branch_id LEFT JOIN users u ON u.id = k.approved_by`
const device = (row: DeviceRow): KioskDevice => ({ id: row.id, name: row.name, branchId: row.branch_id, branchName: row.branch_name, approvedBy: row.approved, createdAt: row.created_at, lastSeenAt: row.last_seen_at, revoked: row.revoked_at !== null })

/** The actor's devices: every branch for the central admin, the own branch for a branch admin. */
export function list(sql: SqlStorage, userId: number, branchId: number | null): { items: KioskDevice[] } | never {
  const actor = actorOf(sql, userId)
  const rows = actor.role === 'pusat'
    ? sql.exec<DeviceRow>(`${DEVICES} ${branchId ? 'WHERE k.branch_id = ?' : ''} ORDER BY k.revoked_at IS NOT NULL, b.name COLLATE NOCASE, k.name`, ...(branchId ? [branchId] : [])).toArray()
    : actor.role === 'cabang' ? sql.exec<DeviceRow>(`${DEVICES} WHERE k.branch_id = ? ORDER BY k.revoked_at IS NOT NULL, k.name`, actor.branchId).toArray() : []
  return { items: rows.map(device) }
}

export function listDevices(sql: SqlStorage, userId: number, branchId: number | null): { items: KioskDevice[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  if (actor.role === 'cabang' && branchId !== null && branchId !== actor.branchId) return notFound('Cabang')
  return list(sql, userId, branchId)
}

export function revoke(sql: SqlStorage, userId: number, id: number): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<{ branch_id: number; name: string; revoked_at: string | null }>('SELECT branch_id, name, revoked_at FROM bimbel_kiosks WHERE id = ?', id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Perangkat')
  if (row.revoked_at === null) {
    sql.exec("UPDATE bimbel_kiosks SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", id)
    writeAudit(sql, actor, { action: 'Kiosk dicabut', branchId: row.branch_id, detail: { kioskId: id, name: row.name } })
  }
  return { ok: true }
}

/**
 * What a screen shows now, from the hash of its cookie. A hash the server does not know writes nothing. A paired
 * screen gets the current token and six-digit code (never the secret) and today's counts, and `last_seen_at` moves at
 * most once a minute.
 */
export async function state(sql: SqlStorage, tokenHash: string): Promise<KioskState> {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) return { status: 'new' }
  const kiosk = sql.exec<{ id: number; name: string; branch_id: number; last_seen_at: string | null }>('SELECT id, name, branch_id, last_seen_at FROM bimbel_kiosks WHERE token_hash = ? AND revoked_at IS NULL', tokenHash).toArray()[0]
  if (!kiosk) {
    const pending = sql.exec<{ code: string; expires_at: string }>('SELECT code, expires_at FROM bimbel_kiosk_pairings WHERE token_hash = ? AND expires_at > ?', tokenHash, new Date().toISOString()).toArray()[0]
    return pending ? { status: 'pending', code: pending.code, expiresAt: pending.expires_at } : { status: 'new' }
  }
  const branch = branchOf(sql, kiosk.branch_id)!
  if (branch.active !== 1) return { status: 'branch_inactive' }
  const secret = sql.exec<{ qr_secret: string }>('SELECT qr_secret FROM bimbel_branches WHERE id = ?', branch.id).one().qr_secret
  const seconds = getSetting(sql, 'bimbel.qrWindowSeconds')
  const now = Date.now()
  const { token, code } = await tokensFor(secret, branch.id, windowOf(now, seconds))
  if (!kiosk.last_seen_at || now - new Date(kiosk.last_seen_at).getTime() >= SEEN_EVERY_MS) {
    sql.exec('UPDATE bimbel_kiosks SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL', new Date(now).toISOString(), kiosk.id)
  }
  const counts = branchCounts(sql, branch.id)
  return { status: 'paired', device: kiosk.name, branch: branch.name, branchId: branch.id, token, code, windowEndsAt: windowEnds(now, seconds), today: counts.date, counts: { scheduled: counts.scheduled, arrived: counts.arrived, left: counts.left } }
}

/** `Ganti rahasia QR`: every screen shows a new token at once and old tokens stop working. Central admin only. */
export function rotateSecret(sql: SqlStorage, userId: number, branchId: number): { ok: true } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const branch = branchOf(sql, branchId)
  if (!branch) return notFound('Cabang')
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  sql.exec('UPDATE bimbel_branches SET qr_secret = ? WHERE id = ?', Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''), branchId)
  writeAudit(sql, actor, { action: 'Rahasia QR diganti', branchId, detail: { branch: branch.name } })
  return { ok: true }
}
