// SQL of the Analytics plugin: per-account usage snapshot (Workers, Durable Objects, R2, AI, Vectorize).
// Runs only inside the Durable Object; every function is synchronous.
import type { Perm } from '@/features/cf/contract'
import { maxQuotaShare, type AnalyticsPage, type UsageReport } from './contract'

export const MIGRATION = `CREATE TABLE cfanalytics_usage (
    account_id TEXT PRIMARY KEY REFERENCES cf_accounts(account_id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    month_start TEXT NOT NULL,
    max_share REAL NOT NULL DEFAULT 0,
    worker_requests INTEGER NOT NULL DEFAULT 0,
    worker_errors INTEGER NOT NULL DEFAULT 0,
    do_requests INTEGER NOT NULL DEFAULT 0,
    do_bytes INTEGER NOT NULL DEFAULT 0,
    r2_bytes INTEGER NOT NULL DEFAULT 0,
    ai_neurons INTEGER NOT NULL DEFAULT 0,
    report_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );`

const accountExists = (sql: SqlStorage, accountId: string) =>
  sql.exec('SELECT 1 FROM cf_accounts WHERE account_id = ?', accountId).toArray().length > 0

/** Stores or replaces an account's usage snapshot. Skipped when the account was deleted meanwhile. */
export function replaceUsage(sql: SqlStorage, accountId: string, report: UsageReport, fetchedAt = new Date().toISOString()) {
  if (!accountExists(sql, accountId)) return null
  const maxShare = maxQuotaShare(report)
  sql.exec(
    `INSERT INTO cfanalytics_usage (
      account_id, day, month_start, max_share, worker_requests, worker_errors, do_requests, do_bytes, r2_bytes, ai_neurons, report_json, fetched_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      day = excluded.day,
      month_start = excluded.month_start,
      max_share = excluded.max_share,
      worker_requests = excluded.worker_requests,
      worker_errors = excluded.worker_errors,
      do_requests = excluded.do_requests,
      do_bytes = excluded.do_bytes,
      r2_bytes = excluded.r2_bytes,
      ai_neurons = excluded.ai_neurons,
      report_json = excluded.report_json,
      fetched_at = excluded.fetched_at`,
    accountId,
    report.day,
    report.monthStart,
    maxShare,
    report.daily.workerRequests,
    report.daily.workerErrors,
    report.daily.doRequests,
    report.stored.doBytes,
    report.stored.r2Bytes,
    report.daily.aiNeurons,
    JSON.stringify(report),
    fetchedAt,
  )
  return { fetched_at: fetchedAt, max_share: maxShare }
}

/** One account with its permissions, for live refresh guards. */
export function accountOf(sql: SqlStorage, accountId: string) {
  return sql.exec<{ account_id: string; name: string; perms: string; token_id: number }>(
    'SELECT account_id, name, perms, token_id FROM cf_accounts WHERE account_id = ?',
    accountId,
  ).toArray()[0] ?? null
}

/** Every account with its latest usage snapshot, sorted by highest quota usage first. */
export function listAnalytics(sql: SqlStorage): AnalyticsPage {
  const rows = sql.exec<{
    account_id: string
    name: string
    token_id: number
    perms: string
    status: string
    synced_at: string | null
    fetched_at: string | null
    max_share: number | null
    report_json: string | null
  }>(
    `SELECT a.account_id, a.name, a.token_id, a.perms, t.status, a.synced_at,
       u.fetched_at, u.max_share, u.report_json
     FROM cf_accounts a
     JOIN cf_tokens t ON t.id = a.token_id
     LEFT JOIN cfanalytics_usage u ON u.account_id = a.account_id
     ORDER BY coalesce(u.max_share, -1) DESC, a.name COLLATE NOCASE`,
  ).toArray()

  const accounts = rows.map(({ perms, status, report_json, max_share: _stored, ...a }) => {
    const p = JSON.parse(perms) as Perm[]
    const report = report_json ? (JSON.parse(report_json) as UsageReport) : null
    // Recompute from report so quota-formula updates apply immediately to already-stored snapshots.
    const max_share = report ? maxQuotaShare(report) : 0
    return {
      ...a,
      canRead: status === 'ok' && p.includes('analytics'),
      max_share,
      report,
    }
  })
  accounts.sort((a, b) => (b.report ? b.max_share : -1) - (a.report ? a.max_share : -1) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  return { accounts }
}
