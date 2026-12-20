// When monitoring next needs the alarm. Read by the sites plugin's `scheduleAlarm`, which owns the Db alarm (only one
// plugin may have it): the alarm runs monitoring before the job queue. No imports, so sites/jobs.ts can use it.

/**
 * The earliest uptime check, daily sync, or vulnerability lookup due, as epoch ms; null when none is scheduled. Only sites that are checked at
 * all count: an address, not paused, and checks not off (a daily sync also needs the connector's address).
 */
export function monitorDueAt(sql: SqlStorage): number | null {
  const { checks, syncs, vulns, perf } = sql.exec<{ checks: string | null; syncs: string | null; vulns: string | null; perf: string | null }>(`SELECT
    (SELECT min(m.next_at) FROM mon_checks m JOIN sit_sites s ON s.id = m.site_id
      WHERE m.interval > 0 AND s.status != 'paused' AND s.url IS NOT NULL) AS checks,
    (SELECT min(m.sync_at) FROM mon_checks m JOIN sit_sites s ON s.id = m.site_id
      WHERE s.status != 'paused' AND s.ajax_url IS NOT NULL) AS syncs,
    (SELECT min(next_at) FROM mon_vulns) AS vulns,
    (SELECT min(m.perf_at) FROM mon_checks m JOIN sit_sites s ON s.id = m.site_id
      WHERE m.perf_weekly = 1 AND s.status != 'paused' AND s.url IS NOT NULL) AS perf`).one()
  const times = [checks, syncs, vulns, perf].filter((time): time is string => !!time).map(time => Date.parse(time))
  return times.length ? Math.min(...times) : null
}
