// Scheduled updates (SPEC section 10): the schedules, their runs, and the report of how a run ended. Runs inside the Db
// Durable Object, from the alarm (`runAlarm` in server.ts) and the RPC methods of plugin.ts.
//
// A schedule runs once at its time: `runSchedules` queues the run's jobs and moves `next_run_at` on in the same write,
// with no `await` between. Its jobs are the `update` jobs of the Pembaruan page, so the home page checks and the stop
// rule of SPEC section 7 apply, and nothing is retried.
import { raiseAlert } from '@/features/alerts/server'
import {
  nextRun, SCHEDULE_GRACE_MS, scheduledUpdates, scheduleTime, SITE_MESSAGES, updateTarget,
  type Actor, type Ignore, type Schedule, type ScheduleInput, type UpdateItem,
} from './contract'
import { pendingJob, scheduleAlarm } from './jobs'
import { canManage, ignoresOfSites, logActivity, queueUpdates, storedSnapshot, type UpdatePayload } from './store'

const iso = (ms: number) => new Date(ms).toISOString()

type ScheduleRow = Omit<Schedule, 'plugins' | 'themes' | 'core' | 'enabled'> & { plugins: number; themes: number; core: number; enabled: number }
const asSchedule = (row: ScheduleRow): Schedule => ({ ...row, plugins: !!row.plugins, themes: !!row.themes, core: !!row.core, enabled: !!row.enabled })
// `sites`: the sites the schedule covers now, one for a site, and for a tag those that carry it.
const SCHEDULE_SELECT = `SELECT sc.id, sc.name, sc.site_id AS site, s.name AS site_name, sc.tag, sc.weekday, sc.hour, sc.time_zone,
    sc.plugins, sc.themes, sc.core, sc.enabled, sc.next_run_at AS next_at, sc.last_run_at, sc.last_batch, sc.last_note,
    CASE WHEN sc.site_id IS NOT NULL THEN 1
      ELSE (SELECT count(*) FROM sit_site_tags st JOIN sit_tags t ON t.id = st.tag_id WHERE t.name = sc.tag) END AS sites
  FROM sit_schedules sc LEFT JOIN sit_sites s ON s.id = sc.site_id`
const findSchedule = (sql: SqlStorage, id: number) => sql.exec<ScheduleRow>(`${SCHEDULE_SELECT} WHERE sc.id = ?`, id).toArray().map(asSchedule)[0] ?? null

/** Every schedule, by name. */
export function listSchedules(sql: SqlStorage, actor: Actor): Schedule[] {
  if (!canManage(actor)) return []
  return sql.exec<ScheduleRow>(`${SCHEDULE_SELECT} ORDER BY sc.name COLLATE NOCASE, sc.id`).toArray().map(asSchedule)
}

/** What the log says about a schedule: whom it covers, and when it runs. */
const describe = (input: ScheduleInput, siteName: string | null) => `${siteName !== null ? `Situs ${siteName}` : `Tag ${input.tag}`}, ${scheduleTime(input)}`

/** A site a schedule points at: its name, or null when there is none. */
const siteNamed = (sql: SqlStorage, id: number | null) =>
  id === null ? null : sql.exec<{ name: string }>('SELECT name FROM sit_sites WHERE id = ?', id).toArray()[0]?.name ?? null

