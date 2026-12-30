// Recurring starts of a workflow. Managed by admins and builders for workflows they may open; the runs start as whoever
// saved the schedule last (its owner), with the version published at that time. The next time is only in `ak_jobs`.
// Runs inside the Durable Object.

import { getSetting } from '@/features/settings/read'
import { logActivity, notifyUsers } from './activity'
import type { OrgMembership, PrincipalRef } from './contract'
import type { Schedule, ScheduleInput, ScheduleRule } from './contract-automation'
import { isoDateInTimezone, nextOccurrence } from './dates'
import { setJob, type JobRow } from './jobs'
import { loadStartable, orgTimezone, startRun } from './runs'
import { getMembership } from './server'
import { canViewWorkflow } from './workflows'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

type Row = {
  id: number; workflow_id: number; workflow_title: string; workflow_emoji: string
  scope: 'org' | 'private'; workflow_owner: number; published_version_id: number | null
  owner_id: number; owner_name: string; title: string; role_map_json: string; rule_json: string; active: number
  last_run_at: number | null; last_run_id: number | null; last_error: string | null; run_at: number | null
}

const NOT_FOUND = { ok: false as const, status: 404, error: 'Jadwal tidak ditemukan.' }

/** The caller when they may manage automations: admins and builders. */
export function automationActor(sql: SqlStorage, actorId: number): Result<OrgMembership> {
  const actor = getMembership(sql, actorId)
  if (actor?.orgRole === 'admin' || actor?.orgRole === 'builder') return { ok: true, data: actor }
  return { ok: false, status: 403, error: 'Hanya Admin atau Penyusun yang dapat mengelola otomasi.' }
}

const rows = (sql: SqlStorage, id: number | null): Row[] =>
  sql.exec<Row>(
    `SELECT s.id, s.workflow_id, w.title AS workflow_title, w.emoji AS workflow_emoji, w.scope, w.owner_id AS workflow_owner,
            w.published_version_id, s.owner_id, COALESCE(NULLIF(u.display_name, ''), u.username) AS owner_name,
            s.title, s.role_map_json, s.rule_json, s.active, s.last_run_at, s.last_run_id, s.last_error, j.run_at
     FROM ak_schedules s
     JOIN ak_workflows w ON w.id = s.workflow_id
     JOIN users u ON u.id = s.owner_id
     LEFT JOIN ak_jobs j ON j.kind = 'schedule' AND j.ref_id = s.id
     WHERE ?1 IS NULL OR s.id = ?1
     ORDER BY s.id DESC`,
    id,
  ).toArray()

const mapSchedule = (row: Row): Schedule => ({
  id: row.id, workflowId: row.workflow_id, workflowTitle: row.workflow_title, workflowEmoji: row.workflow_emoji,
  ownerId: row.owner_id, ownerName: row.owner_name, title: row.title,
  roleMap: JSON.parse(row.role_map_json) as Record<string, PrincipalRef>, rule: JSON.parse(row.rule_json) as ScheduleRule,
  active: row.active === 1, nextRunAt: row.run_at, lastRunAt: row.last_run_at, lastRunId: row.last_run_id, lastError: row.last_error,
})

const mayOpen = (actor: OrgMembership, row: Row) =>
  canViewWorkflow(actor, { scope: row.scope, owner_id: row.workflow_owner, published_version_id: row.published_version_id })

export function listSchedules(sql: SqlStorage, actorId: number): Result<Schedule[]> {
  const actor = automationActor(sql, actorId)
  if (!actor.ok) return actor
  return { ok: true, data: rows(sql, null).filter((row) => mayOpen(actor.data, row)).map(mapSchedule) }
}

