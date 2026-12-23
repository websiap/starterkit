import type { ArrearsRow } from './contract'
import { daysBetween } from './time'

// `Umur piutang` (SPEC 6.17): the rows of `Tunggakan` by how many days late, so both always have the same total.

/** The last day of each column but the last, which has no end. */
const LIMITS = [30, 60, 90]
export const AGES = ['1–30 hari', '31–60 hari', '61–90 hari', 'Lebih dari 90']

export type AgeingRow = Pick<ArrearsRow, 'studentId' | 'studentName' | 'branchName'> & { /** One per column of `AGES`. */ amounts: number[]; total: number }

/** Counted from the day after the due date until `today`, the highest total first. */
export const ageing = (rows: ArrearsRow[], today: string): AgeingRow[] => rows.map(({ studentId, studentName, branchName, invoices, owed }) => {
  const amounts = AGES.map(() => 0)
  for (const invoice of invoices) {
    const late = daysBetween(invoice.dueOn, today), index = LIMITS.findIndex(limit => late <= limit)
    amounts[index < 0 ? LIMITS.length : index]! += invoice.owed
  }
  return { studentId, studentName, branchName, amounts, total: owed }
}).sort((a, b) => b.total - a.total)
