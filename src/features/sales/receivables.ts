// Receivables reports: the aging of what customers owe, each customer's balance over a period, and a customer's
// statement. Runs inside the Db Durable Object; reads only. Everything is rebuilt from the documents' dates as of the
// date asked, so the totals agree with the receivable account's balance at that date (AC-F3-05):
//   balance = invoices + opening + refunds - payments - credit notes - write-offs, each dated on or before the date.
// An invoice's open amount takes only the payments, credit applications, and write-offs dated by then. A payment's or
// credit note's leftover is what is not applied to something that already exists at the date.
import { showDate, type ReportPeriod } from '@/features/ledger/contract'
import { getBooks, SOURCE_NUMBER } from '@/features/ledger/server'
import { formatNumber } from '@/ui/number'
import { todayIn } from '@/ui/period'
import { invoiceCounts } from './invoices'
import { type AgingCustomer, type AgingLine, type ArAging, type CustomerBalances, type CustomerStatement, type ReceivablesHome, type SalesHit, type SalesHitKind, type StatementLine } from './contract'
import { agingBucket, AGING_BUCKETS, type AgingAmounts } from '@/features/ledger/aging'

const RECEIVABLE = "a.type = 'accounts-receivable'"
const emptyAmounts = (): AgingAmounts => ({ current: 0, d30: 0, d60: 0, d90: 0, over90: 0, credit: 0 })

/** Umur piutang as of `date` for every customer (or only `contactId`): what each owes by age, and the credit not yet applied. */
export function arAging(sql: SqlStorage, date: string, contactId: number | null = null): ArAging {
  const only = (column: string) => (contactId === null ? '' : ` AND ${column} = ${Number(contactId)}`)
  const names = new Map<number, string>()
  const lines = new Map<number, AgingLine[]>()
  const add = (contact: number, line: Omit<AgingLine, 'bucket'> & { bucket?: AgingLine['bucket'] }) => {
    if (line.amount === 0) return
    const bucket = line.bucket ?? (line.amount < 0 ? 'credit' : line.due_date === null ? 'over90' : agingBucket(line.due_date, date))
    lines.set(contact, [...(lines.get(contact) ?? []), { ...line, bucket }])
  }
  for (const row of sql.exec<{ id: number; name: string }>('SELECT id, display_name AS name FROM contacts').toArray()) names.set(row.id, row.name)

  // Invoices posted by the date, less what was paid, credited, and written off by then.
  for (const row of sql.exec<{ id: number; contact_id: number; number: string; date: string; due_date: string; open: number }>(`SELECT i.id, i.contact_id, i.number, i.date, i.due_date,
      i.total
      - coalesce((SELECT sum(a.amount) FROM payment_received_allocations a JOIN payments_received p ON p.id = a.payment_id WHERE a.invoice_id = i.id AND p.date <= ?), 0)
      - coalesce((SELECT sum(a.amount) FROM credit_note_allocations a JOIN credit_notes n ON n.id = a.credit_note_id WHERE a.invoice_id = i.id AND a.date <= ? AND n.date <= ?), 0)
      - coalesce((SELECT sum(w.amount) FROM invoice_write_offs w WHERE w.invoice_id = i.id AND w.date <= ?), 0) AS open
    FROM invoices i WHERE i.status != 'draft' AND i.date <= ?${only('i.contact_id')} ORDER BY i.due_date, i.date, i.id`, date, date, date, date, date).toArray()) {
    add(row.contact_id, { kind: 'invoice', id: row.id, number: row.number, date: row.date, due_date: row.due_date, amount: row.open })
  }

  // The opening balance still open: the opening entries less what payments and credit notes were applied to it.
  for (const row of sql.exec<{ contact_id: number; date: string; open: number }>(`SELECT e.contact_id, max(e.date) AS date,
      sum(e.debit - e.credit)
      - coalesce((SELECT sum(x.amount) FROM payment_received_allocations x JOIN payments_received p ON p.id = x.payment_id WHERE x.invoice_id IS NULL AND p.contact_id = e.contact_id AND p.date <= ?), 0)
      - coalesce((SELECT sum(x.amount) FROM credit_note_allocations x JOIN credit_notes n ON n.id = x.credit_note_id WHERE x.invoice_id IS NULL AND n.contact_id = e.contact_id AND x.date <= ? AND n.date <= ?), 0) AS open
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE e.source_type = 'opening' AND ${RECEIVABLE} AND e.contact_id IS NOT NULL AND e.date <= ?${only('e.contact_id')} GROUP BY e.contact_id`, date, date, date, date).toArray()) {
    add(row.contact_id, { kind: 'opening', id: null, number: 'Saldo awal', date: row.date, due_date: null, amount: row.open })
  }

  // Payments received by the date, less what was applied to invoices (or the opening balance) existing by then.
  for (const row of sql.exec<{ id: number; contact_id: number; number: string; date: string; left: number }>(`SELECT p.id, p.contact_id, p.number, p.date,
      p.amount - coalesce((SELECT sum(a.amount) FROM payment_received_allocations a WHERE a.payment_id = p.id AND (a.invoice_id IS NULL OR a.invoice_id IN (SELECT v.id FROM invoices v WHERE v.date <= ?))), 0) AS left
    FROM payments_received p WHERE p.date <= ?${only('p.contact_id')} ORDER BY p.date, p.id`, date, date).toArray()) {
    add(row.contact_id, { kind: 'payment', id: row.id, number: row.number, date: row.date, due_date: null, amount: -row.left })
  }

  // Credit notes by the date, less what was applied and refunded by then.
  for (const row of sql.exec<{ id: number; contact_id: number; number: string; date: string; left: number }>(`SELECT n.id, n.contact_id, n.number, n.date,
      n.total - coalesce((SELECT sum(a.amount) FROM credit_note_allocations a WHERE a.credit_note_id = n.id AND a.date <= ? AND (a.invoice_id IS NULL OR a.invoice_id IN (SELECT v.id FROM invoices v WHERE v.date <= ?))), 0)
      - coalesce((SELECT sum(r.amount) FROM credit_note_refunds r WHERE r.credit_note_id = n.id AND r.date <= ?), 0) AS left
    FROM credit_notes n WHERE n.date <= ?${only('n.contact_id')} ORDER BY n.date, n.id`, date, date, date, date).toArray()) {
    add(row.contact_id, { kind: 'credit_note', id: row.id, number: row.number, date: row.date, due_date: null, amount: -row.left })
  }

  const customers: AgingCustomer[] = [...lines.entries()].map(([contact, list]) => {
    const amounts = emptyAmounts()
    for (const line of list) amounts[line.bucket] += line.amount
    return { contact_id: contact, name: names.get(contact) ?? '', amounts, total: list.reduce((sum, line) => sum + line.amount, 0), lines: list }
  }).sort((a, b) => a.name.localeCompare(b.name, 'id'))
  const amounts = emptyAmounts()
  for (const customer of customers) for (const key of [...AGING_BUCKETS, 'credit'] as const) amounts[key] += customer.amounts[key]
  return { date, customers, amounts, total: customers.reduce((sum, customer) => sum + customer.total, 0) }
}