/** Tambah jadwal. Null for anyone but an admin; an error when the site it points at does not exist. */
export function createSchedule(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, input: ScheduleInput, now = Date.now()): Schedule | { error: string } | null {
  if (!canManage(actor)) return null
  const siteName = siteNamed(sql, input.site)
  if (input.site !== null && siteName === null) return { error: SITE_MESSAGES.notFound }
  const id = sql.exec<{ id: number }>(`INSERT INTO sit_schedules (name, site_id, tag, weekday, hour, time_zone, plugins, themes, core, enabled, next_run_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  input.name, input.site, input.tag, input.weekday, input.hour, input.time_zone, +input.plugins, +input.themes, +input.core, +input.enabled,
  iso(nextRun(now, input.weekday, input.hour, input.time_zone))).one().id
  logActivity(sql, actor, null, 'Tambah jadwal', 'berhasil', input.name, describe(input, siteName))
  scheduleAlarm(sql, storage)
  return findSchedule(sql, id)
}

/**
 * Ubah jadwal: every field is given again. The next run is found again from now when the time changes or the schedule is
 * switched on, and kept otherwise. Null for anyone but an admin, or when the schedule is gone.
 */
export function changeSchedule(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, id: number, input: ScheduleInput, now = Date.now()): Schedule | { error: string } | null {
  if (!canManage(actor)) return null
  const before = findSchedule(sql, id)
  if (!before) return null
  const siteName = siteNamed(sql, input.site)
  if (input.site !== null && siteName === null) return { error: SITE_MESSAGES.notFound }
  const retimed = before.weekday !== input.weekday || before.hour !== input.hour || before.time_zone !== input.time_zone || (!before.enabled && input.enabled)
  sql.exec(`UPDATE sit_schedules SET name = ?, site_id = ?, tag = ?, weekday = ?, hour = ?, time_zone = ?, plugins = ?, themes = ?, core = ?, enabled = ?, next_run_at = ? WHERE id = ?`,
    input.name, input.site, input.tag, input.weekday, input.hour, input.time_zone, +input.plugins, +input.themes, +input.core, +input.enabled,
    retimed ? iso(nextRun(now, input.weekday, input.hour, input.time_zone)) : before.next_at, id)
  logActivity(sql, actor, null, 'Ubah jadwal', 'berhasil', input.name,
    [describe(input, siteName), before.enabled !== input.enabled && (input.enabled ? 'Dilanjutkan.' : 'Dijeda.')].filter(Boolean).join('. '))
  scheduleAlarm(sql, storage)
  return findSchedule(sql, id)
}

/** Hapus jadwal. Updates it already queued go on. Null for anyone but an admin, or when it is gone. */
export function removeSchedule(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, id: number): { removed: true } | null {
  if (!canManage(actor)) return null
  const schedule = findSchedule(sql, id)
  if (!schedule) return null
  sql.exec('DELETE FROM sit_schedules WHERE id = ?', id)
  logActivity(sql, actor, null, 'Hapus jadwal', 'berhasil', schedule.name, describe(schedule, schedule.site_name))
  scheduleAlarm(sql, storage)
  return { removed: true }
}

/** The sites a schedule covers: the one, or those that carry its tag. */
function targetSites(sql: SqlStorage, schedule: Schedule): number[] {
  if (schedule.site !== null) return [schedule.site]
  return sql.exec<{ site_id: number }>(`SELECT st.site_id FROM sit_site_tags st JOIN sit_tags t ON t.id = st.tag_id WHERE t.name = ? ORDER BY st.site_id`, schedule.tag).toArray()
    .map(row => row.site_id)
}

const SCHEDULE_FAILED = 'Dijeda: terjadi galat saat menjalankannya. Nyalakan lagi untuk mencoba kembali.'

/**
 * The alarm's schedules part: every schedule whose time has come queues its updates, then looks for its next time
 * (TC-28). A run more than `SCHEDULE_GRACE_MS` late is not made: the alarm that should have started it did not, and an
 * update at an hour nobody chose is worse than a missed one, so it is logged, reported, and the schedule goes on. Runs
 * inside one write.
 */
export function runSchedules(sql: SqlStorage, storage: DurableObjectStorage, now = Date.now()) {
  const due = sql.exec<ScheduleRow>(`${SCHEDULE_SELECT} WHERE sc.enabled = 1 AND sc.next_run_at <= ? ORDER BY sc.next_run_at, sc.id`, iso(now)).toArray().map(asSchedule)
  const ignores = due.length ? ignoresOfSites(sql) : () => []
  for (const schedule of due) {
    try {
      runSchedule(sql, storage, schedule, ignores, now)
    } catch (error) {
      // Left due, the alarm would come back for it at once, for ever: a schedule that cannot run is paused, and says so.
      console.error(`sites: schedule ${schedule.id} could not run`, error)
      const by = { name: `Jadwal ${schedule.name}` }
      sql.exec('UPDATE sit_schedules SET enabled = 0, last_run_at = ?, last_batch = NULL, last_note = ?, awaiting = NULL WHERE id = ?', iso(now), SCHEDULE_FAILED, schedule.id)
      logActivity(sql, by, null, 'Lewati jadwal', 'gagal', schedule.name, SCHEDULE_FAILED)
      raiseAlert(sql, { kind: 'schedule', schedule: schedule.name, outcome: 'dijeda', detail: SCHEDULE_FAILED }, now)
    }
  }
}

/** One due schedule: queues its updates (or skips the run, when it is late) and moves its time on. */
function runSchedule(sql: SqlStorage, storage: DurableObjectStorage, schedule: Schedule, ignores: (siteId: number) => Ignore[], now: number) {
  const by = { id: null, name: `Jadwal ${schedule.name}` }
  const next = iso(nextRun(now, schedule.weekday, schedule.hour, schedule.time_zone))
  if (now - Date.parse(schedule.next_at) > SCHEDULE_GRACE_MS) {
    const note = 'Terlewat: dashboard terlambat lebih dari 2 jam dari waktunya.'
    sql.exec('UPDATE sit_schedules SET next_run_at = ?, last_run_at = ?, last_batch = NULL, last_note = ? WHERE id = ?', next, iso(now), note, schedule.id)
    logActivity(sql, by, null, 'Lewati jadwal', 'dilewati', schedule.name, note)
    raiseAlert(sql, { kind: 'schedule', schedule: schedule.name, outcome: 'terlewat', detail: `${note} Pembaruannya tidak dijalankan; jadwal berikutnya tetap berjalan.` }, now)
    return
  }
  const items: UpdateItem[] = []
  for (const siteId of targetSites(sql, schedule)) {
    const snapshot = storedSnapshot(sql, siteId)?.snapshot
    if (snapshot) items.push(...scheduledUpdates(snapshot, ignores(siteId), schedule).map(update => ({ site: siteId, kind: update.kind, file: update.file })))
  }
  const batch = crypto.randomUUID()
  const queued = items.length ? queueUpdates(sql, storage, by, batch, items) : { queued: 0, sites: 0 }
  const note = queued.queued ? `${queued.queued} pembaruan di ${queued.sites} situs.` : 'Tidak ada pembaruan yang perlu dijalankan.'
  // `awaiting` is the batch whose result `reportRuns` still has to tell.
  const ran = queued.queued ? batch : null
  sql.exec('UPDATE sit_schedules SET next_run_at = ?, last_run_at = ?, last_batch = ?, last_note = ?, awaiting = ? WHERE id = ?', next, iso(now), ran, note, ran, schedule.id)
  logActivity(sql, by, null, 'Jalankan jadwal', 'berhasil', schedule.name, note)
}

/** How many failures a report lists; the rest are counted. */
const REPORT_LINES = 5
type JobRow = { site_id: number; site_name: string; status: string; payload: string; result: string | null }

/**
 * The report (SPEC section 10): a run whose jobs are all over raises one alert with how it went. Looked for at the end
 * of every alarm, so each way a job ends (done, cancelled by the stop rule, a claim gone stale, a paused site) needs no
 * hook of its own. A run with nothing left (its sites were removed) says nothing. Runs inside one write.
 */
export function reportRuns(sql: SqlStorage, storage: DurableObjectStorage, now = Date.now()) {
  const waiting = sql.exec<{ id: number; name: string; awaiting: string }>('SELECT id, name, awaiting FROM sit_schedules WHERE awaiting IS NOT NULL').toArray()
  let raised = false
  for (const schedule of waiting) {
    const jobs = sql.exec<JobRow>(`SELECT j.site_id, s.name AS site_name, j.status, j.payload, j.result FROM sit_jobs j JOIN sit_sites s ON s.id = j.site_id
      WHERE j.batch_id = ? AND j.kind = 'update' ORDER BY j.id`, schedule.awaiting).toArray()
    // A change that ended `unknown` is decided by the sync that follows it: wait for that sync when it is on its way.
    if (jobs.some(job => job.status === 'queued' || job.status === 'running' || (job.status === 'unknown' && pendingJob(sql, job.site_id, 'sync')))) continue
    sql.exec('UPDATE sit_schedules SET awaiting = NULL WHERE id = ?', schedule.id)
    if (!jobs.length) continue
    const outcomes = jobs.map(job => ({ job, result: JSON.parse(job.result ?? '{}') as { error?: string; cancelled?: true } }))
    const done = outcomes.filter(({ job }) => job.status === 'done').length
    const unknown = outcomes.filter(({ job }) => job.status === 'unknown').length
    const cancelled = outcomes.filter(({ job, result }) => job.status === 'failed' && result.cancelled).length
    const failed = jobs.length - done - unknown - cancelled
    const counts = [`${done} berhasil`, failed && `${failed} gagal`, cancelled && `${cancelled} dibatalkan`, unknown && `${unknown} belum pasti`].filter(Boolean).join(', ')
    const problems = outcomes.filter(({ job }) => job.status !== 'done').map(({ job, result }) =>
      `• ${job.site_name}: ${updateTarget(JSON.parse(job.payload) as UpdatePayload)}: ${result.error ?? 'Sinkronisasi berikutnya memastikan hasilnya.'}`)
    const lines = [`${counts} di ${new Set(jobs.map(job => job.site_id)).size} situs.`, ...problems.slice(0, REPORT_LINES),
      ...problems.length > REPORT_LINES ? [`…dan ${problems.length - REPORT_LINES} lainnya (lihat Pembaruan).`] : []]
    raiseAlert(sql, { kind: 'schedule', schedule: schedule.name, outcome: problems.length ? 'selesai dengan masalah' : 'selesai', detail: lines.join('\n') }, now)
    raised = true
  }
  // An alert waits for the alarm to be sent: the next one is now.
  if (raised) scheduleAlarm(sql, storage)
}
