import { actorOf, allow, branchOf, scopeBranch, type Actor } from './access'
import { writeAudit } from './audit'
import { businessToday } from './defaults'
import {
  asRecord, conflict, gradeRange, invalid, isError, notFound, parseFeeItem, parsePlan, parsePrice, parseProgram, rupiah,
  type BimbelError, type FeeItem, type FeeItemInput, type FeePrice, type PriceInput, type Program, type ProgramList, type Unpriced,
} from './contract'
import { activeDiscounts } from './discounts'
import { monthKey, monthLabel, type Plan } from './periods'

// Programs, their fee items and price lists (SPEC 6.1). The central admin changes them; a branch admin reads the programs
// of the own branch to enroll. A program or fee item is only deactivated. What an enrollment copied is locked: the plan of
// its fee item, and the price row whose amount it took.

type ProgramRow = { id: number; branch_id: number | null; branch_name: string | null; name: string; active: number; students: number }
type ItemRow = { id: number; program_id: number; name: string; category: string; plan_type: string; params: string; required: number; active: number }
type PriceRow = { id: number; fee_item_id: number; grade_min: number; grade_max: number; amount: number; valid_from: string }

const ITEM = 'SELECT id, program_id, name, category, plan_type, params, required, active FROM bimbel_fee_items'
const PRICE = 'SELECT id, fee_item_id, grade_min, grade_max, amount, valid_from FROM bimbel_fee_prices'

/** The plan of a stored fee item or enrollment fee. Rows are written by this plugin only, so a bad one is a bug. */
export function planOf(row: { plan_type: string; params: string }): Plan {
  const plan = parsePlan(row.plan_type, JSON.parse(row.params))
  if (isError(plan)) throw new Error(`Bad fee plan: ${plan.error}`)
  return plan
}

/** The price of a fee item for a grade in a month: the row whose range has the grade, with the latest `valid_from` not after it. */
export function priceFor(sql: SqlStorage, itemId: number, grade: number, month: string): number | null {
  return sql.exec<{ amount: number }>('SELECT amount FROM bimbel_fee_prices WHERE fee_item_id = ? AND valid_from <= ? AND grade_min <= ? AND grade_max >= ? ORDER BY valid_from DESC, id DESC LIMIT 1',
    itemId, `${month}-01`, grade, grade).toArray()[0]?.amount ?? null
}

/** What enrollments copied: the fee items in use, and `item:amount` of each price taken. */
function copied(sql: SqlStorage, itemId?: number): { items: Set<number>; prices: Set<string> } {
  const rows = sql.exec<{ item: number; amount: number | null; next: number | null }>(`SELECT DISTINCT fee_item_id AS item, amount, next_amount AS next FROM bimbel_enrollment_fees ${itemId ? 'WHERE fee_item_id = ?' : ''}`, ...(itemId ? [itemId] : [])).toArray()
  return { items: new Set(rows.map(row => row.item)), prices: new Set(rows.flatMap(row => [row.amount, row.next].filter(amount => amount !== null).map(amount => `${row.item}:${amount}`))) }
}

/** Fees of active enrollments without a price: reported until the central admin adds one, never billed (SPEC 6.4). */
export const unpriced = (sql: SqlStorage, branchId: number | null) => sql.exec<Unpriced>(`SELECT s.name AS studentName, i.name AS feeName, f.fee_item_id AS feeItemId, s.grade
  FROM bimbel_enrollment_fees f JOIN bimbel_enrollments e ON e.id = f.enrollment_id JOIN bimbel_students s ON s.id = e.student_id JOIN bimbel_fee_items i ON i.id = f.fee_item_id
  WHERE f.amount IS NULL AND e.status = 'aktif' AND s.archived_at IS NULL ${branchId ? 'AND e.branch_id = ?' : ''} ORDER BY s.name COLLATE NOCASE, i.sort`, ...(branchId ? [branchId] : [])).toArray()

