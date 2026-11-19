// Payables reports: the aging of what we owe vendors, each vendor's balance over a period, and a vendor's statement.
// Runs inside the Db Durable Object; reads only. Everything is rebuilt from the documents' dates as of the date asked,
// so the totals agree with the payable account's balance at that date (AC-F4-01):
//   balance = bills + opening + refunds - payments - vendor credits, each dated on or before the date
// (what we owe is positive). A bill's open amount takes only the payments and credit applications dated by then; a
// payment's or credit's leftover is what is not applied to something that already exists at the date. The mirror of
// the receivables reports in `sales/receivables.ts`, without write-offs.
import { agingBucket, AGING_BUCKETS, type AgingAmounts } from '@/features/ledger/aging'
import type { ReportPeriod } from '@/features/ledger/contract'
import { SOURCE_NUMBER } from '@/features/ledger/server'
import type { AgingVendor, ApAging, PayablesLine, VendorBalances, VendorStatement } from './contract'

const PAYABLE = "a.type = 'accounts-payable'"
const emptyAmounts = (): AgingAmounts => ({ current: 0, d30: 0, d60: 0, d90: 0, over90: 0, credit: 0 })

/** Umur hutang as of `date` for every vendor (or only `contactId`): what we owe each by age, and the credit we have not used. */
export function apAging(sql: SqlStorage, date: string, contactId: number | null = null): ApAging {
  const only = (column: string) => (contactId === null ? '' : ` AND ${column} = ${Number(contactId)}`)
  const names = new Map<number, string>()
  const lines = new Map<number, PayablesLine[]>()
  const add = (contact: number, line: Omit<PayablesLine, 'bucket'>) => {
    if (line.amount === 0) return
    const bucket = line.amount < 0 ? 'credit' : line.due_date === null ? 'over90' : agingBucket(line.due_date, date)
    lines.set(contact, [...(lines.get(contact) ?? []), { ...line, bucket }])
  }
  for (const row of sql.exec<{ id: number; name: string }>('SELECT id, display_name AS name FROM contacts').toArray()) names.set(row.id, row.name)

  // Bills posted by the date, less what was paid and credited by then.
  for (const row of sql.exec<{ id: number; contact_id: number; number: string; date: string; due_date: string; open: number }>(`SELECT b.id, b.contact_id, b.number, b.date, b.due_date,
      b.total
      - coalesce((SELECT sum(a.amount) FROM payment_made_allocations a JOIN payments_made p ON p.id = a.payment_id WHERE a.bill_id = b.id AND p.date <= ?), 0)
      - coalesce((SELECT sum(a.amount) FROM vendor_credit_allocations a JOIN vendor_credits n ON n.id = a.vendor_credit_id WHERE a.bill_id = b.id AND a.date <= ? AND n.date <= ?), 0) AS open
    FROM bills b WHERE b.status != 'draft' AND b.date <= ?${only('b.contact_id')} ORDER BY b.due_date, b.date, b.id`, date, date, date, date).toArray()) {
    add(row.contact_id, { kind: 'bill', id: row.id, number: row.number, date: row.date, due_date: row.due_date, amount: row.open })
  }

  // The opening balance still open: the opening entries (a credit on the payable) less what payments and credits were applied to it.
  for (const row of sql.exec<{ contact_id: number; date: string; open: number }>(`SELECT e.contact_id, max(e.date) AS date,
      sum(e.credit - e.debit)
      - coalesce((SELECT sum(x.amount) FROM payment_made_allocations x JOIN payments_made p ON p.id = x.payment_id WHERE x.bill_id IS NULL AND p.contact_id = e.contact_id AND p.date <= ?), 0)
      - coalesce((SELECT sum(x.amount) FROM vendor_credit_allocations x JOIN vendor_credits n ON n.id = x.vendor_credit_id WHERE x.bill_id IS NULL AND n.contact_id = e.contact_id AND x.date <= ? AND n.date <= ?), 0) AS open
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE e.source_type = 'opening' AND ${PAYABLE} AND e.contact_id IS NOT NULL AND e.date <= ?${only('e.contact_id')} GROUP BY e.contact_id`, date, date, date, date).toArray()) {
    add(row.contact_id, { kind: 'opening', id: null, number: 'Saldo awal', date: row.date, due_date: null, amount: row.open })
  }

  // Payments made by the date, less what was applied to bills (or the opening balance) existing by then: credit we have with the vendor.
  for (const row of sql.exec<{ id: number; contact_id: number; number: string; date: string; left: number }>(`SELECT p.id, p.contact_id, p.number, p.date,
      p.amount - coalesce((SELECT sum(a.amount) FROM payment_made_allocations a WHERE a.payment_id = p.id AND (a.bill_id IS NULL OR a.bill_id IN (SELECT v.id FROM bills v WHERE v.date <= ?))), 0) AS left
    FROM payments_made p WHERE p.date <= ?${only('p.contact_id')} ORDER BY p.date, p.id`, date, date).toArray()) {
    add(row.contact_id, { kind: 'payment', id: row.id, number: row.number, date: row.date, due_date: null, amount: -row.left })
  }

  // Vendor credits by the date, less what was applied and refunded by then.
  for (const row of sql.exec<{ id: number; contact_id: number; number: string; date: string; left: number }>(`SELECT n.id, n.contact_id, n.number, n.date,
      n.total - coalesce((SELECT sum(a.amount) FROM vendor_credit_allocations a WHERE a.vendor_credit_id = n.id AND a.date <= ? AND (a.bill_id IS NULL OR a.bill_id IN (SELECT v.id FROM bills v WHERE v.date <= ?))), 0)
      - coalesce((SELECT sum(r.amount) FROM vendor_credit_refunds r WHERE r.vendor_credit_id = n.id AND r.date <= ?), 0) AS left
    FROM vendor_credits n WHERE n.date <= ?${only('n.contact_id')} ORDER BY n.date, n.id`, date, date, date, date).toArray()) {
    add(row.contact_id, { kind: 'vendor_credit', id: row.id, number: row.number, date: row.date, due_date: null, amount: -row.left })
  }

  const vendors: AgingVendor[] = [...lines.entries()].map(([contact, list]) => {
    const amounts = emptyAmounts()
    for (const line of list) amounts[line.bucket] += line.amount
    return { contact_id: contact, name: names.get(contact) ?? '', amounts, total: list.reduce((sum, line) => sum + line.amount, 0), lines: list }
  }).sort((a, b) => a.name.localeCompare(b.name, 'id'))
  const amounts = emptyAmounts()
  for (const vendor of vendors) for (const key of [...AGING_BUCKETS, 'credit'] as const) amounts[key] += vendor.amounts[key]
  return { date, vendors, amounts, total: vendors.reduce((sum, vendor) => sum + vendor.total, 0) }
}

