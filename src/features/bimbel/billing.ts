import { levelOf, type Level } from './contract'

// Tariffs and bills (SPEC 6.1, 6.2). Phase 2 needs the lookup and the one-bill insert for registration; phase 5 adds the rest.

export type Tariff = { id: number; amount: number }

/** The rate for a level and grade in the period starting `periodStart` (the first of a month): the latest `valid_from` not after it. */
export function tariffFor(sql: SqlStorage, grade: number, periodStart: string): Tariff | null {
  return sql.exec<Tariff>(`SELECT id, amount FROM bimbel_tariffs WHERE level = ? AND grade_min <= ? AND grade_max >= ? AND valid_from <= ?
    ORDER BY valid_from DESC, id DESC LIMIT 1`, levelOf(grade) as Level, grade, grade, periodStart).toArray()[0] ?? null
}

/** Inserts the bill of a student and month unless it exists (idempotent). Returns the id of the new bill, or null. */
export function insertBill(sql: SqlStorage, branchId: number, studentId: number, year: number, month: number, tariff: Tariff): number | null {
  return sql.exec<{ id: number }>(`INSERT INTO bimbel_bills (branch_id, student_id, year, month, amount, tariff_id) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, year, month) DO NOTHING RETURNING id`, branchId, studentId, year, month, tariff.amount, tariff.id).toArray()[0]?.id ?? null
}
