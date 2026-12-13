// Order Custom Labels in the Durable Object: sets, their statuses, and each order's choice.
import type { FieldErrors } from './contract'
import type { LabelColor, LabelSet, LabelSetInput, OrderLabel } from './label'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** SQL for an order's effective status ids (JSON array, one per set; null where nothing applies), given its id column. */
export const orderLabelsSql = (orderId: string) => `(SELECT json_group_array(coalesce(l.status_id, d.id)) FROM shopkit_label_sets ls
  LEFT JOIN shopkit_order_labels l ON l.order_id = ${orderId} AND l.set_id = ls.id
  LEFT JOIN shopkit_label_statuses d ON d.set_id = ls.id AND d.is_default = 1)`
/** SQL true when the order (by its id column) has status `?` in its set. */
export const hasLabelSql = (orderId: string) => `EXISTS (SELECT 1 FROM json_each(${orderLabelsSql(orderId)}) WHERE value = ?)`

export function listLabelSets(sql: SqlStorage): LabelSet[] {
  const statuses = sql.exec<{ id: number; set_id: number; name: string; color: LabelColor; is_default: number }>(
    'SELECT id, set_id, name, color, is_default FROM shopkit_label_statuses ORDER BY set_id, position').toArray()
  return sql.exec<{ id: number; name: string }>('SELECT id, name FROM shopkit_label_sets ORDER BY position, id').toArray().map((set) => ({
    id: set.id, name: set.name,
    statuses: statuses.filter((s) => s.set_id === set.id).map((s) => ({ id: s.id, name: s.name, color: s.color, isDefault: !!s.is_default })),
  }))
}

/**
 * Creates a set (`id` undefined) or replaces one's statuses, keeping the ids of those still listed. Orders on a removed
 * status fall back to the default. Null for an unknown set.
 */
export function saveLabelSet(storage: Storage, input: LabelSetInput, id?: number): LabelSet | FieldErrors | null {
  const { sql } = storage
  if (id !== undefined && !sql.exec('SELECT 1 FROM shopkit_label_sets WHERE id = ?', id).toArray().length) return null
  const taken = sql.exec('SELECT 1 FROM shopkit_label_sets WHERE name = ? COLLATE NOCASE AND id IS NOT ?', input.name, id ?? null).toArray().length
  if (taken) return { errors: { name: 'Nama label sudah dipakai.' } }
  const known = new Set(id === undefined ? [] : sql.exec<{ id: number }>('SELECT id FROM shopkit_label_statuses WHERE set_id = ?', id).toArray().map((r) => r.id))
  if (input.statuses.some((s) => s.id !== null && !known.has(s.id))) return { errors: { statuses: 'Status tidak ditemukan. Muat ulang halaman.' } }
  const setId = storage.transactionSync(() => {
    const now = Date.now()
    const target = id ?? sql.exec<{ id: number }>(`INSERT INTO shopkit_label_sets (name, position, created_at)
      VALUES (?, coalesce((SELECT max(position) + 1 FROM shopkit_label_sets), 0), ?) RETURNING id`, input.name, now).one().id
    if (id !== undefined) sql.exec('UPDATE shopkit_label_sets SET name = ? WHERE id = ?', input.name, id)
    const keep = input.statuses.flatMap((s) => (s.id === null ? [] : [s.id]))
    // Removed statuses go (their orders' choices with them, by cascade); the rest are rewritten in the new order.
    sql.exec('DELETE FROM shopkit_label_statuses WHERE set_id = ? AND id NOT IN (SELECT value FROM json_each(?))', target, JSON.stringify(keep))
    input.statuses.forEach((s, position) => {
      const isDefault = position === input.defaultIndex ? 1 : 0
      if (s.id === null) sql.exec('INSERT INTO shopkit_label_statuses (set_id, name, color, position, is_default) VALUES (?, ?, ?, ?, ?)', target, s.name, s.color, position, isDefault)
      else sql.exec('UPDATE shopkit_label_statuses SET name = ?, color = ?, position = ?, is_default = ? WHERE id = ?', s.name, s.color, position, isDefault, s.id)
    })
    return target
  })
  return listLabelSets(sql).find((s) => s.id === setId)!
}

export function deleteLabelSet(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM shopkit_label_sets WHERE id = ?', id).rowsWritten > 0
}

/** Each set's status for one order. */
export function orderLabels(sql: SqlStorage, orderId: number): OrderLabel[] {
  return sql.exec<{ set_id: number; status_id: number | null }>(`SELECT ls.id AS set_id, coalesce(l.status_id, d.id) AS status_id FROM shopkit_label_sets ls
    LEFT JOIN shopkit_order_labels l ON l.order_id = ? AND l.set_id = ls.id
    LEFT JOIN shopkit_label_statuses d ON d.set_id = ls.id AND d.is_default = 1 ORDER BY ls.position, ls.id`, orderId).toArray()
    .map((r) => ({ setId: r.set_id, statusId: r.status_id }))
}

/** Sets an order's status in one set, and records it in Riwayat. Null for an unknown order or status. */
export function setOrderLabel(sql: SqlStorage, actorId: number, number: string, statusId: number): OrderLabel[] | null {
  const order = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  const status = sql.exec<{ set_id: number; name: string; set_name: string }>(`SELECT s.set_id, s.name, ls.name AS set_name
    FROM shopkit_label_statuses s JOIN shopkit_label_sets ls ON ls.id = s.set_id WHERE s.id = ?`, statusId).toArray()[0]
  if (!order || !status) return null
  const now = Date.now()
  sql.exec(`INSERT INTO shopkit_order_labels (order_id, set_id, status_id) VALUES (?, ?, ?)
    ON CONFLICT (order_id, set_id) DO UPDATE SET status_id = excluded.status_id`, order.id, status.set_id, statusId)
  sql.exec('UPDATE shopkit_orders SET updated_at = ? WHERE id = ?', now, order.id)
  sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', order.id, 'label', `${status.set_name}: ${status.name}`, actorId, now)
  return orderLabels(sql, order.id)
}