/** Programs in the actor's reach, with their fee items and prices. A branch admin gets the active ones of the own branch. */
export function listPrograms(sql: SqlStorage, userId: number, branchId: number | null): ProgramList | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat', 'cabang')
  if (denied) return denied
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const branch = scope.branch?.id ?? null
  const programs = sql.exec<ProgramRow>(`SELECT p.id, p.branch_id, b.name AS branch_name, p.name, p.active,
      (SELECT count(*) FROM bimbel_enrollments e WHERE e.program_id = p.id AND e.status = 'aktif' ${branch ? 'AND e.branch_id = ?' : ''}) AS students
    FROM bimbel_programs p LEFT JOIN bimbel_branches b ON b.id = p.branch_id
    WHERE 1 = 1 ${branch ? 'AND (p.branch_id IS NULL OR p.branch_id = ?)' : ''} ${actor.role === 'pusat' ? '' : 'AND p.active = 1'} ORDER BY p.active DESC, p.id`, ...(branch ? [branch, branch] : [])).toArray()
  const items = sql.exec<ItemRow>(`${ITEM} ORDER BY sort, id`).toArray()
  const prices = sql.exec<PriceRow>(`${PRICE} ORDER BY valid_from DESC, grade_min`).toArray()
  const used = actor.role === 'pusat' ? copied(sql) : null // only the page of the central admin shows what is locked
  const price = (row: PriceRow): FeePrice => ({ id: row.id, gradeMin: row.grade_min, gradeMax: row.grade_max, amount: row.amount, validFrom: row.valid_from, used: used?.prices.has(`${row.fee_item_id}:${row.amount}`) ?? true })
  const item = (row: ItemRow): FeeItem => ({
    ...planOf(row), id: row.id, programId: row.program_id, name: row.name, category: row.category, required: row.required === 1, active: row.active === 1,
    used: used?.items.has(row.id) ?? true, prices: prices.filter(entry => entry.fee_item_id === row.id).map(price),
  })
  return {
    items: programs.map(row => ({
      id: row.id, name: row.name, branchId: row.branch_id, branchName: row.branch_name, active: row.active === 1, students: row.students,
      items: items.filter(entry => entry.program_id === row.id && (actor.role === 'pusat' || entry.active === 1)).map(item),
    })),
    discounts: activeDiscounts(sql),
    unpriced: actor.role === 'pusat' ? unpriced(sql, branch) : [],
  }
}

function central(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat') ?? actor
}

type Saved = { id: number }

const nameTaken = (sql: SqlStorage, name: string, exceptId: number) => sql.exec('SELECT 1 FROM bimbel_programs WHERE name = ? COLLATE NOCASE AND id <> ?', name, exceptId).toArray().length > 0

export function createProgram(sql: SqlStorage, userId: number, value: unknown): Saved | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const input = parseProgram(value)
  if (isError(input)) return input
  if (input.branchId !== null && !branchOf(sql, input.branchId)) return notFound('Cabang')
  if (nameTaken(sql, input.name, 0)) return conflict('Nama program sudah dipakai.')
  const id = sql.exec<Saved>('INSERT INTO bimbel_programs (name, branch_id, active) VALUES (?, ?, ?) RETURNING id', input.name, input.branchId, input.active ? 1 : 0).one().id
  writeAudit(sql, actor, { action: 'Program dibuat', branchId: input.branchId, detail: { programId: id, name: input.name } })
  return { id }
}

/** Name, branch and `active`. Enrollments of a deactivated program, or one moved to another branch, go on. */
export function updateProgram(sql: SqlStorage, userId: number, id: number, value: unknown): Saved | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const current = sql.exec<{ name: string; branch_id: number | null; active: number }>('SELECT name, branch_id, active FROM bimbel_programs WHERE id = ?', id).toArray()[0]
  if (!current) return notFound('Program')
  const input = parseProgram(value)
  if (isError(input)) return input
  if (input.branchId !== null && !branchOf(sql, input.branchId)) return notFound('Cabang')
  if (nameTaken(sql, input.name, id)) return conflict('Nama program sudah dipakai.')
  sql.exec('UPDATE bimbel_programs SET name = ?, branch_id = ?, active = ? WHERE id = ?', input.name, input.branchId, input.active ? 1 : 0, id)
  const switched = input.active !== (current.active === 1)
  writeAudit(sql, actor, { action: switched ? (input.active ? 'Program diaktifkan' : 'Program dinonaktifkan') : 'Program diubah', branchId: input.branchId, detail: { programId: id, before: { name: current.name, branchId: current.branch_id }, name: input.name, branchId: input.branchId } })
  return { id }
}

