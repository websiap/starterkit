import { getSetting } from '@/features/settings/read'
import { householdDate, isCalendarDate, isId, parseId, parseCreateExpense, parseUpdateExpense, parseCategoryInput, parseUpdateCategory, summarizeExpenses, type Category, type CreateExpenseResult, type DomainError, type DomainResult, type ErrorCode, type Expense, type ExpenseInput, type ExpenseSnapshot } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type CategoryRow = Omit<Category, 'archived'> & { archived: number }
type ExpenseRow = Omit<Expense, 'splits'>
const fields = 'id, amount, date, note, category_id AS categoryId, version, created_by AS createdBy, created_by_name AS createdByName, created_at AS createdAt, updated_at AS updatedAt'
const fail = (status: DomainError['status'], code: ErrorCode, error: string): DomainError => ({ ok: false, status, code, error })
const success = <T>(data: T, status: 200 | 201 = 200): DomainResult<T> => ({ ok: true, status, data })

function categories(sql: SqlStorage): Category[] {
  return sql.exec<CategoryRow>('SELECT id, name, color, archived, version FROM expense_categories ORDER BY archived, name COLLATE NOCASE, id').toArray().map(row => ({ ...row, archived: !!row.archived }))
}

function expenses(sql: SqlStorage, where: string, ...params: (string | number)[]): Expense[] {
  const rows = sql.exec<ExpenseRow>(`SELECT ${fields} FROM expenses WHERE ${where} ORDER BY date DESC, id DESC`, ...params).toArray()
  const allocations = sql.exec<{ expenseId: number; categoryId: number; amount: number }>(`SELECT expense_splits.expense_id AS expenseId, expense_splits.category_id AS categoryId, expense_splits.amount
    FROM expense_splits JOIN expenses ON expenses.id = expense_splits.expense_id WHERE ${where} ORDER BY expense_splits.category_id`, ...params).toArray()
  const splitMap = new Map<number, Expense['splits']>()
  for (const { expenseId, categoryId, amount } of allocations) {
    let splits = splitMap.get(expenseId)
    if (!splits) { splits = []; splitMap.set(expenseId, splits) }
    splits.push({ categoryId, amount })
  }
  return rows.map(row => ({ ...row, splits: splitMap.get(row.id) ?? [] }))
}

/** Parent Db revalidates its session before invoking any synchronous domain operation. */
function activeAccount(sql: SqlStorage, userId: number): { username: string } | undefined {
  return sql.exec<{ username: string }>('SELECT username FROM users WHERE id = ? AND active = 1', userId).toArray()[0]
}

function accountGuard(input: unknown, userId: number): DomainError | null {
  if (input && typeof input === 'object' && 'accountId' in input && input.accountId !== userId) return fail(403, 'account_mismatch', 'Data ini milik akun lain. Masuk kembali dengan akun asal.')
  return null
}

function missingCategories(sql: SqlStorage, input: ExpenseInput, existing?: Set<number>): DomainError | null {
  const ids = input.splits.length ? input.splits.map(split => split.categoryId) : input.categoryId === null ? [] : [input.categoryId]
  // Creates accept cached categories; edits may retain but never newly select archived categories.
  for (const id of ids) {
    const category = sql.exec<{ archived: number }>('SELECT archived FROM expense_categories WHERE id = ?', id).toArray()[0]
    if (!category) return fail(400, 'invalid_input', 'Kategori tidak ditemukan. Pilih kategori yang tersedia.')
    if (existing && category.archived && !existing.has(id)) return fail(400, 'invalid_input', 'Kategori telah diarsipkan. Pilih kategori aktif.')
  }
  return null
}

function insertSplits(sql: SqlStorage, id: number, input: ExpenseInput) {
  for (const split of input.splits) sql.exec('INSERT INTO expense_splits (expense_id, category_id, amount) VALUES (?, ?, ?)', id, split.categoryId, split.amount)
}

export function listExpenses(storage: Storage, userId: number, query: { start?: unknown; end?: unknown; accountId?: unknown } = {}): DomainResult<ExpenseSnapshot> {
  const sql = storage.sql
  if (!activeAccount(sql, userId)) return fail(401, 'unauthorized', 'Sesi berakhir. Silakan masuk kembali.')
  if (query.accountId !== undefined && parseId(query.accountId) !== userId) return fail(403, 'account_mismatch', 'Data ini diminta untuk akun lain. Masuk kembali dengan akun asal.')
  const timezone = getSetting(sql, 'expenses.timezone')
  const today = householdDate(timezone)
  const start = query.start ?? `${today.slice(0, 7)}-01`
  const nextMonth = new Date(`${today.slice(0, 7)}-01T00:00:00.000Z`)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
  nextMonth.setUTCDate(0)
  const end = query.end ?? nextMonth.toISOString().slice(0, 10)
  if (!isCalendarDate(start) || !isCalendarDate(end) || start > end) return fail(400, 'invalid_input', 'Rentang tanggal tidak valid. Gunakan YYYY-MM-DD dan tanggal awal tidak melewati tanggal akhir.')
  const categoryList = categories(sql)
  const expenseList = expenses(sql, 'expenses.date >= ? AND expenses.date <= ?', start, end)
  return success({ expenses: expenseList, categories: categoryList, summary: summarizeExpenses(expenseList, categoryList), timezone })
}

