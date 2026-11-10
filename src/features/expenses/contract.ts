// Shared HTTP/domain contracts. Amounts are integer rupiah; aggregate totals are exact decimal strings.
export type Category = { id: number; name: string; color: string; archived: boolean; version: number }
export type Split = { categoryId: number; amount: number }
export type ExpenseInput = { amount: number; date: string; note: string; categoryId: number | null; splits: Split[] }
export type CreateExpenseInput = ExpenseInput & { operationId: string; accountId: number }
export type UpdateExpenseInput = ExpenseInput & { version: number }
export type CategoryInput = { name: string; color: string }
export type UpdateCategoryInput = CategoryInput & { archived: boolean; version: number }
export type Expense = ExpenseInput & { id: number; version: number; createdBy: number; createdByName: string; createdAt: string; updatedAt: string }
export type ExpenseSummary = {
  total: string
  daily: { date: string; total: string }[]
  weekly: { start: string; total: string }[]
  monthly: { month: string; total: string }[]
  categories: { categoryId: number | null; name: string; color: string | null; total: string }[]
}
export type ExpenseSnapshot = { expenses: Expense[]; categories: Category[]; summary: ExpenseSummary; timezone: string }
export type CreateExpenseResult = { expense: Expense | null; expenseId: number; replayed: boolean }
export type ErrorCode = 'invalid_input' | 'unauthorized' | 'account_mismatch' | 'not_found' | 'version_conflict' | 'operation_conflict' | 'category_conflict'
export type DomainError = { ok: false; status: 400 | 401 | 403 | 404 | 409; code: ErrorCode; error: string }
export type DomainResult<T> = { ok: true; status: 200 | 201; data: T } | DomainError
export type Validation<T> = { ok: true; value: T } | { ok: false; error: string }

export const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
export function parseId(value: unknown): number | null {
  if (isId(value)) return value
  return typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) && isId(Number(value)) ? Number(value) : null
}
export const isCalendarDate = (value: unknown): value is string => typeof value === 'string'
  && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`))
  && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const invalid = (error: string): { ok: false; error: string } => ({ ok: false, error })

export function parseExpenseInput(value: unknown): Validation<ExpenseInput> {
  if (!record(value)) return invalid('Isi data pengeluaran yang valid.')
  if (!isId(value.amount)) return invalid('Jumlah harus bilangan bulat rupiah positif yang aman.')
  if (!isCalendarDate(value.date)) return invalid('Tanggal harus tanggal kalender valid (YYYY-MM-DD).')
  if (typeof value.note !== 'string' || value.note.length > 2000) return invalid('Catatan maksimal 2.000 karakter.')
  if (value.categoryId !== null && !isId(value.categoryId)) return invalid('Pilih kategori yang valid atau tanpa kategori.')
  if (!Array.isArray(value.splits) || value.splits.length > 100) return invalid('Alokasi kategori tidak valid (maksimal 100).')
  const splits: Split[] = []
  const seen = new Set<number>()
  let allocated = 0
  for (const split of value.splits) {
    if (!record(split) || !isId(split.categoryId) || !isId(split.amount)) return invalid('Setiap alokasi memerlukan kategori dan jumlah rupiah positif.')
    if (seen.has(split.categoryId)) return invalid('Kategori alokasi tidak boleh berulang.')
    seen.add(split.categoryId)
    allocated += split.amount
    if (!Number.isSafeInteger(allocated)) return invalid('Total alokasi melebihi batas bilangan aman.')
    splits.push({ categoryId: split.categoryId, amount: split.amount })
  }
  if (splits.length && (value.categoryId !== null || splits.length < 2 || allocated !== value.amount)) return invalid('Gunakan minimal dua kategori dengan total alokasi tepat sama dengan jumlah pengeluaran, tanpa kategori utama.')
  return { ok: true, value: { amount: value.amount, date: value.date, note: value.note.trim(), categoryId: value.categoryId, splits } }
}

export function parseCreateExpense(value: unknown): Validation<CreateExpenseInput> {
  const parsed = parseExpenseInput(value)
  if (!parsed.ok) return parsed
  if (!record(value) || !isId(value.accountId)) return invalid('Identitas akun antrean tidak valid.')
  if (typeof value.operationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.operationId)) return invalid('ID operasi harus UUID yang stabil untuk setiap pengeluaran.')
  return { ok: true, value: { ...parsed.value, accountId: value.accountId, operationId: value.operationId.toLowerCase() } }
}

/** The Db hashes this normalized payload before entering its synchronous authenticated transaction. */
export function canonicalCreatePayload(value: unknown): string | null {
  const parsed = parseCreateExpense(value)
  if (!parsed.ok) return null
  const input = parsed.value
  return JSON.stringify({ amount: input.amount, date: input.date, note: input.note, categoryId: input.categoryId, splits: [...input.splits].sort((a, b) => a.categoryId - b.categoryId) })
}

export function parseUpdateExpense(value: unknown): Validation<UpdateExpenseInput> {
  const parsed = parseExpenseInput(value)
  if (!parsed.ok) return parsed
  if (!record(value) || !isId(value.version)) return invalid('Versi pengeluaran wajib diisi.')
  return { ok: true, value: { ...parsed.value, version: value.version } }
}

export function parseCategoryInput(value: unknown): Validation<CategoryInput> {
  if (!record(value) || typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 80) return invalid('Nama kategori wajib diisi, maksimal 80 karakter.')
  if (typeof value.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.color)) return invalid('Warna kategori harus kode heksadesimal #RRGGBB.')
  return { ok: true, value: { name: value.name.trim(), color: value.color.toLowerCase() } }
}

export function parseUpdateCategory(value: unknown): Validation<UpdateCategoryInput> {
  const parsed = parseCategoryInput(value)
  if (!parsed.ok) return parsed
  if (!record(value) || typeof value.archived !== 'boolean' || !isId(value.version)) return invalid('Status arsip dan versi kategori wajib diisi.')
  return { ok: true, value: { ...parsed.value, archived: value.archived, version: value.version } }
}

/** A calendar date in the household timezone, independent of the device timezone. */
export function householdDate(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const part = (type: string) => parts.find(value => value.type === type)!.value
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`
}