// ---------- Fee items ----------

/** An instalment plan needs a total above its DP. */
const dpProblem = (plan: Plan, amounts: number[]): BimbelError | null =>
  plan.planType === 'installment' && plan.params.dp > 0 && amounts.some(amount => plan.params.dp >= amount) ? invalid('DP harus lebih kecil dari harga total.', { dp: 'DP harus lebih kecil dari harga total.' }) : null

/** Nobody could enroll in a program with two required fees that count lessons, packages or visits: an enrollment has one. */
function packProblem(sql: SqlStorage, programId: number, input: FeeItemInput, exceptId: number): BimbelError | null {
  if ((input.plan.planType !== 'credit' && input.plan.planType !== 'usage') || !input.required || !input.active) return null
  const other = sql.exec<{ plan_type: string }>("SELECT plan_type FROM bimbel_fee_items WHERE program_id = ? AND plan_type IN ('credit', 'usage') AND required = 1 AND active = 1 AND id <> ?", programId, exceptId).toArray()[0]
  return other ? conflict(`Program ini sudah punya ${other.plan_type === 'credit' ? 'paket sesi' : 'biaya per kedatangan'} yang wajib. Jadikan salah satunya pilihan.`) : null
}

const itemDetail = (input: FeeItemInput) => ({ name: input.name, category: input.category, planType: input.plan.planType, params: input.plan.params, required: input.required, active: input.active })

/** A fee item with its first price, `{ …, amount, validFrom? }`: for all grades, from this month unless said otherwise. */
export function createItem(sql: SqlStorage, userId: number, programId: number, value: unknown): Saved | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  if (!sql.exec('SELECT 1 FROM bimbel_programs WHERE id = ?', programId).toArray().length) return notFound('Program')
  const input = parseFeeItem(value)
  if (isError(input)) return input
  const raw = asRecord(value)!
  const price = parsePrice({ gradeMin: 0, gradeMax: 12, amount: raw.amount, validFrom: raw.validFrom ?? `${monthKey(businessToday(sql))}-01` })
  if (isError(price)) return price
  const problem = dpProblem(input.plan, [price.amount]) ?? packProblem(sql, programId, input, 0)
  if (problem) return problem
  const id = sql.exec<Saved>(`INSERT INTO bimbel_fee_items (program_id, name, category, plan_type, params, required, active, sort)
    VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT coalesce(max(sort), -1) + 1 FROM bimbel_fee_items WHERE program_id = ?)) RETURNING id`,
    programId, input.name, input.category, input.plan.planType, JSON.stringify(input.plan.params), input.required ? 1 : 0, input.active ? 1 : 0, programId).one().id
  insertPrice(sql, id, price)
  writeAudit(sql, actor, { action: 'Komponen biaya dibuat', detail: { itemId: id, programId, ...itemDetail(input), amount: price.amount, validFrom: price.validFrom } })
  return { id }
}

export function updateItem(sql: SqlStorage, userId: number, id: number, value: unknown): Saved | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const current = sql.exec<ItemRow>(`${ITEM} WHERE id = ?`, id).toArray()[0]
  if (!current) return notFound('Komponen biaya')
  const input = parseFeeItem(value)
  if (isError(input)) return input
  const before = planOf(current)
  if (before.planType !== input.plan.planType || JSON.stringify(before.params) !== JSON.stringify(input.plan.params)) {
    if (copied(sql, id).items.has(id)) return conflict('Komponen ini sudah dipakai siswa. Buat komponen baru.')
    const problem = dpProblem(input.plan, sql.exec<PriceRow>(`${PRICE} WHERE fee_item_id = ?`, id).toArray().map(row => row.amount))
    if (problem) return problem
  }
  const pack = packProblem(sql, current.program_id, input, id)
  if (pack) return pack
  sql.exec('UPDATE bimbel_fee_items SET name = ?, category = ?, plan_type = ?, params = ?, required = ?, active = ? WHERE id = ?',
    input.name, input.category, input.plan.planType, JSON.stringify(input.plan.params), input.required ? 1 : 0, input.active ? 1 : 0, id)
  writeAudit(sql, actor, { action: 'Komponen biaya diubah', detail: { itemId: id, ...itemDetail(input) } })
  return { id }
}

