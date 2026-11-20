// F7 S0: how many later movements a synchronous recompute can replay in about a second (ADR 0004, section 5).
// Not part of `bun run test`: run with `bun run bench:inventory` (vitest.bench.config.ts). It mimics the whole work of
// a recompute as F7 plans it, on a table shaped like the planned `stock_movements`: one item with N later sales, a
// purchase inserted before all of them, every sale's cost replayed from totals with BigInt, its stored balance
// rewritten, and its `cogs_invoice` entries unposted and posted again through the real `postEntries`, in one
// `transactionSync`. Time is taken in the test worker around the call, since a Durable Object's clock only moves on I/O.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { postEntries } from '@/features/ledger/posting'

const db = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(run: (sql: SqlStorage, storage: DurableObjectStorage) => T) => runInDurableObject(db(), (_, state) => run(state.storage.sql, state.storage))

const TABLE = `CREATE TABLE bench_stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, date TEXT NOT NULL, seq INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')), quantity INTEGER NOT NULL, unit_cost INTEGER NOT NULL,
  total_cost INTEGER NOT NULL, cost_basis TEXT NOT NULL, qty_after INTEGER NOT NULL, value_after INTEGER NOT NULL,
  source_type TEXT NOT NULL, source_id INTEGER NOT NULL, source_line_id INTEGER
);
CREATE INDEX bench_stock_movements_order ON bench_stock_movements (item_id, date, direction, seq);
CREATE INDEX bench_stock_movements_source ON bench_stock_movements (source_type, source_id)`

type Movement = { id: number; date: string; direction: 'in' | 'out'; quantity: number; total_cost: number; cost_basis: string; qty_after: number; value_after: number; source_type: string; source_id: number }
type Accounts = { inventory: number; cogs: number }

const ITEM = 1
const UNIT = 1000 // thousandths
const accountsOf = (sql: SqlStorage): Accounts => ({
  inventory: sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'inventory'").one().id,
  cogs: sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'cogs'").one().id,
})

/** `round(quantity × value / onHand)`, half up, from totals; the whole value when the movement empties the stock. */
function outboundCost(quantity: number, value: number, onHand: number): number {
  if (quantity === onHand) return value
  const q = BigInt(quantity), v = BigInt(value), h = BigInt(onHand)
  return Number((2n * q * v + h) / (2n * h))
}

function postCost(sql: SqlStorage, accounts: Accounts, m: Movement, cost: number) {
  postEntries(sql, { type: 'cogs_invoice', id: m.source_id, date: m.date, currency: 'IDR', rate: '1' }, [
    { accountId: accounts.cogs, debit: cost, credit: 0, itemId: ITEM, quantity: m.quantity, memo: 'HPP' },
    { accountId: accounts.inventory, debit: 0, credit: cost, itemId: ITEM, quantity: m.quantity, memo: 'HPP' },
  ])
}

/**
 * Replays the item's movements from `from`: the balance before it is the last stored one; each `average` outbound
 * movement gets its cost again and, when it changed, its cost entries are posted again. Returns how many rows it read.
 */
function recompute(sql: SqlStorage, accounts: Accounts, from: string, repost: boolean): number {
  const before = sql.exec<{ qty_after: number; value_after: number }>(
    'SELECT qty_after, value_after FROM bench_stock_movements WHERE item_id = ? AND date < ? ORDER BY date DESC, direction DESC, seq DESC LIMIT 1', ITEM, from).toArray()[0]
  let qty = before?.qty_after ?? 0
  let value = before?.value_after ?? 0
  const rows = sql.exec<Movement>(`SELECT id, date, direction, quantity, total_cost, cost_basis, qty_after, value_after, source_type, source_id
    FROM bench_stock_movements WHERE item_id = ? AND date >= ? ORDER BY date, direction, seq`, ITEM, from).toArray()
  for (const m of rows) {
    let cost = m.total_cost
    if (m.direction === 'in') { qty += m.quantity; value += cost }
    else {
      if (m.quantity > qty) throw new Error(`negative stock on ${m.date}`)
      if (m.cost_basis === 'average') cost = outboundCost(m.quantity, value, qty)
      qty -= m.quantity; value -= cost
    }
    if (cost === m.total_cost && qty === m.qty_after && value === m.value_after) continue
    sql.exec('UPDATE bench_stock_movements SET total_cost = ?, unit_cost = ?, qty_after = ?, value_after = ? WHERE id = ?',
      cost, Math.round(cost * UNIT / m.quantity), qty, value, m.id)
    if (repost && m.direction === 'out' && cost !== m.total_cost) postCost(sql, accounts, m, cost)
  }
  return rows.length
}