export function getExpense(storage: Storage, userId: number, rawId: unknown, expectedAccountId?: unknown): DomainResult<Expense> {
  if (!activeAccount(storage.sql, userId)) return fail(401, 'unauthorized', 'Sesi berakhir. Silakan masuk kembali.')
  if (expectedAccountId !== undefined && parseId(expectedAccountId) !== userId) return fail(403, 'account_mismatch', 'Data ini diminta untuk akun lain. Masuk kembali dengan akun asal.')
  const id = parseId(rawId)
  if (id === null) return fail(400, 'invalid_input', 'ID pengeluaran tidak valid.')
  const expense = expenses(storage.sql, 'expenses.id = ?', id)[0]
  return expense ? success(expense) : fail(404, 'not_found', 'Pengeluaran tidak ditemukan atau telah dihapus.')
}

export function createExpense(storage: Storage, userId: number, value: unknown, receiptDigest: string): DomainResult<CreateExpenseResult> {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const account = activeAccount(sql, userId)
    if (!account) return fail(401, 'unauthorized', 'Sesi berakhir. Silakan masuk kembali.')
    const parsed = parseCreateExpense(value)
    if (!parsed.ok) return fail(400, 'invalid_input', parsed.error)
    const input = parsed.value
    if (input.accountId !== userId) return fail(403, 'account_mismatch', 'Antrean ini milik akun lain. Masuk kembali dengan akun asal.')
    if (!/^[0-9a-f]{64}$/.test(receiptDigest)) throw new Error('Db must provide a SHA-256 receipt digest.')
    const receipt = sql.exec<{ accountId: number; expenseId: number; payloadDigest: string }>('SELECT account_id AS accountId, expense_id AS expenseId, payload_digest AS payloadDigest FROM expense_operations WHERE operation_id = ?', input.operationId).toArray()[0]
    if (receipt) {
      if (receipt.accountId !== userId || receipt.payloadDigest !== receiptDigest) return fail(409, 'operation_conflict', 'ID operasi sudah dipakai untuk pengeluaran lain. Muat ulang data sebelum mencoba lagi.')
      return success({ expense: expenses(sql, 'expenses.id = ?', receipt.expenseId)[0] ?? null, expenseId: receipt.expenseId, replayed: true })
    }
    const invalidCategory = missingCategories(sql, input)
    if (invalidCategory) return invalidCategory
    const row = sql.exec<{ id: number }>('INSERT INTO expenses (amount, date, note, category_id, created_by, created_by_name) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', input.amount, input.date, input.note, input.categoryId, userId, account.username).toArray()[0]!
    insertSplits(sql, row.id, input)
    // No FK to expenses or users: receipts survive deletion and account removal permanently.
    sql.exec('INSERT INTO expense_operations (operation_id, account_id, expense_id, payload_digest) VALUES (?, ?, ?, ?)', input.operationId, userId, row.id, receiptDigest)
    return success({ expense: expenses(sql, 'expenses.id = ?', row.id)[0]!, expenseId: row.id, replayed: false }, 201)
  })
}

export function updateExpense(storage: Storage, userId: number, rawId: unknown, value: unknown): DomainResult<Expense> {
  return storage.transactionSync(() => {
    const sql = storage.sql
    if (!activeAccount(sql, userId)) return fail(401, 'unauthorized', 'Sesi berakhir. Silakan masuk kembali.')
    const guard = accountGuard(value, userId)
    if (guard) return guard
    const id = parseId(rawId), parsed = parseUpdateExpense(value)
    if (id === null) return fail(400, 'invalid_input', 'ID pengeluaran tidak valid.')
    if (!parsed.ok) return fail(400, 'invalid_input', parsed.error)
    const input = parsed.value
    const current = sql.exec<{ version: number }>('SELECT version FROM expenses WHERE id = ?', id).toArray()[0]
    if (!current) return fail(404, 'not_found', 'Pengeluaran tidak ditemukan atau telah dihapus.')
    if (current.version !== input.version || current.version === Number.MAX_SAFE_INTEGER) return fail(409, 'version_conflict', 'Pengeluaran telah berubah. Muat ulang sebelum menyimpan perubahan.')
    const previous = expenses(sql, 'expenses.id = ?', id)[0]!
    const existing = new Set(previous.splits.length ? previous.splits.map(split => split.categoryId) : previous.categoryId === null ? [] : [previous.categoryId])
    const invalidCategory = missingCategories(sql, input, existing)
    if (invalidCategory) return invalidCategory
    sql.exec("UPDATE expenses SET amount = ?, date = ?, note = ?, category_id = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND version = ?", input.amount, input.date, input.note, input.categoryId, id, input.version)
    sql.exec('DELETE FROM expense_splits WHERE expense_id = ?', id)
    insertSplits(sql, id, input)
    return success(expenses(sql, 'expenses.id = ?', id)[0]!)
  })
}

