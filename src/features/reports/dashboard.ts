// The numbers of the home page that no plugin's own card shows (F6 S6). Runs inside the Durable Object.
import { ACCOUNT_TYPES } from '@/features/ledger/account-types'
import type { Refusal } from '@/features/ledger/contract'
import { NOT_SET_UP } from '@/features/ledger/contract'
import { SOURCE_NUMBER, getBooks } from '@/features/ledger/server'
import { todayIn } from '@/ui/period'
import type { Dashboard, DueItem } from './contract'
import { netProfit } from './engine'
import { addDays, addMonths, endOfMonth } from './periods'

const types = (root: string) => ACCOUNT_TYPES.filter((type) => type.root === root).map((type) => `'${type.key}'`).join(', ')

function dueSoon(sql: SqlStorage, table: 'invoices' | 'bills', today: string, until: string): { items: DueItem[]; count: number } {
  const balance = table === 'invoices' ? 'd.total - d.paid_total - d.credited_total - d.written_off_total' : 'd.total - d.paid_total - d.credited_total'
  const where = `WHERE d.status IN ('unpaid', 'partial') AND d.due_date BETWEEN ? AND ?`
  const items = sql.exec<DueItem>(`SELECT d.id, d.number, c.display_name AS contact_name, d.due_date, ${balance} AS balance FROM ${table} d JOIN contacts c ON c.id = d.contact_id
    ${where} ORDER BY d.due_date, d.id LIMIT 5`, today, until).toArray()
  const count = sql.exec<{ count: number }>(`SELECT count(*) AS count FROM ${table} d ${where}`, today, until).one().count
  return { items, count }
}

/** `now` is the clock (a test sets it); "today" is the date in the books' time zone. */
export function dashboard(sql: SqlStorage, now = new Date()): Dashboard | Refusal {
  const books = getBooks(sql)
  if (!books) return NOT_SET_UP
  const today = todayIn(books.timezone, now)
  const thisStart = `${today.slice(0, 7)}-01`
  const thisPeriod = { from: thisStart, to: endOfMonth(thisStart) }
  const lastStart = addMonths(thisStart, -1)
  const lastPeriod = { from: lastStart, to: endOfMonth(lastStart) }

  const first = addMonths(thisStart, -11)
  const rows = new Map(sql.exec<{ month: string; income: number; expense: number }>(`SELECT substr(e.date, 1, 7) AS month,
      coalesce(sum(CASE WHEN a.type IN (${types('income')}) THEN e.credit - e.debit END), 0) AS income,
      coalesce(sum(CASE WHEN a.type IN (${types('expense')}) THEN e.debit - e.credit END), 0) AS expense
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE e.date BETWEEN ? AND ? GROUP BY month`, first, thisPeriod.to).toArray().map((row) => [row.month, row]))
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = addMonths(first, index).slice(0, 7)
    return { month, income: rows.get(month)?.income ?? 0, expense: rows.get(month)?.expense ?? 0 }
  })

  const until = addDays(today, 7)
  const invoices = dueSoon(sql, 'invoices', today, until)
  const bills = dueSoon(sql, 'bills', today, until)
  const recent = sql.exec<Dashboard['recent'][number]>(`SELECT e.source_type, e.source_id, ${SOURCE_NUMBER} AS number, min(e.date) AS date, max(e.posted_at) AS posted_at, sum(e.debit) AS amount
    FROM ledger_entries e WHERE e.posted_at IS NOT NULL GROUP BY e.source_type, e.source_id ORDER BY max(e.posted_at) DESC, max(e.id) DESC LIMIT 10`).toArray()

  return {
    today,
    profit: { thisMonth: netProfit(sql, thisPeriod.from, thisPeriod.to), lastMonth: netProfit(sql, lastPeriod.from, lastPeriod.to), thisPeriod, lastPeriod },
    months,
    dueSoon: { invoices: invoices.items, invoiceCount: invoices.count, bills: bills.items, billCount: bills.count },
    recent,
  }
}
