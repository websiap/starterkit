// What admins read and record: the home page, guests, and incidents. Runs only inside the Durable Object.
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { ExitInput, FilterOptions, Guest, Incident, OnDuty, Overview, UpdateInput } from './contract'
import type { ListPage } from '@/features/list/contract'
import { now, rangeFilter } from './server'
import { INSIDE, Refused, nameOf, readGuests, recordExit, recordStay } from './server-guests'
import { readIncidents, recordUpdate } from './server-incidents'

/** `from` is the start of the admin's day. */
export function overview(sql: SqlStorage, from: number): Overview {
  const count = (query: string, ...params: SqlStorageValue[]) => sql.exec<{ n: number }>(query, ...params).one().n
  return {
    incidents: readIncidents(sql, "i.status <> 'closed'", []),
    onDuty: sql.exec<OnDuty>(`SELECT s.id, ${nameOf('u')} AS officer, s.slot_name, s.starts, s.ends, s.started_at
      FROM pj_shifts s JOIN users u ON u.id = s.user_id WHERE s.status = 'draft' ORDER BY s.started_at DESC`).toArray(),
    today: {
      reports: count("SELECT COUNT(*) AS n FROM pj_shifts WHERE status = 'submitted' AND submitted_at >= ?", from),
      visits: count('SELECT COALESCE(SUM(people), 0) AS n FROM pj_visits WHERE arrived_at >= ?', from),
      incidents: count('SELECT COUNT(*) AS n FROM pj_incidents WHERE occurred_at >= ?', from),
    },
    inside: count(`SELECT COALESCE(SUM(v.people - (SELECT COALESCE(SUM(x.people), 0) FROM pj_visit_exits x WHERE x.visit_id = v.id)), 0) AS n FROM pj_visits v WHERE ${INSIDE}`),
  }
}

/** The officers and slots that appear in records, for the lists' filters. */
export const options = (sql: SqlStorage): FilterOptions => ({
  officers: sql.exec<{ id: number; name: string }>(`SELECT u.id, ${nameOf('u')} AS name FROM users u WHERE u.id IN (SELECT user_id FROM pj_shifts) ORDER BY name COLLATE NOCASE`).toArray(),
  // With MAX(), SQLite takes the other columns from the newest shift: a renamed slot shows its last name.
  slots: sql.exec<{ id: string; name: string; newest: number }>('SELECT slot_id AS id, slot_name AS name, MAX(started_at) AS newest FROM pj_shifts GROUP BY slot_id ORDER BY starts')
    .toArray().map(({ id, name }) => ({ id, name })),
})

/** One page of ids from `table`, read in full by `load` and put back in the page's order. */
function pageOf<T extends { id: string }>(sql: SqlStorage, table: string, id: string, spec: ListSpec, params: URLSearchParams,
  base: { where: string[]; values: SqlStorageValue[] }, load: (ids: string) => T[]): ListPage<T> {
  const page = listPage<{ id: string }>(sql, table, `${id} AS id`, spec, parseListQuery(params, spec), { where: base.where.join(' AND ') || '1', params: base.values })
  const items = new Map(load(JSON.stringify(page.items.map((item) => item.id))).map((item) => [item.id, item]))
  return { total: page.total, items: page.items.flatMap((item) => items.get(item.id) ?? []) }
}

const GUESTS: ListSpec = { search: 'v.name', sort: { arrived_at: 'v.arrived_at', name: 'v.name COLLATE NOCASE' }, defaultSort: '-arrived_at', tieBreaker: 'v.id',
  facets: { type: { column: 'v.type', values: { guardian: 'guardian', external: 'external' } } } }

/** Visits; `show`: `inside` (default), `left`, or `all`. */
export function guests(sql: SqlStorage, search: string): ListPage<Guest> {
  const params = new URLSearchParams(search)
  const base = rangeFilter(params, { time: 'v.arrived_at', user: 'v.user_id' })
  const show = params.get('show')
  if (show !== 'all') base.where.push(show === 'left' ? `NOT (${INSIDE})` : INSIDE)
  return pageOf(sql, 'pj_visits v', 'v.id', GUESTS, params, base, (ids) => readGuests(sql, 'v.id IN (SELECT value FROM json_each(?))', [ids]))
}

const INCIDENTS: ListSpec = { search: "(i.place || ' ' || i.description)", sort: { occurred_at: 'i.occurred_at', place: 'i.place COLLATE NOCASE' }, defaultSort: '-occurred_at', tieBreaker: 'i.id', facets: {} }

/** Incidents; `show`: `open` (default), `closed`, or `all`. */
export function incidents(sql: SqlStorage, search: string): ListPage<Incident> {
  const params = new URLSearchParams(search)
  const base = rangeFilter(params, { time: 'i.occurred_at', user: 'i.user_id' })
  const show = params.get('show')
  if (show !== 'all') base.where.push(show === 'closed' ? "i.status = 'closed'" : "i.status <> 'closed'")
  return pageOf(sql, 'pj_incidents i', 'i.id', INCIDENTS, params, base, (ids) => readIncidents(sql, 'i.id IN (SELECT value FROM json_each(?))', [ids]))
}

export const incident = (sql: SqlStorage, id: string): Incident | null => readIncidents(sql, 'i.id = ?', [id])[0] ?? null

type Outcome = { ok: true } | { ok: false; error: string }
function attempt(storage: DurableObjectStorage, change: () => void): Outcome {
  try {
    storage.transactionSync(change)
    return { ok: true }
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message }
    throw error
  }
}

export const guestExit = (storage: DurableObjectStorage, userId: number, exit: ExitInput): Outcome => attempt(storage, () => {
  if (exit.exited_at > now() + 300) throw new Refused('Waktu keluar tidak boleh di masa depan.')
  recordExit(storage.sql, userId, null, exit)
})

export const guestOvernight = (storage: DurableObjectStorage, userId: number, visitId: string, overnight: boolean): Outcome => attempt(storage, () => {
  recordStay(storage.sql, userId, null, { id: crypto.randomUUID(), visit_id: visitId, overnight, changed_at: now() })
})

/** An admin sees the current status, so adding to a finished incident is a mistake, not a late message. */
export const incidentUpdate = (storage: DurableObjectStorage, userId: number, id: string, update: UpdateInput): Outcome => attempt(storage, () => {
  if (incident(storage.sql, id)?.status === 'closed') throw new Refused('Kejadian sudah selesai.')
  recordUpdate(storage.sql, userId, null, id, update)
})
