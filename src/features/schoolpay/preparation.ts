import { allow, today } from './access'
import { isError, type NextYearStatus, type Preparation, type SchoolpayError } from './contract'
import { generateYear, uninvoicedCount } from './invoices'
import { activeYearId } from './masters'
import { copyableScholarships } from './scholarships'

// "Persiapan tahun ajaran" (docs/school-payment/UX-IA-REVIEW.md §10): how far the year after the active one is
// prepared. The school starts in January, when registration opens, while the active year still runs. Only reads:
// each step writes through the method that owns it (classes, types, promotion, invoices, activation).

/** The year after the one starting `activeStart`. `late`: on `day` the active year has already ended. */
export function nextYearStatus(sql: SqlStorage, activeStart: number, day: string): NextYearStatus {
  return yearStatus(sql, activeStart + 1, day >= `${activeStart + 1}-07-01`)
}

/** How far the year starting `start` is set up: classes, active types, students with a class, students still to invoice. */
export function yearStatus(sql: SqlStorage, start: number, late: boolean): NextYearStatus {
  const name = `${start}/${start + 1}`
  const year = sql.exec<{ id: number }>('SELECT id FROM schoolpay_academic_years WHERE start_year = ?', start).toArray()[0]
  if (!year) return { id: null, name, classes: 0, types: 0, students: 0, uninvoiced: 0, late }
  const count = (query: string) => sql.exec<{ n: number }>(query, year.id).one().n
  return {
    id: year.id, name, late,
    classes: count('SELECT count(*) AS n FROM schoolpay_classes WHERE year_id = ?'),
    types: count('SELECT count(*) AS n FROM schoolpay_payment_types WHERE year_id = ? AND active = 1'),
    students: count(`SELECT count(*) AS n FROM schoolpay_enrollments e JOIN schoolpay_students s ON s.id = e.student_id
      WHERE e.year_id = ? AND e.class_id IS NOT NULL AND s.status = 'aktif' AND s.archived_at IS NULL`),
    uninvoiced: uninvoicedCount(sql, year.id),
  }
}

/**
 * The class of the next year a class's students move up to: same name with the grade number raised (7A → 8A), else the
 * only class one grade up. Null when there is no clear choice (the last grade, for one).
 */
function suggestion(from: { name: string; grade: number }, targets: { id: number; name: string; grade: number }[]): number | null {
  const up = targets.filter(target => target.grade === from.grade + 1)
  const renamed = from.name.replace(String(from.grade), String(from.grade + 1)).toLowerCase()
  return (up.find(target => target.name.toLowerCase() === renamed) ?? (up.length === 1 ? up[0] : undefined))?.id ?? null
}

/** Everything the checklist shows. Bendahara only. */
export function preparation(sql: SqlStorage, userId: number): Preparation | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const activeId = activeYearId(sql)
  if (activeId === null) return { active: null, next: null, classes: [], targets: [], generation: null, scholarships: 0, scholarshipsToCopy: { total: 0, copyable: 0 }, activeTypes: 0 }
  const active = sql.exec<{ id: number; name: string; start_year: number }>('SELECT id, name, start_year FROM schoolpay_academic_years WHERE id = ?', activeId).one()
  const next = nextYearStatus(sql, active.start_year, today(sql))
  const targets = next.id === null ? [] : sql.exec<{ id: number; name: string; grade: number }>('SELECT id, name, grade FROM schoolpay_classes WHERE year_id = ? ORDER BY grade, name COLLATE NOCASE', next.id).toArray()
  const classes = sql.exec<{ id: number; name: string; grade: number; students: number; waiting: number }>(`SELECT c.id, c.name, c.grade,
      count(s.id) AS students, count(s.id) - count(ne.student_id) AS waiting
    FROM schoolpay_classes c
    LEFT JOIN schoolpay_enrollments e ON e.class_id = c.id
    LEFT JOIN schoolpay_students s ON s.id = e.student_id AND s.status = 'aktif' AND s.archived_at IS NULL
    LEFT JOIN schoolpay_enrollments ne ON ne.student_id = s.id AND ne.year_id = ? AND ne.class_id IS NOT NULL
    WHERE c.year_id = ? GROUP BY c.id ORDER BY c.grade, c.name COLLATE NOCASE`, next.id ?? 0, activeId).toArray()
  const generation = next.id === null ? null : generateYear(sql, userId, next.id, false)
  const copyable = next.id === null ? null : copyableScholarships(sql, next.id)
  return {
    active: { id: active.id, name: active.name }, next, targets,
    classes: classes.map(row => ({ id: row.id, name: row.name, grade: row.grade, students: row.students, waiting: row.waiting, suggestedToId: suggestion(row, targets) })),
    generation: generation && !isError(generation) ? generation : null,
    scholarships: next.id === null ? 0 : sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_scholarships x JOIN schoolpay_payment_types t ON t.id = x.type_id WHERE t.year_id = ?', next.id).one().n,
    scholarshipsToCopy: copyable ? { total: copyable.total, copyable: copyable.rows.length } : { total: 0, copyable: 0 },
    activeTypes: sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_payment_types WHERE year_id = ?', activeId).one().n,
  }
}
