// Client reports (SPEC section 11): a client and a calendar month give a report, worked out once from the data of that
// month and stored whole, so it never changes afterwards (TC-34). Its secret link expires after 90 days and can be
// revoked; an admin can copy it again (user, 2026-12-21). Runs inside the Db Durable Object.
import type { Actor, UpdateKind } from '@/features/sites/contract'
import { canManage, logActivity } from '@/features/sites/store'
import type { PerfStrategy } from '@/features/monitor/contract'
import { enqueueMail, mailEnabled } from '@/features/mail/server'
import { LOCALE } from '@/locale'
import {
  monthPeriod, REPORT_LIMITS, REPORT_LINK_DAYS, REPORT_MESSAGES, REPORT_TOKEN, reportPath,
  type PublicReport, type ReportData, type ReportInput, type ReportPerf, type ReportSite, type ReportStatus, type ReportSummary, type UpdateCounts,
} from './contract'

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()
const UPDATE_ACTIONS: Record<string, UpdateKind> = {
  'Perbarui plugin': 'plugin', 'Perbarui tema': 'theme', 'Perbarui terjemahan': 'translation', 'Perbarui WordPress': 'core', 'Perbarui connector': 'connector',
}
const ACTION_LIST = Object.keys(UPDATE_ACTIONS).map(action => `'${action}'`).join(', ')