/** Each customer's receivable before `from`, the debits and credits from `from` to `to`, and the balance at `to`. Customers with nothing are left out unless `zero`. */
export function customerBalances(sql: SqlStorage, period: ReportPeriod, zero = false): CustomerBalances {
  const rows = sql.exec<CustomerBalances['rows'][number]>(`SELECT c.id AS contact_id, c.display_name AS name,
      coalesce(sum(CASE WHEN e.date < ? THEN e.debit - e.credit END), 0) AS opening,
      coalesce(sum(CASE WHEN e.date >= ? THEN e.debit END), 0) AS debit,
      coalesce(sum(CASE WHEN e.date >= ? THEN e.credit END), 0) AS credit,
      coalesce(sum(e.debit - e.credit), 0) AS closing
    FROM contacts c LEFT JOIN (SELECT e.* FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE ${RECEIVABLE} AND e.date <= ?) e ON e.contact_id = c.id
    WHERE c.kind = 'customer' GROUP BY c.id ORDER BY c.display_name COLLATE NOCASE`, period.from, period.from, period.from, period.to).toArray()
  return { ...period, rows: zero ? rows : rows.filter((row) => row.opening !== 0 || row.debit !== 0 || row.credit !== 0 || row.closing !== 0) }
}

/** A customer's receivable entries from `from` to `to` with a running balance, and what is open at `to`. Null when there is no such customer. */
export function customerStatement(sql: SqlStorage, contactId: number, period: ReportPeriod): CustomerStatement | null {
  const customer = sql.exec<CustomerStatement['customer']>("SELECT id, display_name AS name, billing_address AS address, phone, npwp FROM contacts WHERE id = ? AND kind = 'customer'", contactId).toArray()[0]
  if (!customer) return null
  const opening = sql.exec<{ n: number }>(`SELECT coalesce(sum(e.debit - e.credit), 0) AS n FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE ${RECEIVABLE} AND e.contact_id = ? AND e.date < ?`, contactId, period.from).one().n
  let balance = opening
  const lines = sql.exec<Omit<StatementLine, 'balance'>>(`SELECT e.date, e.source_type, e.source_id, ${SOURCE_NUMBER} AS number, e.memo, e.debit, e.credit
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE ${RECEIVABLE} AND e.contact_id = ? AND e.date BETWEEN ? AND ? ORDER BY e.date, e.id`, contactId, period.from, period.to).toArray()
    .map((line) => ({ ...line, balance: (balance += line.debit - line.credit) }))
  const open = arAging(sql, period.to, contactId).customers[0] ?? null
  return {
    ...period, customer, opening, lines, closing: balance, open,
    debit: lines.reduce((sum, line) => sum + line.debit, 0), credit: lines.reduce((sum, line) => sum + line.credit, 0),
  }
}

