// Shifts, the officers' operations, and reports. Runs only inside the Durable Object.
import { parseListQuery, listPage, type ListSpec } from '@/server/list'
import { getSetting } from '@/features/settings/server'
import {
  DEFAULT_SCHEDULE, checkIncident, missingToClose,
  type OfficerState, type Op, type OpResult, type Report, type ReportSummary, type Sections, type Shift, type Slot,
} from './contract'
import { INSIDE, Refused, nameOf, readGuests, recordExit, recordStay } from './server-guests'
import { readIncidents, recordUpdate } from './server-incidents'

export const now = () => Math.floor(Date.now() / 1000)

export function schedule(sql: SqlStorage): Slot[] {
  const slots = sql.exec<Slot>('SELECT slot_id AS id, name, starts, ends FROM pj_schedule ORDER BY position').toArray()
  return slots.length ? slots : DEFAULT_SCHEDULE
}

export function saveSchedule(storage: DurableObjectStorage, slots: Slot[]): Slot[] {
  storage.transactionSync(() => {
    storage.sql.exec('DELETE FROM pj_schedule')
    slots.forEach((slot, position) => storage.sql.exec('INSERT INTO pj_schedule (position, slot_id, name, starts, ends) VALUES (?, ?, ?, ?, ?)',
      position, slot.id, slot.name, slot.starts, slot.ends))
  })
  return schedule(storage.sql)
}

const SHIFT = 's.id, s.slot_id, s.slot_name, s.starts, s.ends, s.started_at, s.status, s.submitted_at, s.data'
type ShiftRow = Omit<Shift, 'data'> & { data: string }
const shiftOf = <T extends ShiftRow>(row: T) => ({ ...row, data: JSON.parse(row.data) as Sections })

/** What an officer's device works from: the open shift, guests inside or touched by it, incidents open or touched by it. */
export function state(sql: SqlStorage, userId: number): OfficerState {
  const row = sql.exec<ShiftRow>(`SELECT ${SHIFT} FROM pj_shifts s WHERE s.user_id = ? AND s.status = 'draft'`, userId).toArray()[0]
  const shift = row?.id ?? ''
  return {
    institution: getSetting(sql, 'posjaga.institution'),
    schedule: schedule(sql),
    shift: row ? shiftOf(row) : null,
    guests: readGuests(sql, `${INSIDE} OR ${TOUCHED}`, [shift, shift, shift]),
    incidents: readIncidents(sql, `i.status <> 'closed' OR i.shift_id = ? OR i.id IN (SELECT incident_id FROM pj_incident_updates WHERE shift_id = ?)`, [shift, shift]),
  }
}

/** SQL for "visit `v` was recorded or changed in this shift" (three parameters). */
const TOUCHED = 'v.shift_id = ? OR v.id IN (SELECT visit_id FROM pj_visit_exits WHERE shift_id = ?) OR v.id IN (SELECT visit_id FROM pj_visit_stays WHERE shift_id = ?)'

/**
 * Applies a batch in order, each operation in its own transaction together with its row in `pj_applied_ops`, so one
 * sent twice changes the data once. A refused `shift.start` ends the batch (the rest belongs to that shift), and a shift
 * is not submitted after a refusal in the same batch. One malformed operation is refused like any other.
 */
export function sync(storage: DurableObjectStorage, userId: number, ops: ({ op: Op } | { op_id: string; error: string })[]): OpResult[] {
  const { sql } = storage
  const results: OpResult[] = []
  let refused = false
  for (const item of ops) {
    const op_id = 'op' in item ? item.op.op_id : item.op_id
    const error = 'error' in item ? item.error : apply(item.op)
    results.push(error === null ? { op_id, ok: true } : { op_id, ok: false, error })
    refused ||= error !== null
    if (error !== null && 'op' in item && item.op.type === 'shift.start') break
  }
  return results

  function apply(op: Op): string | null {
    try {
      storage.transactionSync(() => {
        if (sql.exec('SELECT 1 FROM pj_applied_ops WHERE user_id = ? AND op_id = ?', userId, op.op_id).toArray().length) return
        if (op.type === 'shift.submit' && refused) throw new Refused('Laporan belum dikirim: ada catatan sebelumnya yang ditolak.')
        run(sql, userId, op)
        sql.exec('INSERT INTO pj_applied_ops (user_id, op_id) VALUES (?, ?)', userId, op.op_id)
      })
      return null
    } catch (error) {
      if (error instanceof Refused) return error.message
      throw error
    }
  }
}

