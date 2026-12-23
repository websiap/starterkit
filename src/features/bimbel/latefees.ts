import { getSetting } from '@/features/settings/read'
import { applyBalance } from './balance'
import { businessToday } from './defaults'
import { nextNumber } from './invoices'
import { addDays } from './time'
import { waitingInvoices } from './transfers'

// The late fee (SPEC 6.13): a separate invoice, at most one per invoice ever. `late_of` ties it to the invoice it is for and
// is unique, so running again or late cannot issue it twice. The alarm in autobilling.ts runs this every night while it is on.

export const LATE_CATEGORY = 'Denda'

/** Issues the late fees that are due today. Returns how many. */
export function issueLateFees(sql: SqlStorage): number {
  const fee = getSetting(sql, 'bimbel.lateFee')
  if (!fee) return 0
  const today = businessToday(sql)
  const waiting = waitingInvoices(sql)
  // Open invoices whose grace has passed, from the day the fee was turned on.
  const late = sql.exec<{ id: number; number: string; student_id: number; branch_id: number; code: string }>(`SELECT x.id, x.number, x.student_id, x.branch_id, b.code
    FROM bimbel_invoices x JOIN bimbel_students s ON s.id = x.student_id JOIN bimbel_branches b ON b.id = x.branch_id
    WHERE x.owed > 0 AND x.due_on >= ? AND x.due_on < ? AND x.late_of IS NULL AND s.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM bimbel_invoices f WHERE f.late_of = x.id)
    ORDER BY x.due_on, x.id`, getSetting(sql, 'bimbel.lateFeeSince'), addDays(today, -getSetting(sql, 'bimbel.graceDays'))).toArray().filter(invoice => !waiting.has(invoice.id))
  for (const invoice of late) {
    const { id } = sql.exec<{ id: number }>('INSERT INTO bimbel_invoices (number, branch_id, student_id, issued_on, due_on, total, owed, late_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
      nextNumber(sql, { id: invoice.branch_id, code: invoice.code }, today), invoice.branch_id, invoice.student_id, today, today, fee, fee, invoice.id).one()
    sql.exec('INSERT INTO bimbel_invoice_lines (invoice_id, category, description, unit_price, amount) VALUES (?, ?, ?, ?, ?)', id, LATE_CATEGORY, `Denda keterlambatan ${invoice.number}`, fee, fee)
    applyBalance(sql, { id: invoice.student_id, branch_id: invoice.branch_id }, [id])
  }
  return late.length
}
