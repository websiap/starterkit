import type { DuesType, HouseStatus, Item, Rate } from './contract'
import { unpaid, type LedgerHouse } from './cost'

// Every house with what it needs to know its dues, kept in the Durable Object's memory (SPEC 10). Loading it reads the
// houses and their few settings, never the payments: `houses.paid` holds their sum. A write that changes dues or houses
// drops it (`afterWrite` in plugin.ts); a payment refreshes its own house only.

type Ledger = { types: DuesType[]; houses: Map<number, LedgerHouse>; arrears?: { today: string; items: Map<number, Item[]> } }
const cache = new WeakMap<SqlStorage, Ledger>()

export const forgetLedger = (sql: SqlStorage) => { cache.delete(sql) }

export function ledger(sql: SqlStorage): Ledger {
  const known = cache.get(sql)
  if (known) return known
  const rates = new Map<number, Rate[]>()
  for (const row of sql.exec<{ type_id: number; from_month: string; amount: number; vacant_amount: number }>('SELECT * FROM bukuwarga_dues_rates ORDER BY type_id, from_month')) {
    rates.set(row.type_id, [...rates.get(row.type_id) ?? [], { from: row.from_month, amount: row.amount, vacantAmount: row.vacant_amount }])
  }
  const types = sql.exec<{ id: number; name: string; kind: 'monthly' | 'once'; start_month: string; end_month: string | null; due_date: string | null; archived_at: string | null }>('SELECT * FROM bukuwarga_dues_types ORDER BY id').toArray()
    .map((row): DuesType => ({ id: row.id, name: row.name, kind: row.kind, startMonth: row.start_month, endMonth: row.end_month, dueDate: row.due_date, archived: row.archived_at !== null, rates: rates.get(row.id) ?? [] }))
  const houses = new Map<number, LedgerHouse>()
  for (const row of sql.exec<{ id: number; number: string; rt: string; head_name: string; phone: string; billed_at: string | null; billed_from: string; archived_at: string | null; paid: string; opening: number | null; note: string | null }>(
    `SELECT h.id, h.number, h.rt, h.head_name, h.phone, h.billed_at, h.billed_from, h.archived_at, h.paid, o.amount AS opening, o.note
      FROM bukuwarga_houses h LEFT JOIN bukuwarga_opening_arrears o ON o.house_id = h.id ORDER BY h.sort_key`)) {
    houses.set(row.id, {
      id: row.id, number: row.number, rt: row.rt, headName: row.head_name, phone: row.phone, billedAt: row.billed_at, billedFrom: row.billed_from,
      archivedMonth: row.archived_at?.slice(0, 7) ?? null, statuses: [], exemptions: [], opening: row.opening ?? 0, openingNote: row.note ?? '', paid: JSON.parse(row.paid) as LedgerHouse['paid'],
    })
  }
  for (const row of sql.exec<{ house_id: number; from_month: string; status: HouseStatus }>('SELECT * FROM bukuwarga_house_statuses ORDER BY house_id, from_month')) houses.get(row.house_id)!.statuses.push({ from: row.from_month, status: row.status })
  for (const row of sql.exec<{ id: number; house_id: number; type_id: number; from_month: string; to_month: string | null; amount: number; reason: string }>('SELECT * FROM bukuwarga_exemptions ORDER BY from_month')) {
    houses.get(row.house_id)!.exemptions.push({ id: row.id, typeId: row.type_id, from: row.from_month, to: row.to_month, amount: row.amount, reason: row.reason })
  }
  const loaded: Ledger = { types, houses }
  cache.set(sql, loaded)
  return loaded
}

/** Sums the house's payment lines that are not voided into `houses.paid`. Call it in the write that changed them. */
export function refreshPaid(sql: SqlStorage, houseId: number) {
  const paid: LedgerHouse['paid'] = {}
  // With max(), SQLite takes `owed` from the row of the latest line.
  for (const row of sql.exec<{ type_id: number | null; month: string | null; paid: number; owed: number }>(
    `SELECT l.type_id, l.month, sum(l.amount) AS paid, l.owed, max(l.id) FROM bukuwarga_payments p JOIN bukuwarga_payment_lines l ON l.payment_id = p.id
      WHERE p.house_id = ? AND p.voided_at IS NULL GROUP BY l.type_id, l.month`, houseId)) paid[`${row.type_id ?? 0}:${row.month ?? ''}`] = [row.paid, row.owed]
  sql.exec('UPDATE bukuwarga_houses SET paid = ? WHERE id = ?', JSON.stringify(paid), houseId)
  const known = cache.get(sql)
  if (known) { known.houses.get(houseId)!.paid = paid; known.arrears = undefined }
}

/** What each house owes on `today` (houses that owe nothing are left out), in the order of the house numbers. */
export function arrears(sql: SqlStorage, today: string): Map<number, Item[]> {
  const known = ledger(sql)
  if (known.arrears?.today !== today) {
    const items = new Map<number, Item[]>()
    for (const house of known.houses.values()) {
      const late = unpaid(house, known.types, today).filter(item => item.arrears).map(({ arrears: _, ...item }) => item)
      if (late.length) items.set(house.id, late)
    }
    known.arrears = { today, items }
  }
  return known.arrears!.items
}
export const sumLeft = (items: readonly Item[] = []) => items.reduce((sum, item) => sum + item.left, 0)

/** Notes that a billing message was opened for the house, without dropping the ledger. */
export function markBilled(sql: SqlStorage, houseId: number, date: string) {
  sql.exec('UPDATE bukuwarga_houses SET billed_at = ? WHERE id = ?', date, houseId)
  const house = cache.get(sql)?.houses.get(houseId)
  if (house) house.billedAt = date
}
