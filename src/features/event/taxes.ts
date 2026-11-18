// Taxes and fees (SPEC: "Pajak & biaya"): organizer-wide rules attached to tickets, and what each order item paid.
// Runs inside the Durable Object.
import type { TaxFee, TaxFeeInput } from './contract'
import type { LineCharge, TaxFeeRule } from './pricing'

type Row = Omit<TaxFee, 'auto_add'> & { auto_add: number }

export function listTaxFees(sql: SqlStorage): TaxFee[] {
  return sql.exec<Row>(`SELECT f.id, f.name, f.description, f.kind, f.calculation, f.rate, f.auto_add,
      (SELECT count(*) FROM event_ticket_taxes_fees t WHERE t.tax_fee_id = f.id) AS tickets
    FROM event_taxes_fees f ORDER BY f.kind DESC, f.name COLLATE NOCASE, f.id`).toArray().map((row) => ({ ...row, auto_add: row.auto_add === 1 }))
}

/** Creates or updates a rule. Orders already placed keep what they were charged. */
export function saveTaxFee(sql: SqlStorage, input: TaxFeeInput, id?: number): TaxFee | null {
  const values = [input.name, input.description, input.kind, input.calculation, input.rate, input.auto_add ? 1 : 0]
  const saved = id === undefined
    ? sql.exec<{ id: number }>('INSERT INTO event_taxes_fees (name, description, kind, calculation, rate, auto_add) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', ...values).one()
    : sql.exec<{ id: number }>('UPDATE event_taxes_fees SET name = ?, description = ?, kind = ?, calculation = ?, rate = ?, auto_add = ? WHERE id = ? RETURNING id', ...values, id).toArray()[0]
  return saved ? listTaxFees(sql).find((rule) => rule.id === saved.id) ?? null : null
}

/** Removes a rule from every ticket. Past orders keep their charges. */
export const deleteTaxFee = (sql: SqlStorage, id: number) => sql.exec('DELETE FROM event_taxes_fees WHERE id = ? RETURNING id', id).toArray().length > 0

/** The rules attached to each ticket of an event. */
export function rulesByTicket(sql: SqlStorage, eventId: number): Map<number, TaxFeeRule[]> {
  const map = new Map<number, TaxFeeRule[]>()
  for (const row of sql.exec<TaxFeeRule & { ticket_type_id: number }>(`SELECT l.ticket_type_id, f.id, f.name, f.kind, f.calculation, f.rate FROM event_ticket_taxes_fees l
      JOIN event_taxes_fees f ON f.id = l.tax_fee_id JOIN event_ticket_types t ON t.id = l.ticket_type_id WHERE t.event_id = ? ORDER BY f.kind DESC, f.id`, eventId).toArray()) {
    const { ticket_type_id, ...rule } = row
    map.set(ticket_type_id, [...map.get(ticket_type_id) ?? [], rule])
  }
  return map
}

/** Sets a ticket's rules to `ids` (unknown ids are ignored). */
export function setTicketRules(sql: SqlStorage, ticketId: number, ids: number[]) {
  sql.exec('DELETE FROM event_ticket_taxes_fees WHERE ticket_type_id = ?', ticketId)
  for (const id of ids) sql.exec('INSERT INTO event_ticket_taxes_fees (ticket_type_id, tax_fee_id) SELECT ?, id FROM event_taxes_fees WHERE id = ?', ticketId, id)
}

export function insertCharges(sql: SqlStorage, itemId: number, charges: LineCharge[]) {
  for (const c of charges) sql.exec('INSERT INTO event_order_item_charges (order_item_id, tax_fee_id, name, kind, amount) VALUES (?, ?, ?, ?, ?)', itemId, c.tax_fee_id, c.name, c.kind, c.amount)
}

/** An order's taxes and fees summed by name, taxes first. */
export function orderCharges(sql: SqlStorage, orderId: number) {
  return sql.exec<{ name: string; kind: 'tax' | 'fee'; amount: number }>(`SELECT c.name, c.kind, SUM(c.amount) AS amount FROM event_order_item_charges c
    JOIN event_order_items i ON i.id = c.order_item_id WHERE i.order_id = ? GROUP BY c.kind, c.name ORDER BY c.kind DESC, c.name`, orderId).toArray()
}
