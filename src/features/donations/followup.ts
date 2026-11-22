// The five follow-up stages and the schedules (docs/donations/PLAN.md phase 5 item 3, DESIGN §5, INVENTORY 7.1).
// A stage pairs a delay with a followup template: a daily scan job creates each pending donation's next stage task
// once its delay has passed. A schedule turns a rule (once/daily/weekly/monthly at a wall-clock time in a named
// timezone) into occurrences; each occurrence creates a batch of tasks, staggered by the batch delay — never a
// send. Both jobs are internal: they only write tasks, and nothing here ever contacts a donor.
import { fenceOf, enqueueJob, type Job, type JobKind, type JobResult } from './jobs'
import { adminActor } from './accounts'
import { expandRecipients } from './contacts'
import { organizationNumber } from './codes'
import { contactOfDonation, csNameFor, insertTask, renderForDonation, renderTemplate, type NewTask } from './tasks'
import { stageInput, scheduleInput, type DomainError, type FollowupStageView, type ScheduleView } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>

const missing: DomainError = { error: 'Data tidak ditemukan.', status: 404 }

/** The stage list with its template names. Administrator only. */
export function listStages(sql: SqlStorage, userId: number): FollowupStageView[] | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return sql.exec<{ stage: number; delay_hours: number; template_id: number; template_name: string; enabled: number }>(
    `SELECT s.stage, s.delay_hours, s.template_id, t.name AS template_name, s.enabled
     FROM donations_followup_stages AS s JOIN donations_task_templates AS t ON t.id = s.template_id
     ORDER BY s.stage`).toArray()
    .map(row => ({ stage: row.stage, delayHours: row.delay_hours, templateId: row.template_id, templateName: row.template_name, enabled: row.enabled === 1 }))
}

/** Edits one stage's delay, template or on/off. The stage's already-created tasks stay as they are. */
export function updateStage(storage: Storage, userId: number, stage: number, value: unknown): FollowupStageView[] | DomainError {
  const input = stageInput(value)
  if (!input) return { error: 'Input tahap tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_task_templates WHERE id = ? AND kind = \'followup\'', input.templateId).toArray().length) {
      return { error: 'Template tidak ditemukan.', status: 404 }
    }
    sql.exec('UPDATE donations_followup_stages SET delay_hours = ?, template_id = ?, enabled = ? WHERE stage = ?',
      input.delayHours, input.templateId, input.enabled ? 1 : 0, stage)
    return listStages(sql, userId) as FollowupStageView[] | DomainError
  })
}

/** The per-campaign follow-up switch (INVENTORY 2.21): off means the scan creates nothing for its donations. */
export function setCampaignFollowup(storage: Storage, userId: number, campaignId: number, enabled: unknown): { campaignId: number; followup: boolean } | DomainError {
  if (enabled !== true && enabled !== false) return { error: 'Input tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_campaigns WHERE id = ?', campaignId).toArray().length) return missing
    sql.exec('UPDATE donations_campaigns SET followup = ?, updated_at = ?, updated_by = ? WHERE id = ?',
      enabled ? 1 : 0, Date.now(), userId, campaignId)
    return { campaignId, followup: enabled }
  })
}

// ---- Schedules ----

/** The schedules of one group, newest first. CS sees them read-only through the same list (the UI hides the
 *  editing controls); the route's actor guard already let a CS in. */
export function listSchedules(sql: SqlStorage, groupId: number): ScheduleView[] {
  return sql.exec<{ id: number; name: string; group_id: number; group_name: string; template_id: number; template_name: string
    rule: string; weekday: number | null; monthday: number | null; time: string; timezone: string; start_at: string
    batch_size: number; batch_delay_minutes: number; assignee: number | null; assignee_name: string | null
    paused: number; version: number }>(
    `SELECT s.id, s.name, s.group_id, g.name AS group_name, s.template_id, t.name AS template_name,
            s.rule, s.weekday, s.monthday, s.time, s.timezone, s.start_at, s.batch_size, s.batch_delay_minutes,
            s.assignee, coalesce(party.name, nullif(u.display_name, ''), u.username) AS assignee_name, s.paused, s.version
     FROM donations_schedules AS s
     JOIN donations_contact_groups AS g ON g.id = s.group_id
     JOIN donations_task_templates AS t ON t.id = s.template_id
     LEFT JOIN users AS u ON u.id = s.assignee
     LEFT JOIN donations_parties AS party ON party.user_id = s.assignee
     WHERE s.group_id = ? ORDER BY s.id DESC`, groupId).toArray()
    .map(row => ({
      id: row.id, name: row.name, groupId: row.group_id, groupName: row.group_name, templateId: row.template_id,
      templateName: row.template_name, rule: row.rule as ScheduleView['rule'], weekday: row.weekday,
      monthday: row.monthday, time: row.time, timezone: row.timezone, startAt: row.start_at,
      batchSize: row.batch_size, batchDelayMinutes: row.batch_delay_minutes, assignee: row.assignee,
      assigneeName: row.assignee_name, paused: row.paused === 1, version: row.version,
    }))
}

