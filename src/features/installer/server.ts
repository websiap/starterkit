import type { Installation, InstallationRecord } from './contract'

// Runs inside the Db Durable Object. A member's installations are filtered by owner, so one that belongs to someone
// else behaves exactly like a missing one.

const COLUMNS = 'id, account_id, account_name, worker_name, usecase, version, host, created_at, updated_at'

/**
 * Records an install or an upgrade. One record per Worker (account and name): an existing one is updated and moves to
 * `userId`, since whoever holds a token for the account is the one who manages the app now.
 */
export function recordInstallation(sql: SqlStorage, userId: number, record: InstallationRecord): Installation {
  return sql.exec<Installation>(`INSERT INTO installer_installations (user_id, account_id, account_name, worker_name, usecase, version, host)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (account_id, worker_name) DO UPDATE SET user_id = excluded.user_id, account_name = excluded.account_name,
      usecase = excluded.usecase, version = excluded.version, host = excluded.host, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    RETURNING ${COLUMNS}`,
  userId, record.accountId, record.accountName, record.workerName, record.usecase, record.version, record.host).one()
}

export function listInstallations(sql: SqlStorage, userId: number): Installation[] {
  return sql.exec<Installation>(`SELECT ${COLUMNS} FROM installer_installations WHERE user_id = ? ORDER BY updated_at DESC, id DESC`, userId).toArray()
}

/** Removes the record only; the app keeps running in the member's account. */
export function forgetInstallation(sql: SqlStorage, userId: number, id: number): boolean {
  return sql.exec('DELETE FROM installer_installations WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length !== 0
}
