// When the next scheduled backup is due, for the sites plugin's `scheduleAlarm` (src/features/sites/jobs.ts). Imports
// nothing, so the queue can ask without a cycle.

/** The earliest `next_at` of a backup schedule (partial index `bak_sites_next`), as epoch ms; null when none is set. */
export function backupDueAt(sql: SqlStorage): number | null {
  const at = sql.exec<{ at: string | null }>('SELECT min(next_at) AS at FROM bak_sites WHERE next_at IS NOT NULL').one().at
  return at ? Date.parse(at) : null
}
