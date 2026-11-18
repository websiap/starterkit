// Kuota bersama (SPEC: "Kuota bersama"): one capacity shared by several tickets on each date. An active group stops
// sales once full; an inactive one only shows how much is used. Runs inside the Durable Object.
import type { CapacityGroup } from './availability'
import type { CapacityGroupInput, CapacityGroupSummary } from './contract'
import { HOLDS } from './holds'

/** The event's active groups with their tickets, for availability checks. */
export function activeGroups(sql: SqlStorage, eventId: number): CapacityGroup[] {
  return groupsOf(sql, eventId).filter((g) => g.active).map(({ id, name, capacity, ticket_ids }) => ({ id, name, capacity, ticket_ids }))
}

function groupsOf(sql: SqlStorage, eventId: number) {
  const links = new Map<number, number[]>()
  for (const row of sql.exec<{ group_id: number; ticket_type_id: number }>(`SELECT l.group_id, l.ticket_type_id FROM event_capacity_group_tickets l
      JOIN event_capacity_groups g ON g.id = l.group_id WHERE g.event_id = ? ORDER BY l.ticket_type_id`, eventId)) {
    links.set(row.group_id, [...links.get(row.group_id) ?? [], row.ticket_type_id])
  }
  return sql.exec<{ id: number; name: string; capacity: number; active: number }>('SELECT id, name, capacity, active FROM event_capacity_groups WHERE event_id = ? ORDER BY name COLLATE NOCASE, id', eventId)
    .toArray().map((g) => ({ ...g, active: g.active === 1, ticket_ids: links.get(g.id) ?? [] }))
}

/**
 * The groups with what each uses on one date: the next date that has not ended (or the last one). Null when the event
 * does not exist.
 */
export function listGroups(sql: SqlStorage, eventId: number, now = new Date().toISOString()): { date: { id: number; starts_at: string } | null; groups: CapacityGroupSummary[] } | null {
  if (!sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length) return null
  const date = sql.exec<{ id: number; starts_at: string }>(`SELECT id, starts_at FROM event_dates WHERE event_id = ? AND status = 'active'
    ORDER BY ends_at < ?, CASE WHEN ends_at < ? THEN -julianday(starts_at) ELSE julianday(starts_at) END LIMIT 1`, eventId, now, now).toArray()[0] ?? null
  const used = new Map<number, number>()
  if (date) {
    for (const row of sql.exec<{ ticket_type_id: number; units: number }>(`SELECT i.ticket_type_id, SUM(i.quantity - i.cancelled) AS units FROM event_order_items i
        JOIN event_orders o ON o.id = i.order_id WHERE o.date_id = ? AND ${HOLDS} GROUP BY i.ticket_type_id`, date.id, now)) used.set(row.ticket_type_id, row.units)
  }
  return { date, groups: groupsOf(sql, eventId).map((g) => ({ ...g, used: g.ticket_ids.reduce((sum, id) => sum + (used.get(id) ?? 0), 0) })) }
}

/** Creates or updates a group. Tickets must be the event's. Null when the event or group is not found. */
export function saveGroup(sql: SqlStorage, eventId: number, input: CapacityGroupInput, groupId?: number): true | string | null {
  if (!sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length) return null
  const owned = sql.exec<{ id: number }>(`SELECT id FROM event_ticket_types WHERE event_id = ? AND id IN (${input.ticket_ids.map(() => '?').join(', ')})`, eventId, ...input.ticket_ids).toArray()
  if (owned.length !== input.ticket_ids.length) return 'Ada tiket yang tidak ditemukan.'
  let id = groupId
  if (id === undefined) {
    id = sql.exec<{ id: number }>('INSERT INTO event_capacity_groups (event_id, name, capacity, active) VALUES (?, ?, ?, ?) RETURNING id', eventId, input.name, input.capacity, input.active ? 1 : 0).one().id
  } else if (!sql.exec(`UPDATE event_capacity_groups SET name = ?, capacity = ?, active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND event_id = ? RETURNING id`,
    input.name, input.capacity, input.active ? 1 : 0, id, eventId).toArray().length) return null
  sql.exec('DELETE FROM event_capacity_group_tickets WHERE group_id = ?', id)
  for (const ticketId of input.ticket_ids) sql.exec('INSERT INTO event_capacity_group_tickets (group_id, ticket_type_id) VALUES (?, ?)', id, ticketId)
  return true
}

export const deleteGroup = (sql: SqlStorage, eventId: number, groupId: number) =>
  sql.exec('DELETE FROM event_capacity_groups WHERE id = ? AND event_id = ? RETURNING id', groupId, eventId).toArray().length > 0

/** Copies an event's groups onto its duplicate, mapping old ticket ids to new ones. */
export function copyGroups(sql: SqlStorage, from: number, to: number, tickets: Map<number, number>) {
  for (const g of groupsOf(sql, from)) {
    const { id } = sql.exec<{ id: number }>('INSERT INTO event_capacity_groups (event_id, name, capacity, active) VALUES (?, ?, ?, ?) RETURNING id', to, g.name, g.capacity, g.active ? 1 : 0).one()
    for (const ticketId of g.ticket_ids) { const copy = tickets.get(ticketId); if (copy) sql.exec('INSERT INTO event_capacity_group_tickets (group_id, ticket_type_id) VALUES (?, ?)', id, copy) }
  }
}