/** Creates or edits a schedule. An edit bumps the version and cancels its open tasks that have not appeared yet —
 *  the rule changed, so the queued work no longer matches what the team asked for. Already-sent history stays. */
export function saveSchedule(storage: Storage, env: Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>, userId: number, id: number | null, value: unknown): ScheduleView[] | DomainError {
  const input = scheduleInput(value)
  if (!input) return { error: 'Input jadwal tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const now = Date.now()
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_contact_groups WHERE id = ?', input.groupId).toArray().length) {
      return { error: 'Grup tidak ditemukan.', status: 404 }
    }
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_task_templates WHERE id = ?', input.templateId).toArray().length) {
      return { error: 'Template tidak ditemukan.', status: 404 }
    }
    if (input.assignee !== null && !sql.exec<{ id: number }>('SELECT id FROM users WHERE id = ?', input.assignee).toArray().length) {
      return { error: 'Penanggung jawab tidak ditemukan.', status: 404 }
    }
    if (id === null) {
      sql.exec(
        `INSERT INTO donations_schedules (name, group_id, template_id, rule, weekday, monthday, time, timezone, start_at,
           batch_size, batch_delay_minutes, assignee, paused, version, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        input.name, input.groupId, input.templateId, input.rule, input.weekday, input.monthday, input.time,
        input.timezone, input.startAt, input.batchSize, input.batchDelayMinutes, input.assignee, input.paused ? 1 : 0,
        userId, now, now)
    } else {
      const row = sql.exec<{ id: number }>('SELECT id FROM donations_schedules WHERE id = ?', id).toArray()[0]
      if (!row) return missing
      sql.exec(
        `UPDATE donations_schedules SET name = ?, group_id = ?, template_id = ?, rule = ?, weekday = ?, monthday = ?,
           time = ?, timezone = ?, start_at = ?, batch_size = ?, batch_delay_minutes = ?, assignee = ?, paused = ?,
           version = version + 1, updated_at = ? WHERE id = ?`,
        input.name, input.groupId, input.templateId, input.rule, input.weekday, input.monthday, input.time,
        input.timezone, input.startAt, input.batchSize, input.batchDelayMinutes, input.assignee, input.paused ? 1 : 0,
        now, id)
      // Cancel the open tasks of this schedule that have not appeared yet: their rule is gone.
      sql.exec(
        `UPDATE donations_tasks SET state = 'cancelled', result_note = 'Jadwal diubah', updated_at = ?
         WHERE schedule_id = ? AND state = 'open' AND appear_at > ?`, now, id, now)
    }
    const groupId = input.groupId
    // Wake the scanner at the earliest next occurrence (this schedule's may not be it).
    const next = nextScanAt(sql, now)
    if (next !== null) {
      void enqueueJob(storage, fenceOf(sql, env), SCHEDULE_SCAN, { key: `schedule-scan:${next}`, dueAt: next }, now)
    }
    return listSchedules(sql, groupId) as ScheduleView[]
  })
}

/** Deletes a schedule. Its open not-yet-appeared tasks are cancelled with it; history keeps its rows (the task's
 *  schedule_id is SET NULL on delete). */
export function deleteSchedule(storage: Storage, userId: number, id: number, groupId: number): ScheduleView[] | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_schedules WHERE id = ?', id).toArray().length) return missing
    sql.exec(`UPDATE donations_tasks SET state = 'cancelled', result_note = 'Jadwal dihapus', updated_at = ?
      WHERE schedule_id = ? AND state = 'open' AND appear_at > ?`, Date.now(), id, Date.now())
    sql.exec('DELETE FROM donations_schedules WHERE id = ?', id)
    return listSchedules(sql, groupId) as ScheduleView[]
  })
}

// ---- Wall-clock math ----

/** The local wall-clock parts of an epoch in a timezone: Y, M, D, H, minute and the weekday (0 = Sunday). */
const partsOf = (epoch: number, timezone: string): { date: string; minutes: number; weekday: number } => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false, timeZone: timezone,
  }).formatToParts(new Date(epoch))
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  const date = `${get('year')}-${get('month')}-${get('day')}`
  const hour = Number(get('hour')) % 24
  const minutes = hour * 60 + Number(get('minute'))
  const weekday = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[get('weekday').slice(0, 3)] ?? 0
  return { date, minutes, weekday }
}

/** The epoch of a local wall-clock time in a timezone. Each pass moves the guess by how far its local wall clock
 *  still is from the target; two passes absorb any fixed offset, and a zone that skips the wall time (a DST gap)
 *  lands just after the gap — the occurrence key still dedupes the day. */
const epochOf = (date: string, time: string, timezone: string): number => {
  const [h, m] = time.split(':').map(Number)
  const target = Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`)
  let guess = target
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone,
    }).formatToParts(new Date(guess))
    const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
    const actual = Date.parse(`${get('year')}-${get('month')}-${get('day')}T${String(Number(get('hour')) % 24).padStart(2, '0')}:${get('minute')}:00Z`)
    guess += target - actual
  }
  return guess
}