export function deleteExpense(storage: Storage, userId: number, rawId: unknown, value: unknown): DomainResult<{ deleted: true; id: number }> {
  return storage.transactionSync(() => {
    const sql = storage.sql
    if (!activeAccount(sql, userId)) return fail(401, 'unauthorized', 'Sesi berakhir. Silakan masuk kembali.')
    const guard = accountGuard(value, userId)
    if (guard) return guard
    const id = parseId(rawId)
    const version = value && typeof value === 'object' && 'version' in value ? value.version : null
    if (id === null || !isId(version)) return fail(400, 'invalid_input', 'ID dan versi pengeluaran wajib valid.')
    const current = sql.exec<{ version: number }>('SELECT version FROM expenses WHERE id = ?', id).toArray()[0]
    if (!current) return fail(404, 'not_found', 'Pengeluaran tidak ditemukan atau telah dihapus.')
    if (current.version !== version) return fail(409, 'version_conflict', 'Pengeluaran telah berubah. Muat ulang sebelum menghapus.')
    sql.exec('DELETE FROM expense_splits WHERE expense_id = ?', id)
    sql.exec('DELETE FROM expenses WHERE id = ? AND version = ?', id, version)
    return success({ deleted: true as const, id })
  })
}

export function createCategory(storage: Storage, userId: number, value: unknown): DomainResult<Category> {
  return storage.transactionSync(() => {
    const sql = storage.sql
    if (!activeAccount(sql, userId)) return fail(401, 'unauthorized', 'Sesi berakhir. Silakan masuk kembali.')
    const guard = accountGuard(value, userId)
    if (guard) return guard
    const parsed = parseCategoryInput(value)
    if (!parsed.ok) return fail(400, 'invalid_input', parsed.error)
    const { name, color } = parsed.value
    if (sql.exec('SELECT id FROM expense_categories WHERE name = ? COLLATE NOCASE', name).toArray().length) return fail(409, 'category_conflict', 'Nama kategori sudah digunakan, termasuk kategori yang diarsipkan.')
    const row = sql.exec<CategoryRow>('INSERT INTO expense_categories (name, color) VALUES (?, ?) RETURNING id, name, color, archived, version', name, color).toArray()[0]!
    return success({ ...row, archived: !!row.archived }, 201)
  })
}

export function updateCategory(storage: Storage, userId: number, rawId: unknown, value: unknown): DomainResult<Category> {
  return storage.transactionSync(() => {
    const sql = storage.sql
    if (!activeAccount(sql, userId)) return fail(401, 'unauthorized', 'Sesi berakhir. Silakan masuk kembali.')
    const guard = accountGuard(value, userId)
    if (guard) return guard
    const id = parseId(rawId), parsed = parseUpdateCategory(value)
    if (id === null) return fail(400, 'invalid_input', 'ID kategori tidak valid.')
    if (!parsed.ok) return fail(400, 'invalid_input', parsed.error)
    const input = parsed.value
    const current = sql.exec<{ version: number }>('SELECT version FROM expense_categories WHERE id = ?', id).toArray()[0]
    if (!current) return fail(404, 'not_found', 'Kategori tidak ditemukan.')
    if (current.version !== input.version || current.version === Number.MAX_SAFE_INTEGER) return fail(409, 'version_conflict', 'Kategori telah berubah. Muat ulang sebelum menyimpan.')
    if (sql.exec('SELECT id FROM expense_categories WHERE name = ? COLLATE NOCASE AND id != ?', input.name, id).toArray().length) return fail(409, 'category_conflict', 'Nama kategori sudah digunakan, termasuk kategori yang diarsipkan.')
    const row = sql.exec<CategoryRow>('UPDATE expense_categories SET name = ?, color = ?, archived = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING id, name, color, archived, version', input.name, input.color, Number(input.archived), id, input.version).toArray()[0]!
    return success({ ...row, archived: !!row.archived })
  })
}