const day = (offset: number) => new Date(Date.UTC(2026, 1, 1) + offset * 86_400_000).toISOString().slice(0, 10)

/** One opening purchase of `sales + 50` units at Rp 15,000, then `sales` sales of one unit over 300 days, all posted. */
function seed(sql: SqlStorage, sales: number) {
  for (const statement of TABLE.split(';')) sql.exec(statement)
  const accounts = accountsOf(sql)
  const insert = (date: string, seq: number, direction: 'in' | 'out', quantity: number, cost: number, basis: string, type: string, id: number) =>
    sql.exec(`INSERT INTO bench_stock_movements (item_id, date, seq, direction, quantity, unit_cost, total_cost, cost_basis, qty_after, value_after, source_type, source_id)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0, 0, ?, ?)`, ITEM, date, seq, direction, quantity, cost, basis, type, id)
  insert('2026-01-02', 1, 'in', (sales + 50) * UNIT, (sales + 50) * 15_000, 'given', 'bill', 1)
  for (let i = 0; i < sales; i++) insert(day(i % 300), i + 2, 'out', UNIT, -1, 'average', 'invoice', i + 1)
  recompute(sql, accounts, '2026-01-01', true)
}

/** The backdated bill: 100 units at Rp 18,000 on 15 January, before every sale, so every sale's cost changes. */
function backdatedBill(sql: SqlStorage, cost: number, repost: boolean): number {
  sql.exec(`INSERT INTO bench_stock_movements (item_id, date, seq, direction, quantity, unit_cost, total_cost, cost_basis, qty_after, value_after, source_type, source_id)
    VALUES (?, '2026-01-15', 1000000, 'in', ?, 0, ?, 'given', 0, 0, 'bill', 2)`, ITEM, 100 * UNIT, cost)
  return recompute(sql, accountsOf(sql), '2026-01-15', repost)
}

/** AC-F7-01 for the bench: what the inventory account holds equals the value after the last movement. */
function checkBalances(sql: SqlStorage, bought: number) {
  const { inventory } = accountsOf(sql)
  const cogs = sql.exec<{ n: number }>('SELECT coalesce(sum(credit - debit), 0) AS n FROM ledger_entries WHERE account_id = ?', inventory).one().n
  const last = sql.exec<{ value_after: number; qty_after: number }>('SELECT value_after, qty_after FROM bench_stock_movements ORDER BY date DESC, direction DESC, seq DESC LIMIT 1').one()
  expect(bought - cogs).toBe(last.value_after)
  expect(last.qty_after).toBe(150 * UNIT)
}

async function timed(run: () => Promise<unknown>): Promise<number> {
  const start = Date.now()
  await run()
  return Date.now() - start
}

beforeEach(async () => {
  const { cookie } = await bootstrapAdmin()
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
})

describe.each([500, 2_000, 5_000, 10_000, 15_000, 20_000])('recompute of one item with %i later sales', (sales) => {
  it('replays and re-posts every sale in one transaction', async () => {
    await inDb((sql) => seed(sql, sales))
    const idle = await timed(() => inDb(() => null))
    let rows = 0
    const full = await timed(() => inDb((sql, storage) => storage.transactionSync(() => { rows = backdatedBill(sql, 100 * 18_000, true) })))
    const again = await timed(() => inDb((sql, storage) => storage.transactionSync(() => {
      sql.exec("UPDATE bench_stock_movements SET total_cost = ? WHERE source_type = 'bill' AND source_id = 2", 100 * 18_500)
      recompute(sql, accountsOf(sql), '2026-01-15', true)
    })))
    await inDb((sql) => checkBalances(sql, (sales + 50) * 15_000 + 100 * 18_500))
    console.log(`[bench] sales=${sales} rows=${rows} recompute=${full - idle} ms, again=${again - idle} ms (call overhead ${idle} ms)`)
  }, 600_000)

  it('replays without re-posting (the share of the cost entries)', async () => {
    await inDb((sql) => seed(sql, sales))
    const idle = await timed(() => inDb(() => null))
    const replay = await timed(() => inDb((sql, storage) => storage.transactionSync(() => backdatedBill(sql, 100 * 18_000, false))))
    console.log(`[bench] sales=${sales} replay only=${replay - idle} ms`)
  }, 600_000)
})