const addDays = (date: string, days: number): string => {
  const d = new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
  return d.toISOString().slice(0, 10)
}

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

/** The earliest next occurrence of a schedule strictly after `after`: when the scanner should wake again. */
export function nextOccurrence(schedule: {
  rule: string; weekday: number | null; monthday: number | null; time: string; timezone: string; start_at: string
}, after: number): { epoch: number; key: string } | null {
  const start = Date.parse(`${schedule.start_at}T00:00:00Z`)
  if (Number.isNaN(start)) return null
  if (schedule.rule === 'once') {
    const epoch = epochOf(schedule.start_at, schedule.time, schedule.timezone)
    return epoch > after ? { epoch, key: schedule.start_at } : null
  }
  // Walk forward from the start date (or today in the schedule's zone, whichever is later) day by day, at most
  // 400 days: a weekly rule hits within 7, a monthly within 31; the cap only bounds a broken timezone.
  const today = partsOf(after, schedule.timezone).date
  let date = start > Date.parse(`${today}T00:00:00Z`) ? schedule.start_at : today
  for (let i = 0; i < 400; i++) {
    const epoch = epochOf(date, schedule.time, schedule.timezone)
    if (epoch > after && fitsRule(schedule, date, partsOf(epoch, schedule.timezone).weekday)) return { epoch, key: date }
    date = addDays(date, 1)
  }
  return null
}

/** Whether a local date fits the schedule's rule: daily always, weekly by weekday, monthly by the day clamped
 *  to the month's end. */
const fitsRule = (schedule: { rule: string; weekday: number | null; monthday: number | null }, date: string, weekday: number): boolean =>
  schedule.rule === 'daily'
  || (schedule.rule === 'weekly' && weekday === schedule.weekday)
  || (schedule.rule === 'monthly' && Number(date.slice(8, 10)) === Math.min(schedule.monthday ?? 1,
    daysInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7)))))

/** Nothing before the schedule existed: its start date counts from local midnight in its own zone (not UTC midnight,
 *  which is 07:00 in Jakarta and would drop the early slots of the start day), or its creation, whichever is later. */
export const scheduleFloor = (schedule: { start_at: string; timezone: string; created_at: number }): number =>
  Math.max(epochOf(schedule.start_at, '00:00', schedule.timezone) || 0, schedule.created_at)

/** The occurrences of a schedule that have come due between `floor` (nothing before a schedule exists) and `now`:
 *  the work a scanner wake missed while the Worker was down, oldest first. A schedule created after its day's
 *  slot starts with tomorrow, never with a backfill of the slot it missed by seconds. */
