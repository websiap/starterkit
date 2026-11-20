// "Tersedia" on the forms (F7 S4): the most of an item that a document dated D can take out, so the form warns before
// the server refuses. A read; the server's guard (`changeStock`) is what decides.

/**
 * For each item, the lowest quantity on hand (thousandths) from the end of date `date` onward, not counting the rows of
 * `exclude` (the document being edited): same-day inbound counts first, same-day outbound already entered counts too.
 * An item without movements has 0.
 */
export function inventoryAvailability(sql: SqlStorage, itemIds: readonly number[], date: string, exclude: { type: string; id: number } | null): Record<number, number> {
  const result: Record<number, number> = {}
  for (const itemId of itemIds) {
    const rows = sql.exec<{ date: string; direction: 'in' | 'out'; quantity: number; source_type: string; source_id: number; qty_after: number }>(
      'SELECT date, direction, quantity, source_type, source_id, qty_after FROM stock_movements WHERE item_id = ? ORDER BY date, direction, seq', itemId).toArray()
    const own = (row: { source_type: string; source_id: number }) => exclude !== null && row.source_type === exclude.type && row.source_id === exclude.id
    let qty = 0
    let atDate: number | null = null
    let lowest = Infinity
    for (const row of rows) {
      if (row.date > date && atDate === null) atDate = qty
      if (own(row)) continue
      qty += row.direction === 'in' ? row.quantity : -row.quantity
      if (row.date > date) lowest = Math.min(lowest, qty)
    }
    result[itemId] = Math.max(0, Math.min(atDate ?? qty, lowest))
  }
  return result
}