/** The home page's receivables: totals today and the oldest overdue invoices. Null before the books are set up. */
export function receivablesHome(sql: SqlStorage): ReceivablesHome | null {
  const books = getBooks(sql)
  if (!books) return null
  const today = todayIn(books.timezone)
  const counts = invoiceCounts(sql)
  const overdue = sql.exec<ReceivablesHome['overdue'][number]>(`SELECT i.id, i.number, c.display_name AS contact_name, i.due_date, i.total - i.paid_total - i.credited_total - i.written_off_total AS balance
    FROM invoices i JOIN contacts c ON c.id = i.contact_id WHERE i.status IN ('unpaid', 'partial') AND i.due_date < ? ORDER BY i.due_date, i.id LIMIT 5`, today).toArray()
  return { today, total: arAging(sql, today).total, openCount: counts.open, openBalance: counts.openBalance, overdueCount: counts.overdue, overdueBalance: counts.overdueBalance, overdue }
}

const SEARCH_LIMIT = 4
const SEARCHED: { kind: SalesHitKind; sql: string }[] = [
  { kind: 'invoice', sql: "SELECT d.id, d.number, d.date, d.total, d.reference, c.display_name AS contact FROM invoices d JOIN contacts c ON c.id = d.contact_id" },
  { kind: 'estimate', sql: "SELECT d.id, d.number, d.date, d.total, d.reference, c.display_name AS contact FROM estimates d JOIN contacts c ON c.id = d.contact_id" },
  { kind: 'receipt', sql: "SELECT d.id, d.number, d.date, d.total, d.reference, coalesce(c.display_name, '') AS contact FROM sales_receipts d LEFT JOIN contacts c ON c.id = d.contact_id" },
  { kind: 'payment', sql: "SELECT d.id, d.number, d.date, d.amount AS total, d.reference, c.display_name AS contact FROM payments_received d JOIN contacts c ON c.id = d.contact_id" },
  { kind: 'credit_note', sql: "SELECT d.id, d.number, d.date, d.total, d.reference, c.display_name AS contact FROM credit_notes d JOIN contacts c ON c.id = d.contact_id" },
]

/** Sales documents for the command palette: by number, reference, or customer name, the latest few of each kind. */
export function searchSales(sql: SqlStorage, query: string): SalesHit[] {
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const books = getBooks(sql)
  const decimals = books ? sql.exec<{ precision: number }>('SELECT precision FROM currencies WHERE code = ?', books.base_currency).toArray()[0]?.precision ?? 0 : 0
  return SEARCHED.flatMap(({ kind, sql: select }) => sql.exec<{ id: number; number: string; date: string; total: number; reference: string; contact: string }>(
    `${select} WHERE d.number LIKE ?1 ESCAPE '\\' OR d.reference LIKE ?1 ESCAPE '\\' OR c.display_name LIKE ?1 ESCAPE '\\' ORDER BY d.date DESC, d.id DESC LIMIT ${SEARCH_LIMIT}`, like).toArray()
    .map((row) => ({ kind, id: row.id, label: row.number, description: [row.contact, showDate(row.date), formatNumber(row.total, { decimals })].filter(Boolean).join(' · ') })))
}
