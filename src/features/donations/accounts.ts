// The signed-in actor (docs/donations/DESIGN.md §2). Runs inside the Durable Object.
//
// Only the team has accounts: donors give as guests and keep their invoice link. Core roles carry the permissions:
// an administrator (Pengelola) runs campaigns, payment accounts and settings; a member (Petugas) works the donation
// queue and confirms transfers. Every operation re-reads the account from SQL: active, not forced to change its
// password.
import type { DomainError } from './contract'

export type Actor = { userId: number; role: 'admin' | 'member'; name: string }

/** The account behind a request, re-read from SQL, or null when it is gone, inactive or must change its password. */
export function actorOf(sql: SqlStorage, userId: number): Actor | null {
  const row = sql.exec<{ id: number; role: 'admin' | 'member'; name: string }>(
    `SELECT id, role, coalesce(nullif(display_name, ''), username) AS name FROM users
     WHERE id = ? AND active = 1 AND must_change_password = 0`, userId).toArray()[0]
  return row ? { userId: row.id, role: row.role, name: row.name } : null
}

export const signedOut: DomainError = { error: 'Silakan login.', status: 403 }
export const adminOnly: DomainError = { error: 'Hanya admin.', status: 403 }

/** The caller when they are an administrator: campaigns, payment accounts and settings are administrator work. */
export function adminActor(sql: SqlStorage, userId: number): Actor | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  return actor.role === 'admin' ? actor : adminOnly
}