export function saveSchedule(sql: SqlStorage, actorId: number, input: ScheduleInput, id: number | null, now: number): Result<Schedule> {
  const actor = automationActor(sql, actorId)
  if (!actor.ok) return actor
  const before = id === null ? undefined : rows(sql, id)[0]
  if (id !== null && (!before || !mayOpen(actor.data, before))) return NOT_FOUND
  const startable = loadStartable(sql, actorId, input.workflowId)
  if (!startable.ok) return startable

  const values = [input.workflowId, actorId, input.title, JSON.stringify(input.roleMap), JSON.stringify(input.rule), input.active ? 1 : 0, now]
  const saved = id === null
    ? sql.exec<{ id: number }>(
      `INSERT INTO ak_schedules (workflow_id, owner_id, title, role_map_json, rule_json, active, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      ...values, now,
    ).one().id
    : sql.exec<{ id: number }>(
      `UPDATE ak_schedules SET workflow_id = ?, owner_id = ?, title = ?, role_map_json = ?, rule_json = ?, active = ?, updated_at = ?,
         last_error = NULL WHERE id = ? RETURNING id`,
      ...values, id,
    ).one().id
  setJob(sql, 'schedule', saved, input.active ? nextOccurrence(input.rule, now, orgTimezone(sql)) : null, now)
  logActivity(sql, actorId, 'schedule.saved', 'workflow', input.workflowId, `Menyimpan jadwal "${startable.data.title}"`, { scheduleId: saved }, now)
  return { ok: true, data: mapSchedule(rows(sql, saved)[0]!) }
}

export function deleteSchedule(sql: SqlStorage, actorId: number, id: number, now: number): Result<{ deleted: true }> {
  const actor = automationActor(sql, actorId)
  if (!actor.ok) return actor
  const row = rows(sql, id)[0]
  if (!row || !mayOpen(actor.data, row)) return NOT_FOUND
  sql.exec('DELETE FROM ak_schedules WHERE id = ?', id)
  setJob(sql, 'schedule', id, null, now)
  logActivity(sql, actorId, 'schedule.deleted', 'workflow', row.workflow_id, `Menghapus jadwal "${row.workflow_title}"`, { scheduleId: id }, now)
  return { ok: true, data: { deleted: true } }
}

function dayText(sql: SqlStorage, now: number): string {
  const iso = isoDateInTimezone(now, orgTimezone(sql))
  const [year, month, day] = iso.split('-')
  const format = getSetting(sql, 'alurkerja.dateFormat')
  return format === 'YYYY-MM-DD' ? iso : format === 'MM/DD/YYYY' ? `${month}/${day}/${year}` : `${day}/${month}/${year}`
}

/** Runs a due schedule and returns when it runs next (null: never). A time missed while nothing ran starts one run. */
export function runSchedule(sql: SqlStorage, job: JobRow, now: number): number | null {
  const row = rows(sql, job.ref_id)[0]
  if (!row || row.active !== 1) return null
  const schedule = mapSchedule(row)

  const ownerActive = sql.exec<{ active: number }>('SELECT active FROM users WHERE id = ?', schedule.ownerId).one().active === 1
  const title = schedule.title ? schedule.title.replace(/\{\{\s*tanggal\s*\}\}/g, dayText(sql, now)) : `${schedule.workflowTitle} (${dayText(sql, now)})`
  const run = ownerActive
    ? startRun(sql, schedule.ownerId, { workflowId: schedule.workflowId, title: title.slice(0, 200), roleMap: schedule.roleMap }, now, 'schedule')
    : { ok: false as const, error: 'Akun pemilik jadwal sudah nonaktif. Simpan ulang jadwal ini dengan akun yang aktif.' }

  if (run.ok) {
    sql.exec('UPDATE ak_schedules SET last_run_at = ?, last_run_id = ?, last_error = NULL WHERE id = ?', now, run.data.id, schedule.id)
  } else {
    noteFailure(sql, schedule, ownerActive, run.error, now)
  }
  return nextOccurrence(schedule.rule, now, orgTimezone(sql))
}

function noteFailure(sql: SqlStorage, schedule: Schedule, ownerActive: boolean, error: string, now: number): void {
  sql.exec('UPDATE ak_schedules SET last_run_at = ?, last_error = ? WHERE id = ?', now, error.slice(0, 500), schedule.id)
  const readers = ownerActive
    ? [schedule.ownerId]
    : sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin' AND active = 1").toArray().map((u) => u.id)
  notifyUsers(sql, readers, 'schedule_failed', `Jadwal "${schedule.workflowTitle}" gagal dijalankan: ${error}`, '/app/automations', null, now)
}

/** A schedule whose job failed even after its retries: records why and returns its next regular time. */
export function skipSchedule(sql: SqlStorage, job: JobRow, error: string, now: number): number | null {
  const row = rows(sql, job.ref_id)[0]
  if (!row || row.active !== 1) return null
  const schedule = mapSchedule(row)
  noteFailure(sql, schedule, true, error, now)
  return nextOccurrence(schedule.rule, now, orgTimezone(sql))
}

/** After a change of the organization's timezone: moves the times still to come. A run already due stays due. */
export function rescheduleAll(sql: SqlStorage, now: number): void {
  const timezone = orgTimezone(sql)
  for (const row of rows(sql, null)) {
    if (row.active !== 1 || row.run_at === null || row.run_at <= now) continue
    const next = nextOccurrence(JSON.parse(row.rule_json) as ScheduleRule, now, timezone)
    if (next !== row.run_at) setJob(sql, 'schedule', row.id, next, now)
  }
}
