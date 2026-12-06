import type { AdminInstallation, AppInput, AppSettings, Installation, InstallationRecord, InstallationsSummary, Vault } from './contract'

// Runs inside the Db Durable Object. A member's installations are filtered by owner, so one that belongs to someone
// else behaves exactly like a missing one.

const COLUMNS = 'id, account_id, account_name, worker_name, usecase, version, host, custom_domain, created_at, updated_at'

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

/** Keeps the displayed hostname while it is still attached, otherwise uses the first verified hostname. */
export function setCustomDomain(sql: SqlStorage, userId: number, accountId: string, workerName: string, domains: string[]): Pick<Installation, 'custom_domain'> | null {
  const row = sql.exec<Pick<Installation, 'id' | 'custom_domain'>>('SELECT id, custom_domain FROM installer_installations WHERE user_id = ? AND account_id = ? AND worker_name = ?', userId, accountId, workerName).toArray()[0]
  if (!row) return null
  const custom_domain = row.custom_domain && domains.includes(row.custom_domain) ? row.custom_domain : domains[0] ?? null
  if (custom_domain !== row.custom_domain) sql.exec('UPDATE installer_installations SET custom_domain = ? WHERE id = ?', custom_domain, row.id)
  return { custom_domain }
}

/** Removes the record only; the app keeps running in the member's account. */
export function forgetInstallation(sql: SqlStorage, userId: number, id: number): boolean {
  return sql.exec('DELETE FROM installer_installations WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length !== 0
}

// Releases as an admin manages them: one installer_apps row per usecase an admin has saved, and release notes per
// version. Usecases and versions themselves come from the RELEASES bucket (releases.ts).

type AppRow = Omit<AppSettings, 'visible' | 'featured' | 'follow_latest'> & { visible: number; featured: number; follow_latest: number }
const APP_COLUMNS = 'usecase, visible, offered_version, follow_latest, title, description, sort, featured, icon, category, screenshot_key, updated_at'
const toApp = (row: AppRow): AppSettings => ({ ...row, visible: row.visible === 1, featured: row.featured === 1, follow_latest: row.follow_latest === 1 })

/** Every saved app, including hidden ones. */
export function listApps(sql: SqlStorage): AppSettings[] {
  return sql.exec<AppRow>(`SELECT ${APP_COLUMNS} FROM installer_apps`).toArray().map(toApp)
}

export function getApp(sql: SqlStorage, usecase: string): AppSettings | null {
  const row = sql.exec<AppRow>(`SELECT ${APP_COLUMNS} FROM installer_apps WHERE usecase = ?`, usecase).toArray()[0]
  return row ? toApp(row) : null
}

/** Creates or updates the admin's choices for `usecase`. The route validated the version selection. */
export function saveApp(sql: SqlStorage, usecase: string, input: AppInput): AppSettings {
  return toApp(sql.exec<AppRow>(`INSERT INTO installer_apps (usecase, visible, offered_version, follow_latest, title, description, sort, featured, icon, category)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (usecase) DO UPDATE SET visible = excluded.visible, offered_version = excluded.offered_version, follow_latest = excluded.follow_latest,
      title = excluded.title, description = excluded.description, sort = excluded.sort, featured = excluded.featured, icon = excluded.icon, category = excluded.category,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    RETURNING ${APP_COLUMNS}`,
  usecase, Number(input.visible), input.offered_version, Number(input.follow_latest), input.title, input.description, input.sort, Number(input.featured), input.icon, input.category).one())
}

/**
 * Points `usecase` at a new screenshot (or none), saving a hidden row first when the app has none. Returns the key it
 * replaced, for the route to delete from the bucket.
 */
export function setScreenshot(sql: SqlStorage, usecase: string, key: string | null): string | null {
  const old = sql.exec<{ screenshot_key: string | null }>('SELECT screenshot_key FROM installer_apps WHERE usecase = ?', usecase).toArray()[0]?.screenshot_key ?? null
  sql.exec(`INSERT INTO installer_apps (usecase, screenshot_key) VALUES (?, ?)
    ON CONFLICT (usecase) DO UPDATE SET screenshot_key = excluded.screenshot_key, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, usecase, key)
  return old
}

/** Release notes by usecase, then version. */
export function allNotes(sql: SqlStorage): Record<string, Record<string, string>> {
  const notes: Record<string, Record<string, string>> = {}
  for (const row of sql.exec<{ usecase: string; version: string; notes: string }>('SELECT usecase, version, notes FROM installer_release_notes').toArray()) {
    (notes[row.usecase] ??= {})[row.version] = row.notes
  }
  return notes
}

/** Sets the notes of one version; empty notes remove them. */
export function saveNotes(sql: SqlStorage, usecase: string, version: string, notes: string) {
  if (!notes) sql.exec('DELETE FROM installer_release_notes WHERE usecase = ? AND version = ?', usecase, version)
  else sql.exec(`INSERT INTO installer_release_notes (usecase, version, notes) VALUES (?, ?, ?)
    ON CONFLICT (usecase, version) DO UPDATE SET notes = excluded.notes, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, usecase, version, notes)
}

/** Every member's installations for the admin, newest first, with how many run each usecase and version. */
export function allInstallations(sql: SqlStorage, limit: number): { installations: AdminInstallation[]; summary: InstallationsSummary } {
  const installations = sql.exec<AdminInstallation>(`SELECT ${COLUMNS.split(', ').map(column => `i.${column}`).join(', ')}, users.username
    FROM installer_installations i JOIN users ON users.id = i.user_id ORDER BY i.updated_at DESC, i.id DESC LIMIT ?`, limit).toArray()
  const summary = sql.exec<InstallationsSummary[number]>(`SELECT usecase, version, COUNT(*) AS count FROM installer_installations
    GROUP BY usecase, version ORDER BY usecase, version`).toArray()
  return { installations, summary }
}

/** The member's token vault, or null. */
export function getVault(sql: SqlStorage, userId: number): Vault | null {
  return sql.exec<Vault>('SELECT salt, iterations, data, version FROM installer_vaults WHERE user_id = ?', userId).toArray()[0] ?? null
}

/**
 * Replaces the member's vault when `input.version` is the one stored (0 when there is none); otherwise returns
 * `conflict` with what is stored, for the page to merge and write again.
 */
export function putVault(sql: SqlStorage, userId: number, input: Vault): { vault: Vault } | { conflict: Vault | null } {
  const current = getVault(sql, userId)
  if ((current?.version ?? 0) !== input.version) return { conflict: current }
  const vault = { salt: input.salt, iterations: input.iterations, data: input.data, version: input.version + 1 }
  sql.exec(`INSERT INTO installer_vaults (user_id, salt, iterations, data, version) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET salt = excluded.salt, iterations = excluded.iterations, data = excluded.data,
      version = excluded.version, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, userId, vault.salt, vault.iterations, vault.data, vault.version)
  return { vault }
}

/** Removes the member's vault (a forgotten passphrase). */
export function deleteVault(sql: SqlStorage, userId: number): boolean {
  return sql.exec('DELETE FROM installer_vaults WHERE user_id = ? RETURNING user_id', userId).toArray().length !== 0
}