export function mondayOf(date: string): string {
  const day = new Date(`${date}T00:00:00.000Z`)
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
  return day.toISOString().slice(0, 10)
}

export function summarizeExpenses(expenses: Expense[], categories: Category[]): ExpenseSummary {
  let total = 0n
  const daily = new Map<string, bigint>(), weekly = new Map<string, bigint>(), monthly = new Map<string, bigint>()
  const allocations = new Map<number | null, bigint>()
  const add = <K>(map: Map<K, bigint>, key: K, amount: bigint) => map.set(key, (map.get(key) ?? 0n) + amount)
  for (const expense of expenses) {
    const amount = BigInt(expense.amount)
    total += amount
    add(daily, expense.date, amount)
    add(weekly, mondayOf(expense.date), amount)
    add(monthly, expense.date.slice(0, 7), amount)
    if (expense.splits.length) for (const split of expense.splits) add(allocations, split.categoryId, BigInt(split.amount))
    else add(allocations, expense.categoryId, amount)
  }
  const sorted = (map: Map<string, bigint>) => [...map].sort(([a], [b]) => a.localeCompare(b))
  const categoryMap = new Map(categories.map(category => [category.id, category]))
  return {
    total: String(total),
    daily: sorted(daily).map(([date, sum]) => ({ date, total: String(sum) })),
    weekly: sorted(weekly).map(([start, sum]) => ({ start, total: String(sum) })),
    monthly: sorted(monthly).map(([month, sum]) => ({ month, total: String(sum) })),
    categories: [...allocations].map(([categoryId, sum]) => ({ categoryId, name: categoryId === null ? 'Tanpa kategori' : categoryMap.get(categoryId)!.name, color: categoryId === null ? null : categoryMap.get(categoryId)!.color, total: String(sum) })).sort((a, b) => a.name.localeCompare(b.name, 'id')),
  }
}