/** 32 random bytes as base64url (43 characters), as akuntansi's share links. */
function newToken(): string {
  let text = ''
  for (const byte of crypto.getRandomValues(new Uint8Array(32))) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

type SiteRow = { id: number; name: string; url: string | null }

/** The report's numbers for these sites over [start, end), from what the database holds now. */
function gather(sql: SqlStorage, sites: SiteRow[], period: { start: number; end: number; fromDay: string; toDay: string }): ReportData {
  const from = iso(period.start), to = iso(period.end)
  const ids = sites.map(site => site.id)
  const marks = ids.map(() => '?').join(', ')
  const names = new Map(sites.map(site => [site.id, site.name]))
  let allChecks = 0, allFailures = 0
  const counted: ReportSite[] = sites.map(site => {
    const updates: UpdateCounts = { plugin: 0, theme: 0, translation: 0, core: 0, connector: 0 }
    for (const row of sql.exec<{ action: string; n: number }>(`SELECT action, count(*) AS n FROM sit_activity
      WHERE site_id = ? AND at >= ? AND at < ? AND result = 'berhasil' AND action IN (${ACTION_LIST}) GROUP BY action`, site.id, from, to)) {
      updates[UPDATE_ACTIONS[row.action]!] += row.n
    }
    const days = sql.exec<{ checks: number | null; failures: number | null }>(`SELECT sum(checks) AS checks, sum(failures) AS failures FROM mon_daily
      WHERE site_id = ? AND day >= ? AND day < ?`, site.id, period.fromDay, period.toDay).one()
    const checks = days.checks ?? 0
    allChecks += checks
    allFailures += days.failures ?? 0
    const incidents = sql.exec<{ started_at: string; ended_at: string | null }>(`SELECT started_at, ended_at FROM mon_incidents
      WHERE site_id = ? AND started_at < ? AND (ended_at IS NULL OR ended_at > ?)`, site.id, to, from).toArray()
    const downtime = incidents.reduce((sum, incident) =>
      sum + Math.max(0, Math.min(period.end, incident.ended_at ? Date.parse(incident.ended_at) : period.end) - Math.max(period.start, Date.parse(incident.started_at))), 0)
    const fixed = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mon_fixed WHERE site_id = ? AND fixed_at >= ? AND fixed_at < ?', site.id, from, to).one().n
    const perf = (strategy: PerfStrategy) => sql.exec<ReportPerf>(`SELECT at, score, fcp_ms, lcp_ms, tbt_ms, cls, si_ms FROM mon_performance
      WHERE site_id = ? AND strategy = ? AND score IS NOT NULL AND at < ? ORDER BY at DESC, id DESC LIMIT 1`, site.id, strategy, to).toArray()[0] ?? null
    const backups = sql.exec<{ done: number; last_at: string | null }>(`SELECT count(*) AS done, max(at) AS last_at FROM sit_activity
      WHERE site_id = ? AND at >= ? AND at < ? AND action = 'Backup situs' AND result = 'berhasil'`, site.id, from, to).one()
    return {
      name: site.name, url: site.url, updates, backups,
      uptime: checks ? ((checks - (days.failures ?? 0)) / checks) * 100 : null, checks,
      incidents: incidents.length, downtime_min: Math.round(downtime / 60_000), fixed,
      performance: { mobile: perf('mobile'), desktop: perf('desktop') },
    }
  })

  const limit = REPORT_LIMITS.list
  const updates = sql.exec<{ at: string; site_id: number; action: string; target: string }>(`SELECT at, site_id, action, target FROM sit_activity
    WHERE site_id IN (${marks}) AND at >= ? AND at < ? AND result = 'berhasil' AND action IN (${ACTION_LIST}) ORDER BY at, id LIMIT ?`, ...ids, from, to, limit).toArray()
  const fixed = sql.exec<{ fixed_at: string; site_id: number; name: string; title: string }>(`SELECT fixed_at, site_id, name, title FROM mon_fixed
    WHERE site_id IN (${marks}) AND fixed_at >= ? AND fixed_at < ? ORDER BY fixed_at, id LIMIT ?`, ...ids, from, to, limit).toArray()
  const incidents = sql.exec<{ site_id: number; started_at: string; ended_at: string | null; problem: string }>(`SELECT site_id, started_at, ended_at, problem FROM mon_incidents
    WHERE site_id IN (${marks}) AND started_at < ? AND (ended_at IS NULL OR ended_at > ?) ORDER BY started_at, id LIMIT ?`, ...ids, to, from, limit).toArray()

  const sum = (pick: (site: ReportSite) => number) => counted.reduce((total, site) => total + pick(site), 0)
  const allUpdates = sum(site => Object.values(site.updates).reduce((a, b) => a + b, 0))
  const totals = {
    updates: allUpdates, fixed: sum(site => site.fixed), incidents: sum(site => site.incidents), downtime_min: sum(site => site.downtime_min),
    uptime: allChecks ? ((allChecks - allFailures) / allChecks) * 100 : null, backups: sum(site => site.backups?.done ?? 0),
  }
  return {
    sites: counted,
    totals,
    updates: updates.map(row => ({ at: row.at, site: names.get(row.site_id)!, kind: UPDATE_ACTIONS[row.action]!, target: row.target })),
    fixed: fixed.map(row => ({ at: row.fixed_at, site: names.get(row.site_id)!, name: row.name, title: row.title })),
    incident_list: incidents.map(row => ({ site: names.get(row.site_id)!, started_at: row.started_at, ended_at: row.ended_at, problem: row.problem })),
    more: { updates: totals.updates - updates.length, fixed: totals.fixed - fixed.length, incidents: Math.max(0, totals.incidents - incidents.length) },
  }
}

type ReportRow = Omit<ReportSummary, 'status' | 'sites'> & { data: string }
const SUMMARY_COLUMNS = `id, client_id, client_name, client_email, period_label, period_start, period_end, time_zone, token, expires_at, revoked_at,
  emailed_at, created_by, created_at, data`
const statusOf = (row: Pick<ReportRow, 'revoked_at' | 'expires_at'>, now: number): ReportStatus =>
  row.revoked_at ? 'revoked' : Date.parse(row.expires_at) <= now ? 'expired' : 'active'
const asSummary = ({ data, ...row }: ReportRow, now: number): ReportSummary =>
  ({ ...row, status: statusOf(row, now), sites: (JSON.parse(data) as ReportData).sites.length })

/** Buat laporan. Null for anyone but an admin, or a client that does not exist. */
export function createReport(sql: SqlStorage, actor: Actor, input: ReportInput, now = Date.now()): ReportSummary | { error: string } | null {
  if (!canManage(actor)) return null
  const client = sql.exec<{ name: string; email: string }>('SELECT name, email FROM sit_clients WHERE id = ?', input.client).toArray()[0]
  if (!client) return null
  const month = monthPeriod(input.month, input.time_zone)
  if (month.start > now) return { error: REPORT_MESSAGES.badReport }
  const sites = sql.exec<SiteRow>('SELECT id, name, url FROM sit_sites WHERE client_id = ? ORDER BY name COLLATE NOCASE, id', input.client).toArray()
  if (!sites.length) return { error: REPORT_MESSAGES.noSites }
  // The month that is still running is reported up to now.
  const period = { ...month, end: Math.min(month.end, now) }
  const data = gather(sql, sites, period)
  const { id } = sql.exec<{ id: number }>(`INSERT INTO rep_reports (client_id, client_name, client_email, period_label, period_start, period_end, time_zone,
    note, data, token, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  input.client, client.name, client.email, month.label, iso(period.start), iso(period.end), input.time_zone, input.note, JSON.stringify(data),
  newToken(), iso(now + REPORT_LINK_DAYS * DAY), actor.name, iso(now)).one()
  logActivity(sql, actor, null, 'Buat laporan', 'berhasil', `${client.name} · ${month.label}`)
  return getReport(sql, actor, id, now)
}

export function listReports(sql: SqlStorage, actor: Actor, now = Date.now()): ReportSummary[] {
  if (!canManage(actor)) return []
  return sql.exec<ReportRow>(`SELECT ${SUMMARY_COLUMNS} FROM rep_reports ORDER BY created_at DESC, id DESC`).toArray().map(row => asSummary(row, now))
}

export function getReport(sql: SqlStorage, actor: Actor, id: number, now = Date.now()): ReportSummary | null {
  if (!canManage(actor)) return null
  const row = sql.exec<ReportRow>(`SELECT ${SUMMARY_COLUMNS} FROM rep_reports WHERE id = ?`, id).toArray()[0]
  return row ? asSummary(row, now) : null
}

/** Cabut link: final. The report stays on the Laporan page. */
export function revokeReport(sql: SqlStorage, actor: Actor, id: number, now = Date.now()): ReportSummary | null {
  const report = getReport(sql, actor, id, now)
  if (!report) return null
  if (!report.revoked_at) {
    sql.exec('UPDATE rep_reports SET revoked_at = ? WHERE id = ?', iso(now), id)
    logActivity(sql, actor, null, 'Cabut link laporan', 'berhasil', `${report.client_name} · ${report.period_label}`)
  }
  return getReport(sql, actor, id, now)
}

export function deleteReport(sql: SqlStorage, actor: Actor, id: number): { ok: true } | null {
  const report = getReport(sql, actor, id)
  if (!report) return null
  sql.exec('DELETE FROM rep_reports WHERE id = ?', id)
  logActivity(sql, actor, null, 'Hapus laporan', 'berhasil', `${report.client_name} · ${report.period_label}`)
  return { ok: true }
}

/**
 * Kirim email: the link to the client's current email (the one on the Klien page, else the one the report was made
 * for). The route delivers the outbox afterwards. `origin` is the dashboard's address, for the link.
 */
export function emailReport(sql: SqlStorage, actor: Actor, id: number, origin: string, now = Date.now()): ReportSummary | { error: string } | null {
  const report = getReport(sql, actor, id, now)
  if (!report) return null
  if (report.status !== 'active') return { error: REPORT_MESSAGES.revoked }
  const current = report.client_id === null ? null : sql.exec<{ email: string }>('SELECT email FROM sit_clients WHERE id = ?', report.client_id).toArray()[0]?.email
  const to = (current ?? report.client_email).trim()
  if (!to) return { error: REPORT_MESSAGES.noEmail }
  if (!mailEnabled(sql)) return { error: REPORT_MESSAGES.noMail }
  const link = `${origin}${reportPath(report.token)}`
  const until = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', timeZone: report.time_zone }).format(new Date(report.expires_at))
  enqueueMail(sql, {
    to,
    subject: `Laporan perawatan situs ${report.period_label}`,
    text: [
      `Halo ${report.client_name},`,
      '',
      `Laporan perawatan situs Anda untuk ${report.period_label} sudah siap:`,
      link,
      '',
      `Link ini berlaku sampai ${until}. Laporan bisa dicetak atau disimpan sebagai PDF dari browser.`,
    ].join('\n'),
    ref: `reports:${id}`,
  }, now)
  sql.exec('UPDATE rep_reports SET emailed_at = ? WHERE id = ?', iso(now), id)
  logActivity(sql, actor, null, 'Kirim laporan', 'berhasil', `${report.client_name} · ${report.period_label}`, to)
  return getReport(sql, actor, id, now)
}

/** The report behind a link, or null: a token of another shape, unknown, revoked, or expired (TC-34). No session needed. */
export function publicReport(sql: SqlStorage, token: string, now = Date.now()): PublicReport | null {
  if (!REPORT_TOKEN.test(token)) return null
  const row = sql.exec<PublicReport & { data: string; revoked_at: string | null; expires_at: string }>(`SELECT client_name, period_label, period_start,
    period_end, time_zone, note, created_at, data, revoked_at, expires_at FROM rep_reports WHERE token = ?`, token).toArray()[0]
  if (!row || statusOf(row, now) !== 'active') return null
  const { revoked_at: _revoked, expires_at: _expires, data, ...report } = row
  return { ...report, data: JSON.parse(data) as ReportData }
}