// ---------- Prices ----------

const insertPrice = (sql: SqlStorage, itemId: number, input: PriceInput) =>
  sql.exec<Saved>('INSERT INTO bimbel_fee_prices (fee_item_id, grade_min, grade_max, amount, valid_from) VALUES (?, ?, ?, ?, ?) RETURNING id', itemId, input.gradeMin, input.gradeMax, input.amount, input.validFrom).one().id

/** Two rows of one fee item with the same `valid_from` must not share a grade. */
function clash(sql: SqlStorage, itemId: number, input: PriceInput, exceptId: number): BimbelError | null {
  return sql.exec('SELECT 1 FROM bimbel_fee_prices WHERE fee_item_id = ? AND valid_from = ? AND grade_min <= ? AND grade_max >= ? AND id <> ?', itemId, input.validFrom, input.gradeMax, input.gradeMin, exceptId).toArray().length
    ? conflict('Rentang kelas tumpang tindih dengan harga lain.') : null
}

const priceText = (input: PriceInput) => `${gradeRange(input.gradeMin, input.gradeMax)}: ${rupiah(input.amount)} mulai ${monthLabel(input.validFrom)}`

export function createPrice(sql: SqlStorage, userId: number, itemId: number, value: unknown): Saved | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const item = sql.exec<ItemRow>(`${ITEM} WHERE id = ?`, itemId).toArray()[0]
  if (!item) return notFound('Komponen biaya')
  const input = parsePrice(value)
  if (isError(input)) return input
  const problem = dpProblem(planOf(item), [input.amount]) ?? clash(sql, itemId, input, 0)
  if (problem) return problem
  const id = insertPrice(sql, itemId, input)
  writeAudit(sql, actor, { action: 'Harga ditambah', detail: { itemId, name: item.name, price: priceText(input) } })
  return { id }
}

/** A price row and its item, unless an enrollment copied its amount. */
function openPrice(sql: SqlStorage, id: number): { row: PriceRow; item: ItemRow } | BimbelError {
  const row = sql.exec<PriceRow>(`${PRICE} WHERE id = ?`, id).toArray()[0]
  if (!row) return notFound('Harga')
  if (copied(sql, row.fee_item_id).prices.has(`${row.fee_item_id}:${row.amount}`)) return conflict('Harga ini sudah dipakai siswa. Tambahkan harga baru dengan bulan berlaku yang lebih baru.')
  return { row, item: sql.exec<ItemRow>(`${ITEM} WHERE id = ?`, row.fee_item_id).one() }
}

export function updatePrice(sql: SqlStorage, userId: number, id: number, value: unknown): Saved | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const found = openPrice(sql, id)
  if (isError(found)) return found
  const input = parsePrice(value)
  if (isError(input)) return input
  const problem = dpProblem(planOf(found.item), [input.amount]) ?? clash(sql, found.item.id, input, id)
  if (problem) return problem
  sql.exec('UPDATE bimbel_fee_prices SET grade_min = ?, grade_max = ?, amount = ?, valid_from = ? WHERE id = ?', input.gradeMin, input.gradeMax, input.amount, input.validFrom, id)
  writeAudit(sql, actor, { action: 'Harga diubah', detail: { itemId: found.item.id, name: found.item.name, before: priceText({ gradeMin: found.row.grade_min, gradeMax: found.row.grade_max, amount: found.row.amount, validFrom: found.row.valid_from }), price: priceText(input) } })
  return { id }
}

export function deletePrice(sql: SqlStorage, userId: number, id: number): { ok: true } | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const found = openPrice(sql, id)
  if (isError(found)) return found
  sql.exec('DELETE FROM bimbel_fee_prices WHERE id = ?', id)
  writeAudit(sql, actor, { action: 'Harga dihapus', detail: { itemId: found.item.id, name: found.item.name, price: priceText({ gradeMin: found.row.grade_min, gradeMax: found.row.grade_max, amount: found.row.amount, validFrom: found.row.valid_from }) } })
  return { ok: true }
}
