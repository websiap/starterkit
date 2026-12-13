// Guests: reading visits with their exits, and the two changes officers and admins share. Runs in the Durable Object.
import type { ExitInput, Guest, GuestExit, GuestStay, GuestType } from './contract'
import { photosOf } from './server-files'

/** A refusal shown to the user. Thrown inside `transactionSync`, so nothing of the operation stays. */
export class Refused extends Error {}

/** How a user is named in reports: the display name, else the username. `alias` is the users table's. */
export const nameOf = (alias: string) => `COALESCE(NULLIF(${alias}.display_name, ''), ${alias}.username)`

type VisitRow = { id: string; shift_id: string; user_id: number; officer: string; type: GuestType; name: string; people: number; overnight: number; arrived_at: number; note: string }

/**
 * Visits matching `where` (a condition on `v`), in `order`. `until` gives the state a report froze: only what its own
 * shift recorded, or what had both happened and arrived at the server when the report did.
 */
export function readGuests(sql: SqlStorage, where: string, params: SqlStorageValue[], order = 'v.arrived_at DESC, v.id',
  until?: { shift_id: string; submitted_at: number; received_at: number }): Guest[] {
  const visits = sql.exec<VisitRow>(`SELECT v.id, v.shift_id, v.user_id, ${nameOf('u')} AS officer, v.type, v.name, v.people, v.overnight, v.arrived_at, v.note
    FROM pj_visits v JOIN users u ON u.id = v.user_id WHERE ${where} ORDER BY ${order}`, ...params).toArray()
  if (!visits.length) return []
  // One JSON value, not one parameter per id: a query takes at most 100 parameters.
  const ids = JSON.stringify(visits.map((visit) => visit.id))
  const limit = (time: string) => until ? ` AND (x.shift_id = ? OR (x.${time} <= ? AND x.created_at <= ?))` : ''
  const limits = until ? [until.shift_id, until.submitted_at, until.received_at] : []
  const exits = sql.exec<GuestExit & { visit_id: string }>(`SELECT x.id, x.visit_id, x.shift_id, ${nameOf('u')} AS officer, x.people, x.exited_at, x.note
    FROM pj_visit_exits x JOIN users u ON u.id = x.user_id
    WHERE x.visit_id IN (SELECT value FROM json_each(?))${limit('exited_at')} ORDER BY x.exited_at, x.created_at`, ids, ...limits).toArray()
  const stays = sql.exec<Omit<GuestStay, 'overnight'> & { visit_id: string; overnight: number; late: number }>(`SELECT x.id, x.visit_id, x.shift_id, ${nameOf('u')} AS officer, x.overnight, x.changed_at,
      ${until ? 'NOT (x.shift_id IS ? OR (x.changed_at <= ? AND x.created_at <= ?))' : '0'} AS late
    FROM pj_visit_stays x JOIN users u ON u.id = x.user_id
    WHERE x.visit_id IN (SELECT value FROM json_each(?)) ORDER BY x.created_at, x.rowid`, ...limits, ids).toArray()
  const photos = photosOf(sql, visits.map((visit) => visit.id))
  const exitsOf = Map.groupBy(exits, (exit) => exit.visit_id)
  const staysOf = Map.groupBy(stays, (stay) => stay.visit_id)
  return visits.map((visit) => {
    const left = exitsOf.get(visit.id) ?? []
    const changes = staysOf.get(visit.id) ?? []
    const shown = changes.filter((change) => !change.late)
    // Each change flipped the value, so before the first one the visit had its opposite.
    const overnight = shown.at(-1)?.overnight ?? (changes[0] ? 1 - changes[0].overnight : visit.overnight)
    return {
      ...visit, overnight: overnight === 1,
      remaining: visit.people - left.reduce((sum, exit) => sum + exit.people, 0),
      exits: left.map(({ visit_id: _, ...exit }) => exit),
      stays: shown.map(({ visit_id: _, late: __, overnight: value, ...stay }) => ({ ...stay, overnight: value === 1 })),
      photos: photos.get(visit.id) ?? [],
    }
  })
}

/** SQL for "guests of visit `v` are still inside". */
export const INSIDE = 'v.people > (SELECT COALESCE(SUM(x.people), 0) FROM pj_visit_exits x WHERE x.visit_id = v.id)'

const exists = (sql: SqlStorage, table: string, id: string) => sql.exec(`SELECT 1 FROM ${table} WHERE id = ?`, id).toArray().length > 0

function openVisit(sql: SqlStorage, id: string) {
  const visit = sql.exec<{ overnight: number; arrived_at: number; remaining: number }>(`SELECT v.overnight, v.arrived_at,
    v.people - (SELECT COALESCE(SUM(x.people), 0) FROM pj_visit_exits x WHERE x.visit_id = v.id) AS remaining
    FROM pj_visits v WHERE v.id = ?`, id).toArray()[0]
  if (!visit) throw new Refused('Data tamu tidak ditemukan.')
  if (visit.remaining <= 0) throw new Refused('Tamu ini sudah dicatat keluar semuanya.')
  return visit
}

/** Records guests leaving. `shiftId` null marks an admin's entry. Call inside a transaction. */
export function recordExit(sql: SqlStorage, userId: number, shiftId: string | null, exit: ExitInput) {
  if (exists(sql, 'pj_visit_exits', exit.id)) throw new Refused('Catatan keluar ini sudah ada.')
  const visit = openVisit(sql, exit.visit_id)
  if (exit.exited_at < visit.arrived_at) throw new Refused('Waktu keluar tidak boleh sebelum waktu datang.')
  if (exit.people > visit.remaining) throw new Refused(`Hanya ${visit.remaining} orang yang masih di dalam.`)
  sql.exec('INSERT INTO pj_visit_exits (id, visit_id, user_id, shift_id, people, exited_at, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
    exit.id, exit.visit_id, userId, shiftId, exit.people, exit.exited_at, exit.note)
  sql.exec('UPDATE pj_visits SET updated_at = unixepoch() WHERE id = ?', exit.visit_id)
}

/** Changes whether guests stay overnight. The same value again writes nothing. Call inside a transaction. */
export function recordStay(sql: SqlStorage, userId: number, shiftId: string | null, stay: { id: string; visit_id: string; overnight: boolean; changed_at: number }) {
  if (exists(sql, 'pj_visit_stays', stay.id)) throw new Refused('Perubahan menginap ini sudah ada.')
  const visit = openVisit(sql, stay.visit_id)
  if (stay.changed_at < visit.arrived_at) throw new Refused('Waktu perubahan tidak boleh sebelum waktu datang.')
  if (visit.overnight === Number(stay.overnight)) return
  sql.exec('INSERT INTO pj_visit_stays (id, visit_id, user_id, shift_id, overnight, changed_at) VALUES (?, ?, ?, ?, ?, ?)',
    stay.id, stay.visit_id, userId, shiftId, Number(stay.overnight), stay.changed_at)
  sql.exec('UPDATE pj_visits SET overnight = ?, updated_at = unixepoch() WHERE id = ?', Number(stay.overnight), stay.visit_id)
}
