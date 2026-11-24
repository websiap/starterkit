import { actorOf, allow } from './access'
import { writeAudit } from './audit'
import { LEVELS, conflict, isError, notFound, parseTariff, type BimbelError, type Level, type Tariff, type TariffInput } from './contract'

// The tariff matrix (SPEC 6.1). Central admin only. A row a bill uses is never edited or deleted: a change adds a row
// with a later `valid_from`.

type Row = { id: number; level: Level; grade_min: number; grade_max: number; amount: number; valid_from: string; used: number }

const SELECT = `SELECT t.id, t.level, t.grade_min, t.grade_max, t.amount, t.valid_from,
  EXISTS (SELECT 1 FROM bimbel_bills b WHERE b.tariff_id = t.id) AS used FROM bimbel_tariffs t`

const tariff = (row: Row): Tariff => ({ id: row.id, level: row.level, gradeMin: row.grade_min, gradeMax: row.grade_max, amount: row.amount, validFrom: row.valid_from, used: row.used === 1 })

export function listTariffs(sql: SqlStorage, userId: number): { items: Tariff[]; missingLevels: Level[] } | BimbelError {
  const denied = allow(actorOf(sql, userId), 'pusat')
  if (denied) return denied
  const items = sql.exec<Row>(`${SELECT} ORDER BY CASE t.level WHEN 'TK' THEN 0 WHEN 'SD' THEN 1 WHEN 'SMP' THEN 2 ELSE 3 END, t.valid_from DESC, t.grade_min`).toArray().map(tariff)
  return { items, missingLevels: missingLevels(sql) }
}

/** Levels with no tariff row at all (the dashboard warns while any is missing). */
export function missingLevels(sql: SqlStorage): Level[] {
  const have = new Set(sql.exec<{ level: Level }>('SELECT DISTINCT level FROM bimbel_tariffs').toArray().map(row => row.level))
  return LEVELS.filter(level => !have.has(level))
}

/** Two rows of one level with the same `valid_from` must not share a grade. */
function clash(sql: SqlStorage, input: TariffInput, exceptId: number): BimbelError | null {
  const other = sql.exec<{ grade_min: number; grade_max: number }>('SELECT grade_min, grade_max FROM bimbel_tariffs WHERE level = ? AND valid_from = ? AND id <> ? AND grade_min <= ? AND grade_max >= ?',
    input.level, input.validFrom, exceptId, input.gradeMax, input.gradeMin).toArray()[0]
  return other ? conflict(`Rentang kelas bertumpuk dengan tarif ${input.level} kelas ${other.grade_min}–${other.grade_max} yang berlaku dari bulan yang sama.`) : null
}

export function createTariff(sql: SqlStorage, userId: number, value: unknown): Tariff | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const input = parseTariff(value)
  if (isError(input)) return input
  const problem = clash(sql, input, 0)
  if (problem) return problem
  const id = sql.exec<{ id: number }>('INSERT INTO bimbel_tariffs (level, grade_min, grade_max, amount, valid_from) VALUES (?, ?, ?, ?, ?) RETURNING id', input.level, input.gradeMin, input.gradeMax, input.amount, input.validFrom).one().id
  writeAudit(sql, actor, { action: 'Tarif dibuat', detail: { ...input, id } })
  return tariff(sql.exec<Row>(`${SELECT} WHERE t.id = ?`, id).one())
}

export function updateTariff(sql: SqlStorage, userId: number, id: number, value: unknown): Tariff | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const current = sql.exec<Row>(`${SELECT} WHERE t.id = ?`, id).toArray()[0]
  if (!current) return notFound('Tarif')
  if (current.used === 1) return conflict('Tarif ini sudah dipakai tagihan dan tidak dapat diubah. Tambahkan tarif baru dengan tanggal berlaku yang lebih baru.')
  const input = parseTariff(value)
  if (isError(input)) return input
  const problem = clash(sql, input, id)
  if (problem) return problem
  sql.exec('UPDATE bimbel_tariffs SET level = ?, grade_min = ?, grade_max = ?, amount = ?, valid_from = ? WHERE id = ?', input.level, input.gradeMin, input.gradeMax, input.amount, input.validFrom, id)
  writeAudit(sql, actor, { action: 'Tarif diubah', detail: { ...input, id } })
  return tariff(sql.exec<Row>(`${SELECT} WHERE t.id = ?`, id).one())
}

export function deleteTariff(sql: SqlStorage, userId: number, id: number): { ok: true } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const current = sql.exec<Row>(`${SELECT} WHERE t.id = ?`, id).toArray()[0]
  if (!current) return notFound('Tarif')
  if (current.used === 1) return conflict('Tarif ini sudah dipakai tagihan dan tidak dapat dihapus.')
  sql.exec('DELETE FROM bimbel_tariffs WHERE id = ?', id)
  writeAudit(sql, actor, { action: 'Tarif dihapus', detail: { id, level: current.level, amount: current.amount } })
  return { ok: true }
}

