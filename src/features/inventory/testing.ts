// Checks the tests of F7 share (not shipped to the browser): the valuation of each inventory account against its
// balance (AC-F7-01), and the stored running balances against a replay written apart from the engine (AC-F7-05).
type Movement = { item_id: number; date: string; seq: number; direction: 'in' | 'out'; quantity: number; total_cost: number; given_cost: number; cost_basis: string; qty_after: number; value_after: number }

const ordered = (rows: Movement[]) => [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.direction !== b.direction ? (a.direction === 'in' ? -1 : 1) : a.seq - b.seq))

/** Each inventory account's valuation (the last stored balance of every item that uses it) and its balance in the ledger, at the end of time. */
export function valuations(sql: SqlStorage): { accountId: number; valuation: number; balance: number }[] {
  const items = sql.exec<{ id: number; inventory_account_id: number }>("SELECT id, inventory_account_id FROM items WHERE kind = 'inventory'").toArray()
  const value = new Map<number, number>()
  for (const item of items) {
    const rows = ordered(sql.exec<Movement>('SELECT * FROM stock_movements WHERE item_id = ?', item.id).toArray())
    value.set(item.inventory_account_id, (value.get(item.inventory_account_id) ?? 0) + (rows.at(-1)?.value_after ?? 0))
  }
  const accounts = new Set([...value.keys(), ...sql.exec<{ id: number }>("SELECT id FROM accounts WHERE type = 'inventory'").toArray().map((a) => a.id)])
  return [...accounts].map((accountId) => ({
    accountId, valuation: value.get(accountId) ?? 0,
    balance: sql.exec<{ n: number }>('SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE account_id = ?', accountId).one().n,
  }))
}

/** The items whose stored `qty_after` / `value_after` / outbound cost differ from a fresh replay of their movements (empty when all agree). */
export function replayMismatches(sql: SqlStorage): string[] {
  const problems: string[] = []
  for (const { id } of sql.exec<{ id: number }>('SELECT DISTINCT item_id AS id FROM stock_movements').toArray()) {
    let qty = 0n
    let value = 0n
    for (const row of ordered(sql.exec<Movement>('SELECT * FROM stock_movements WHERE item_id = ?', id).toArray())) {
      const q = BigInt(row.quantity)
      let cost: bigint
      if (row.direction === 'in') cost = BigInt(row.total_cost)
      else if (q === qty) cost = value
      else cost = row.cost_basis === 'average' ? (2n * q * value + qty) / (2n * qty) : BigInt(row.given_cost)
      if (row.direction === 'in') { qty += q; value += cost } else { qty -= q; value -= cost }
      if (qty < 0n || value < 0n) problems.push(`item ${id}: negative stock at ${row.date}`)
      if (BigInt(row.qty_after) !== qty || BigInt(row.value_after) !== value || BigInt(row.total_cost) !== cost) {
        problems.push(`item ${id} at ${row.date} seq ${row.seq}: stored ${row.qty_after}/${row.value_after}/${row.total_cost}, replay ${qty}/${value}/${cost}`)
      }
    }
  }
  return problems
}