export function dueOccurrences(schedule: {
  rule: string; weekday: number | null; monthday: number | null; time: string; timezone: string; start_at: string
}, floor: number, now: number): { epoch: number; key: string }[] {
  const start = Date.parse(`${schedule.start_at}T00:00:00Z`)
  if (Number.isNaN(start)) return []
  if (schedule.rule === 'once') {
    const epoch = epochOf(schedule.start_at, schedule.time, schedule.timezone)
    return epoch <= now && epoch >= floor ? [{ epoch, key: schedule.start_at }] : []
  }
  const out: { epoch: number; key: string }[] = []
  // The start date is a local date: its first instant is local midnight in the schedule's zone, not UTC midnight
  // (which is 07:00 in Jakarta and would skip the early slots of the start day).
  let date = partsOf(Math.max(floor, epochOf(schedule.start_at, '00:00', schedule.timezone)), schedule.timezone).date
  for (let i = 0; i < 400; i++) {
    const epoch = epochOf(date, schedule.time, schedule.timezone)
    if (epoch > now) break
    if (epoch >= floor && fitsRule(schedule, date, partsOf(epoch, schedule.timezone).weekday)) out.push({ epoch, key: date })
    date = addDays(date, 1)
  }
  return out
}

/** The earliest next occurrence over all unpaused schedules: when the scanner should wake again. */
const nextScanAt = (sql: SqlStorage, now: number): number | null => {
  let earliest: number | null = null
  for (const row of sql.exec<{ id: number; rule: string; weekday: number | null; monthday: number | null; time: string; timezone: string; start_at: string }>(
    'SELECT id, rule, weekday, monthday, time, timezone, start_at FROM donations_schedules WHERE paused = 0').toArray()) {
    const next = nextOccurrence(row, now)
    if (next && (earliest === null || next.epoch < earliest)) earliest = next.epoch
  }
  return earliest
}

// ---- Jobs ----

/** Creates the follow-up tasks a donation's passed stages call for, then re-arms tomorrow's scan. */
export const FOLLOWUP_SCAN: JobKind = {
  name: 'followup.scan',
  effect: 'internal',
  async run(_job: Job, { sql, write, storage, env }): Promise<JobResult> {
    return write(() => {
      const now = Date.now()
      for (const stage of sql.exec<{ stage: number; delay_hours: number }>(
        'SELECT stage, delay_hours FROM donations_followup_stages WHERE enabled = 1 ORDER BY stage').toArray()) {
        const due = sql.exec<{ id: number }>(
          `SELECT d.id FROM donations_donations AS d
           JOIN donations_campaigns AS c ON c.id = d.campaign_id
           WHERE d.status = 'pending' AND c.followup = 1 AND d.created_at <= ?
             AND NOT EXISTS (SELECT 1 FROM donations_tasks AS t WHERE t.donation_id = d.id AND t.stage = ?)
           LIMIT 200`, now - stage.delay_hours * 3_600_000, stage.stage).toArray()
        const template = sql.exec<{ id: number; name: string; body: string }>(
          `SELECT t.id, t.name, t.body FROM donations_followup_stages AS s
           JOIN donations_task_templates AS t ON t.id = s.template_id WHERE s.stage = ?`, stage.stage).toArray()[0]
        if (!template) continue
        for (const row of due) {
          const donation = sql.exec<{ whatsapp: string; name: string; salutation: string; user_id: number | null; assigned_cs: number | null }>(
            'SELECT whatsapp, name, salutation, user_id, assigned_cs FROM donations_donations WHERE id = ?', row.id).toArray()[0]
          if (!donation) continue
          const contact = contactOfDonation(sql, donation, now)
          if (!contact || contact.blocked) continue
          const message = renderForDonation(sql, template.body, row.id, csNameFor(sql, row.id))
          if (!message) continue
          insertTask(sql, {
            kind: 'followup', donationId: row.id, contactId: contact.id, stage: stage.stage,
            templateId: template.id, templateName: template.name, message, assignee: donation.assigned_cs,
          }, now)
        }
      }
      // Tomorrow's scan, keyed by the WIB day so a re-run of today's changes nothing.
      const today = partsOf(now, 'Asia/Jakarta').date
      const tomorrow = addDays(today, 1)
      void enqueueJob(storage, fenceOf(sql, env), FOLLOWUP_SCAN,
        { key: `followup-scan:${tomorrow}`, dueAt: Date.parse(`${tomorrow}T00:00:00+07:00`) }, now)
      return { done: true }
    })
  },
}

