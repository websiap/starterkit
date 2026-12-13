import type { ItemStatus, KitchenQueue, QueueItem, ReadyGroup, ReadyList, RestoError, ServiceType } from './contract'
import { outletFlow } from './outlet'
import { authorize, forbidden, notFound } from './scope'

// What the kitchen and the waiters see. Both read live from the lines themselves (there is no separate ticket
// table), so a queue can never disagree with a bill. Neither shows a price.

const LIMIT = 500

type Row = {
  id: number; bill_id: number; number: string; service_type: ServiceType; table_id: number | null; table_label: string | null; customer_name: string
  product_name: string; qty: number; note: string; station_id: number | null; station_name: string | null; status: ItemStatus; sent_at: string | null; status_changed_at: string | null
}

/** Lines matching `where` (over `i` lines, `b` bills, `t` tables) in the given order, with their modifier names. */
function lines(sql: SqlStorage, where: string, params: SqlStorageValue[], order: string): (QueueItem & { tableId: number | null })[] {
  const rows = sql.exec<Row>(`SELECT i.id, i.bill_id, b.number, b.service_type, b.table_id, t.label AS table_label, b.customer_name, i.product_name, i.qty, i.note,
      i.station_id, i.station_name, i.status, i.sent_at, i.status_changed_at
    FROM resto_bill_items i JOIN resto_bills b ON b.id = i.bill_id LEFT JOIN resto_tables t ON t.id = b.table_id
    WHERE ${where} ORDER BY ${order} LIMIT ${LIMIT}`, ...params).toArray()
  const mods = sql.exec<{ item_id: number; name: string }>(`SELECT m.item_id, m.name FROM resto_bill_item_modifiers m JOIN resto_bill_items i ON i.id = m.item_id
    JOIN resto_bills b ON b.id = i.bill_id WHERE ${where} ORDER BY m.item_id, m.modifier_id`, ...params).toArray()
  return rows.map(r => ({
    id: r.id, billId: r.bill_id, billNumber: r.number, serviceType: r.service_type, tableId: r.table_id, tableLabel: r.table_label, customerName: r.customer_name,
    name: r.product_name, qty: r.qty, note: r.note, modifiers: mods.filter(m => m.item_id === r.id).map(m => m.name),
    stationId: r.station_id, stationName: r.station_name, status: r.status, sentAt: r.sent_at, statusChangedAt: r.status_changed_at,
  }))
}

const publicItem = ({ tableId: _tableId, ...item }: QueueItem & { tableId: number | null }): QueueItem => item

/** Kitchen queue for a set of stations (`null` means all active stations of the outlet). Used by both staff and paired KDS screens. */
export function kitchenQueueForStations(sql: SqlStorage, outletId: number, stationIds: number[] | null): KitchenQueue {
  const all = sql.exec<{ id: number; name: string }>('SELECT id, name FROM resto_stations WHERE outlet_id = ? AND active = 1 ORDER BY name, id', outletId).toArray()
  const allowed = stationIds ? new Set(stationIds) : null
  const stations = allowed ? all.filter(s => allowed.has(s.id)) : all
  const ids = allowed ? stations.map(s => s.id) : null
  const { twoStepKitchen } = outletFlow(sql, outletId)
  if (ids && !ids.length) return { stations, items: [], twoStepKitchen }
  const where = `i.outlet_id = ? AND i.status IN ('SENT', 'IN_PREP')${ids ? ` AND i.station_id IN (${ids.map(() => '?').join(', ')})` : ''}`
  return { stations, items: lines(sql, where, [outletId, ...(ids ?? [])], 'COALESCE(i.sent_at, i.created_at), i.id').map(publicItem), twoStepKitchen }
}

/**
 * Lines that are submitted or in preparation, oldest submission first. Kitchen staff see their assigned stations only;
 * supervisors and admins see every station and may narrow to one with `stationId`. A station of another outlet is a 404,
 * a station of this outlet that the kitchen account is not assigned to is a 403.
 */
export function kitchenQueue(sql: SqlStorage, userId: number, outletId: number, stationId: number | null): KitchenQueue | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'kitchen', 'supervisor')
  if ('error' in scope) return scope
  const own = scope.role === 'kitchen'
    ? new Set(sql.exec<{ station_id: number }>('SELECT station_id FROM resto_station_staff WHERE outlet_id = ? AND user_id = ?', outletId, userId).toArray().map(r => r.station_id))
    : null
  if (stationId !== null) {
    if (!sql.exec('SELECT 1 FROM resto_stations WHERE id = ? AND outlet_id = ?', stationId, outletId).toArray().length) return notFound
    if (own && !own.has(stationId)) return forbidden
  }
  const ids = stationId !== null ? [stationId] : own ? [...own] : null
  return kitchenQueueForStations(sql, outletId, ids)
}

/** Ready-to-carry lines of one outlet grouped by table or bill. Used by both waiter staff and paired waiter screens. */
export function readyGroupsForOutlet(sql: SqlStorage, outletId: number): ReadyGroup[] {
  const groups = new Map<string, ReadyGroup>()
  for (const line of lines(sql, "i.outlet_id = ? AND i.status = 'READY'", [outletId], 'COALESCE(i.status_changed_at, i.created_at), i.id')) {
    const onTable = line.serviceType === 'DINE_IN' && line.tableId !== null
    const key = onTable ? `table:${line.tableId}` : `bill:${line.billId}`
    let group = groups.get(key)
    if (!group) groups.set(key, group = { key, kind: onTable ? 'TABLE' : 'BILL', tableLabel: onTable ? line.tableLabel : null, billNumber: onTable ? null : line.billNumber, items: [] })
    group.items.push(publicItem(line))
  }
  return [...groups.values()]
}

/**
 * Lines that are ready to carry, oldest first, grouped by table (several bills may share one) or, for takeaway and
 * dine-in without a table, by bill. Groups are ordered by their oldest ready line. For waiters and cashier-level roles.
 * An outlet without the waiter screen has no such list (404): its ready lines are delivered at once.
 */
export function readyList(sql: SqlStorage, userId: number, outletId: number): ReadyList | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'waiter', 'cashier')
  if ('error' in scope) return scope
  if (!outletFlow(sql, outletId).waiterScreen) return notFound
  return { groups: readyGroupsForOutlet(sql, outletId) }
}