/** Each vendor's payable before `from`, what grew and shrank it from `from` to `to`, and the balance at `to`. Vendors with nothing are left out unless `zero`. */
export function vendorBalances(sql: SqlStorage, period: ReportPeriod, zero = false): VendorBalances {
  const rows = sql.exec<VendorBalances['rows'][number]>(`SELECT c.id AS contact_id, c.display_name AS name,
      coalesce(sum(CASE WHEN e.date < ? THEN e.credit - e.debit END), 0) AS opening,
      coalesce(sum(CASE WHEN e.date >= ? THEN e.credit END), 0) AS increase,
      coalesce(sum(CASE WHEN e.date >= ? THEN e.debit END), 0) AS decrease,
      coalesce(sum(e.credit - e.debit), 0) AS closing
    FROM contacts c LEFT JOIN (SELECT e.* FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE ${PAYABLE} AND e.date <= ?) e ON e.contact_id = c.id
    WHERE c.kind = 'vendor' GROUP BY c.id ORDER BY c.display_name COLLATE NOCASE`, period.from, period.from, period.from, period.to).toArray()
  return { ...period, rows: zero ? rows : rows.filter((row) => row.opening !== 0 || row.increase !== 0 || row.decrease !== 0 || row.closing !== 0) }
}

/** A vendor's payable entries from `from` to `to` with a running balance (what we owe), and what is open at `to`. Null when there is no such vendor. */
export function vendorStatement(sql: SqlStorage, contactId: number, period: ReportPeriod): VendorStatement | null {
  const vendor = sql.exec<VendorStatement['vendor']>("SELECT id, display_name AS name, billing_address AS address, phone, npwp FROM contacts WHERE id = ? AND kind = 'vendor'", contactId).toArray()[0]
  if (!vendor) return null
  const opening = sql.exec<{ n: number }>(`SELECT coalesce(sum(e.credit - e.debit), 0) AS n FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE ${PAYABLE} AND e.contact_id = ? AND e.date < ?`, contactId, period.from).one().n
  let balance = opening
  const lines = sql.exec<{ date: string; source_type: string; source_id: number; number: string | null; memo: string; debit: number; credit: number }>(`SELECT e.date, e.source_type, e.source_id, ${SOURCE_NUMBER} AS number, e.memo, e.debit, e.credit
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE ${PAYABLE} AND e.contact_id = ? AND e.date BETWEEN ? AND ? ORDER BY e.date, e.id`, contactId, period.from, period.to).toArray()
    .map((line) => ({ date: line.date, source_type: line.source_type, source_id: line.source_id, number: line.number, memo: line.memo, increase: line.credit, decrease: line.debit, balance: (balance += line.credit - line.debit) }))
  const open = apAging(sql, period.to, contactId).vendors[0] ?? null
  return {
    ...period, vendor, opening, lines, closing: balance, open,
    increase: lines.reduce((sum, line) => sum + line.increase, 0), decrease: lines.reduce((sum, line) => sum + line.decrease, 0),
  }
}