const MAX_BATCH = 500

/** The name the message is signed with: the schedule's CS when there is one, otherwise the organization. */
const senderName = (sql: SqlStorage, assignee: number | null): string => {
  if (assignee !== null) {
    const row = sql.exec<{ name: string | null }>(
      `SELECT coalesce(party.name, nullif(u.display_name, ''), u.username) AS name FROM users AS u
       LEFT JOIN donations_parties AS party ON party.user_id = u.id WHERE u.id = ?`, assignee).toArray()[0]
    if (row?.name) return row.name
  }
  return organizationNumber(sql) ?? 'Tim donasi'
}

/** Creates one occurrence's tasks: the group's eligible recipients in batches, staggered by the batch delay.
 *  Recomputed at creation time (opt-outs and blocks are filtered here) and rechecked again when each task is
 *  shown and marked. Only the person tokens are filled — a broadcast has no donation to quote. */
const createOccurrenceTasks = (sql: SqlStorage, scheduleId: number, template: { id: number; name: string; body: string },
  occurrenceId: number, groupId: number, batchSize: number, batchDelayMinutes: number, assignee: number | null, now: number): void => {
  const recipients = expandRecipients(sql, groupId)
  const cs = senderName(sql, assignee)
  const size = Math.max(1, Math.min(batchSize, MAX_BATCH))
  for (let i = 0; i < recipients.length; i++) {
    const person = recipients[i]
    const message = renderTemplate(template.body, { sapaan: person.salutation, nama: person.name, nomor: person.whatsapp, cs })
    if (!message) continue
    const task: NewTask = {
      kind: 'broadcast', donationId: null, contactId: person.id, scheduleId, occurrenceId,
      templateId: template.id, templateName: template.name, message, assignee,
      appearAt: now + Math.floor(i / size) * batchDelayMinutes * 60_000,
    }
    insertTask(sql, task, now)
  }
}

/** The schedule scanner: creates each due occurrence's tasks and re-arms itself at the earliest next occurrence. */
export const SCHEDULE_SCAN: JobKind = {
  name: 'schedule.scan',
  effect: 'internal',
  async run(_job: Job, { sql, write, storage, env }): Promise<JobResult> {
    return write(() => {
      const now = Date.now()
      for (const schedule of sql.exec<{ id: number; group_id: number; template_id: number; rule: string; weekday: number | null; monthday: number | null; time: string; timezone: string; start_at: string; batch_size: number; batch_delay_minutes: number; assignee: number | null; created_at: number }>(
        `SELECT s.id, s.group_id, s.template_id, s.rule, s.weekday, s.monthday, s.time, s.timezone, s.start_at,
                s.batch_size, s.batch_delay_minutes, s.assignee, s.created_at
         FROM donations_schedules AS s WHERE s.paused = 0`).toArray()) {
        // Nothing before the schedule existed: a resume after downtime catches up, a new schedule does not
        // backfill the slot it was created seconds after.
        const floor = scheduleFloor(schedule)
        const template = sql.exec<{ id: number; name: string; body: string }>(
          'SELECT id, name, body FROM donations_task_templates WHERE id = ?', schedule.template_id).toArray()[0]
        if (!template) continue
        for (const occurrence of dueOccurrences(schedule, floor, now)) {
          const created = sql.exec<{ id: number }>(
            'INSERT INTO donations_schedule_occurrences (schedule_id, occurrence_key, version, created_at) VALUES (?, ?, 1, ?) ON CONFLICT DO NOTHING RETURNING id',
            schedule.id, occurrence.key, now).toArray()[0]
          if (created) {
            createOccurrenceTasks(sql, schedule.id, template, created.id, schedule.group_id,
              schedule.batch_size, schedule.batch_delay_minutes, schedule.assignee, now)
          }
        }
      }
      const wake = nextScanAt(sql, now)
      if (wake !== null) {
        void enqueueJob(storage, fenceOf(sql, env), SCHEDULE_SCAN, { key: `schedule-scan:${wake}`, dueAt: wake }, now)
      }
      return { done: true }
    })
  },
}