function openShift(sql: SqlStorage, userId: number, id: string) {
  const shift = sql.exec<{ started_at: number; status: string; data: string }>('SELECT started_at, status, data FROM pj_shifts WHERE id = ? AND user_id = ?', id, userId).toArray()[0]
  if (!shift) throw new Refused('Shift tidak ditemukan.')
  if (shift.status !== 'draft') throw new Refused('Shift sudah dikirim dan tidak bisa diubah.')
  return { ...shift, data: JSON.parse(shift.data) as Sections }
}

const taken = (sql: SqlStorage, table: string, id: string) => {
  if (sql.exec(`SELECT 1 FROM ${table} WHERE id = ?`, id).toArray().length) throw new Refused('Catatan ini sudah ada.')
}

function run(sql: SqlStorage, userId: number, op: Op) {
  if (op.type === 'shift.start') {
    const { id, slot, started_at, lat, lng } = op.payload
    taken(sql, 'pj_shifts', id)
    if (sql.exec("SELECT 1 FROM pj_shifts WHERE user_id = ? AND status = 'draft'", userId).toArray().length) {
      throw new Refused('Anda masih punya shift yang belum ditutup.')
    }
    // The schedule may have changed while the device was offline: today's slot first, the device's copy when it is gone.
    const used = schedule(sql).find((other) => other.id === slot.id) ?? slot
    sql.exec('INSERT INTO pj_shifts (id, user_id, slot_id, slot_name, starts, ends, started_at, start_lat, start_lng) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, userId, used.id, used.name, used.starts, used.ends, started_at, lat, lng)
    return
  }
  const shiftId = op.payload.shift_id
  const shift = openShift(sql, userId, shiftId)
  switch (op.type) {
    case 'section.save':
      sql.exec('UPDATE pj_shifts SET data = ?, updated_at = unixepoch() WHERE id = ?', JSON.stringify({ ...shift.data, [op.payload.section]: op.payload.value }), shiftId)
      return
    case 'shift.submit': {
      const missing = missingToClose(shift.data)
      if (missing) throw new Refused(missing)
      sql.exec("UPDATE pj_shifts SET status = 'submitted', submitted_at = ?, received_at = unixepoch(), submit_lat = ?, submit_lng = ?, updated_at = unixepoch() WHERE id = ?",
        op.payload.submitted_at, op.payload.lat, op.payload.lng, shiftId)
      return
    }
    case 'guest.arrive': {
      const { id, type, name, people, overnight, arrived_at, note } = op.payload
      taken(sql, 'pj_visits', id)
      sql.exec('INSERT INTO pj_visits (id, user_id, shift_id, type, name, people, overnight, arrived_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, userId, shiftId, type, name, people, Number(overnight), arrived_at, note)
      return
    }
    case 'guest.exit': return recordExit(sql, userId, shiftId, op.payload)
    case 'guest.overnight': return recordStay(sql, userId, shiftId, op.payload)
    case 'incident.record': {
      const { id, lat, lng, update } = op.payload
      taken(sql, 'pj_incidents', id)
      const fields = checkIncident(op.payload, { now: now(), shiftStartedAt: shift.started_at })
      if (typeof fields === 'string') throw new Refused(fields)
      sql.exec('INSERT INTO pj_incidents (id, user_id, shift_id, occurred_at, place, description, lat, lng) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, userId, shiftId, fields.occurred_at, fields.place, fields.description, lat, lng)
      if (update) recordUpdate(sql, userId, shiftId, id, update)
      return
    }
    case 'incident.update': return recordUpdate(sql, userId, shiftId, op.payload.incident_id, op.payload)
  }
}

// Reports ----------------------------------------------------------------------------------------------------------

const REPORTS: ListSpec = {
  search: nameOf('u'),
  sort: { submitted_at: 's.submitted_at', officer: `${nameOf('u')} COLLATE NOCASE`, started_at: 's.started_at' },
  defaultSort: '-submitted_at',
  facets: {},
  tieBreaker: 's.id',
}

/** The `from`, `to` (epoch seconds), `officer`, and `slot` parameters of a list, as conditions on `time`, the user, and the slot. */
export function rangeFilter(params: URLSearchParams, columns: { time: string; user: string; slot?: string }) {
  const where: string[] = []
  const values: SqlStorageValue[] = []
  const number = (key: string) => /^\d{1,12}$/.test(params.get(key) ?? '') ? Number(params.get(key)) : null
  const from = number('from'), to = number('to'), officer = number('officer'), slot = params.get('slot')
  if (from !== null) { where.push(`${columns.time} >= ?`); values.push(from) }
  if (to !== null) { where.push(`${columns.time} < ?`); values.push(to) }
  if (officer !== null) { where.push(`${columns.user} = ?`); values.push(officer) }
  if (slot && columns.slot) { where.push(`${columns.slot} = ?`); values.push(slot) }
  return { where, values }
}

/** Submitted reports, of `userId` only when given. */
export function reports(sql: SqlStorage, search: string, userId?: number) {
  const params = new URLSearchParams(search)
  const { where, values } = rangeFilter(params, { time: 's.submitted_at', user: 's.user_id', slot: 's.slot_id' })
  if (userId !== undefined) { where.push('s.user_id = ?'); values.push(userId) }
  const page = listPage<Omit<ReportSummary, 'activities' | 'problems'> & { data: string }>(sql, 'pj_shifts s JOIN users u ON u.id = s.user_id',
    `s.id, ${nameOf('u')} AS officer, s.slot_name, s.starts, s.ends, s.started_at, s.submitted_at, s.data,
     (SELECT COUNT(*) FROM pj_visits v WHERE v.shift_id = s.id) AS visits, (SELECT COUNT(*) FROM pj_incidents i WHERE i.shift_id = s.id) AS incidents`,
    REPORTS, parseListQuery(params, REPORTS), { where: ["s.status = 'submitted'", ...where].join(' AND '), params: values })
  return {
    total: page.total,
    items: page.items.map(({ data, ...item }): ReportSummary => {
      const { a, b, e } = JSON.parse(data) as Sections
      const problems = Object.values(a ?? {}).some((value) => value === 1) || e?.none === false || (b ?? []).some((activity) => activity.result === 'finding')
      return { ...item, activities: b?.length ?? 0, problems }
    }),
  }
}

/** One submitted report, with guests as they were when it was sent. Null when missing, or not of `userId` when given. */
export function report(sql: SqlStorage, id: string, userId?: number): Report | null {
  const row = sql.exec<ShiftRow & Omit<Report, 'data' | 'guests' | 'incidents' | 'institution'>>(`SELECT ${SHIFT}, s.user_id, s.received_at, s.start_lat, s.start_lng, s.submit_lat, s.submit_lng, ${nameOf('u')} AS officer
    FROM pj_shifts s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.status = 'submitted' AND s.user_id = COALESCE(?, s.user_id)`, id, userId ?? null).toArray()[0]
  if (!row) return null
  return {
    ...shiftOf(row),
    institution: getSetting(sql, 'posjaga.institution'),
    guests: readGuests(sql, TOUCHED, [id, id, id], 'v.arrived_at, v.id', { shift_id: id, submitted_at: row.submitted_at, received_at: row.received_at }),
    incidents: readIncidents(sql, 'i.shift_id = ?', [id], 'i.occurred_at, i.id'),
  }
}
