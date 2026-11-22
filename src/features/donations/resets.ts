// The CS/administrator password reset (docs/donations/DESIGN.md §2). A member asks CS; CS confirms the identity
// through the number on file — a call or message to it, never only knowledge of the number — and records the request
// with how it was confirmed. An administrator then sets a temporary password, which forces a change at next login
// (`must_change_password`), and every session of the member is revoked. The request row is the audit: who asked, who
// completed, when. Runs inside the Durable Object.
import { hashPassword, validPassword } from '@/features/auth/server'
import type { DomainError, ResetRequest } from './contract'
import { actorOf, canOperate, signedOut, adminOnly } from './accounts'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const missing: DomainError = { error: 'Permintaan reset tidak ditemukan.', status: 404 }

/**
 * The review hold (DESIGN §2): a member with fundraiser balance or open payouts needs administrator review before a
 * reset, because numbers are recycled by operators. The fundraiser ledger arrives with phase 6; until then the hold is
 * empty and the flow already routes every reset through an administrator.
 */
const holdOf = (_sql: SqlStorage, _partyId: number | null): DomainError | null => null

const OPEN = `(
  SELECT donations_reset_requests.id, donations_reset_requests.user_id, donations_reset_requests.note,
    donations_reset_requests.requested_at, coalesce(nullif(requester_party.name, ''), nullif(requester.display_name, ''), requester.username) AS requested_by,
    coalesce(donations_parties.name, nullif(target.display_name, ''), target.username) AS name,
    coalesce(donations_parties.whatsapp, target.username) AS whatsapp
  FROM donations_reset_requests
  JOIN users AS target ON target.id = donations_reset_requests.user_id
  LEFT JOIN users AS requester ON requester.id = donations_reset_requests.requested_by
  LEFT JOIN donations_parties AS requester_party ON requester_party.user_id = donations_reset_requests.requested_by
  LEFT JOIN donations_parties ON donations_parties.user_id = donations_reset_requests.user_id
  WHERE donations_reset_requests.status = 'requested' AND donations_reset_requests.user_id IS NOT NULL
) AS open_resets`

/** The open requests, oldest first, for the administrator who completes them. */
export function listResets(sql: SqlStorage, userId: number): ResetRequest[] | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  if (actor.role !== 'admin') return adminOnly
  return sql.exec<{ id: number; user_id: number; name: string; whatsapp: string | null; note: string; requested_at: number; requested_by: string }>(
    `SELECT id, user_id, name, whatsapp, note, requested_at, coalesce(requested_by, '') AS requested_by FROM ${OPEN} ORDER BY requested_at, id`)
    .toArray().map(row => ({ id: row.id, userId: row.user_id, name: row.name, whatsapp: row.whatsapp, note: row.note, requestedAt: row.requested_at, requestedBy: row.requested_by }))
}

/**
 * CS (or an administrator) records that a member asked for a reset and how the identity was confirmed. Only member
 * accounts are reset this way (administrators use each other on the starter's users page); the account must be active.
 */
export function requestReset(storage: Storage, userId: number, targetId: number, note: string): { success: true } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    if (!canOperate(actor)) return { error: 'Hanya CS atau admin.', status: 403 }
    const target = sql.exec<{ role: string; active: number; party_id: number | null }>(
      `SELECT users.role, users.active, donations_parties.id AS party_id FROM users
       LEFT JOIN donations_parties ON donations_parties.user_id = users.id WHERE users.id = ?`, targetId).toArray()[0]
    if (!target) return { error: 'Anggota tidak ditemukan.', status: 404 }
    if (target.role !== 'member') return { error: 'Kata sandi admin diganti lewat halaman Pengguna.', status: 409 }
    if (!target.active) return { error: 'Akun ini nonaktif.', status: 409 }
    if (sql.exec(`SELECT 1 FROM donations_reset_requests WHERE user_id = ? AND status = 'requested'`, targetId).toArray().length) {
      return { error: 'Sudah ada permintaan reset yang menunggu untuk anggota ini.', status: 409 }
    }
    const held = holdOf(sql, target.party_id)
    if (held) return held
    sql.exec(`INSERT INTO donations_reset_requests (user_id, note, requested_by, requested_at) VALUES (?, ?, ?, ?)`,
      targetId, note, userId, Date.now())
    return { success: true }
  })
}

/**
 * The administrator sets the temporary password (what the starter's users page does, plus the audit link to the
 * request): forced change at next login, every session revoked, the password returned once to hand over through the
 * confirmed channel — never stored in plaintext or logged.
 */
export async function completeReset(storage: Storage, pepper: string, userId: number, id: number, password: unknown): Promise<{ temporary: string } | DomainError> {
  if (!validPassword(password)) return { error: `Kata sandi sementara harus 12–128 karakter.`, status: 400 }
  const hash = await hashPassword(password as string, pepper)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    if (actor.role !== 'admin') return adminOnly
    const row = sql.exec<{ user_id: number | null; status: string; role: string; active: number }>(
      `SELECT donations_reset_requests.user_id, donations_reset_requests.status, users.role, users.active
       FROM donations_reset_requests LEFT JOIN users ON users.id = donations_reset_requests.user_id
       WHERE donations_reset_requests.id = ?`, id).toArray()[0]
    if (!row || row.status !== 'requested') return missing
    if (!row.user_id || row.role !== 'member' || row.active !== 1) {
      sql.exec("UPDATE donations_reset_requests SET status = 'cancelled', completed_at = ?, completed_by = ? WHERE id = ?", Date.now(), actor.userId, id)
      return { error: 'Akunnya sudah tidak ada atau nonaktif. Permintaan dibatalkan.', status: 409 }
    }
    const now = Date.now()
    sql.exec('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hash, row.user_id)
    sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', row.user_id)
    sql.exec("UPDATE donations_reset_requests SET status = 'completed', completed_at = ?, completed_by = ? WHERE id = ?", now, actor.userId, id)
    return { temporary: password as string }
  })
}

/** Cancels an open request: an administrator, or the CS who asked for it. */
export function cancelReset(storage: Storage, userId: number, id: number): { success: true } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    if (!canOperate(actor)) return { error: 'Hanya CS atau admin.', status: 403 }
    const row = sql.exec<{ status: string; requested_by: number | null }>(
      'SELECT status, requested_by FROM donations_reset_requests WHERE id = ?', id).toArray()[0]
    if (!row || row.status !== 'requested') return missing
    if (actor.role !== 'admin' && row.requested_by !== actor.userId) return { error: 'Hanya yang mengajukan atau admin yang membatalkan.', status: 403 }
    sql.exec("UPDATE donations_reset_requests SET status = 'cancelled', completed_at = ?, completed_by = ? WHERE id = ?", Date.now(), actor.userId, id)
    return { success: true }
  })
}
