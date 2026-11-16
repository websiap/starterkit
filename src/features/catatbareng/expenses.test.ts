import { describe, expect, it } from 'vitest'
import type { Category, CreateExpenseResult, Expense, ExpenseSnapshot } from '@/features/catatbareng/contract'
import { householdDate, mondayOf, parseExpenseInput, summarizeExpenses } from '@/features/catatbareng/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

async function member(admin: string) {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'alice', password: PASSWORD, role: 'member' } })
  expect(created.status).toBe(201)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: PASSWORD } }))
  const changed = await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  expect(changed.status).toBe(200)
  const response = await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'Permanent-member-123!' } })
  const { user } = await response.json<{ user: { id: number } }>()
  return { cookie: cookieOf(response), id: user.id }
}

async function category(cookie: string, name: string, color: string) {
  const response = await call('/api/categories', { method: 'POST', cookie, body: { name, color } })
  expect(response.status).toBe(201)
  return response.json<Category>()
}

const base = { amount: 100, date: '2026-11-01', note: 'Belanja', categoryId: null, splits: [] }
const snapshot = async (cookie: string, query = '?start=2026-11-01&end=2026-11-30') => (await call(`/api/expenses${query}`, { cookie })).json<ExpenseSnapshot>()

async function create(cookie: string, accountId: number, overrides: Record<string, unknown> = {}) {
  const body = { ...base, operationId: crypto.randomUUID(), accountId, ...overrides }
  const response = await call('/api/expenses', { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  const result = await response.json<CreateExpenseResult>()
  expect(result.replayed).toBe(false)
  expect(result.expense).not.toBeNull()
  return { body, expense: result.expense! }
}

describe('shared expense API', () => {
  it('shares all expenses, guards stale changes, removes splits, and permanently receipts deleted creates', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const alice = await member(cookie)
    const food = await category(alice.cookie, 'Makan', '#ef4444')
    const home = await category(cookie, 'Rumah', '#22c55e')
    const { body, expense } = await create(cookie, user.id, { splits: [{ categoryId: food.id, amount: 40 }, { categoryId: home.id, amount: 60 }] })
    expect((await snapshot(alice.cookie)).expenses[0]).toEqual(expense)
    expect((await snapshot(cookie)).summary.categories.map(row => row.total).sort()).toEqual(['40', '60'])
    const updatedResponse = await call(`/api/expenses/${expense.id}`, { method: 'PUT', cookie: alice.cookie, body: { ...base, version: expense.version, amount: 150 } })
    expect(updatedResponse.status).toBe(200)
    const updated = await updatedResponse.json<Expense>()
    expect(updated.version).toBe(expense.version + 1)
    expect(updated.splits).toEqual([])
    expect(updated.createdBy).toBe(user.id)
    const detail = await call(`/api/expenses/${expense.id}`, { cookie: alice.cookie })
    expect(detail.status).toBe(200)
    expect(await detail.json()).toEqual(updated)
    expect((await call(`/api/expenses/${expense.id}`, { method: 'PUT', cookie, body: { ...base, version: expense.version } })).status).toBe(409)
    expect((await call(`/api/expenses/${expense.id}`, { method: 'DELETE', cookie, body: { version: expense.version } })).status).toBe(409)
    const summary = (await snapshot(cookie)).summary
    expect(summary.total).toBe('150')
    expect(summary.categories).toEqual([{ categoryId: null, name: 'Tanpa kategori', color: null, total: '150' }])
    expect((await call(`/api/expenses/${expense.id}`, { method: 'DELETE', cookie: alice.cookie, body: { version: updated.version } })).status).toBe(200)
    const replay = await call('/api/expenses', { method: 'POST', cookie, body })
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({ expense: null, expenseId: expense.id, replayed: true })
    expect((await snapshot(cookie)).expenses).toEqual([])
  })

  it('accepts queued creates using archived categories and rejects stale category updates', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const food = await category(cookie, 'Makan', '#ef4444')
    const archivedResponse = await call(`/api/categories/${food.id}`, { method: 'PUT', cookie, body: { ...food, archived: true } })
    expect(archivedResponse.status).toBe(200)
    const archived = await archivedResponse.json<Category>()
    expect(archived).toEqual({ ...food, archived: true, version: 2 })
    expect((await call(`/api/categories/${food.id}`, { method: 'PUT', cookie, body: { ...food, archived: false } })).status).toBe(409)
    const { expense } = await create(cookie, user.id, { categoryId: food.id })
    expect((await call(`/api/expenses/${expense.id}`, { method: 'PUT', cookie, body: { ...base, categoryId: food.id, version: expense.version } })).status).toBe(200)
    const unassigned = await create(cookie, user.id)
    expect((await call(`/api/expenses/${unassigned.expense.id}`, { method: 'PUT', cookie, body: { ...base, categoryId: food.id, version: unassigned.expense.version } })).status).toBe(400)
    expect((await call(`/api/expenses/${unassigned.expense.id}`, { method: 'DELETE', cookie, body: { version: unassigned.expense.version } })).status).toBe(200)
    const data = await snapshot(cookie)
    expect(data.categories).toEqual([archived])
    expect(data.summary.categories).toEqual([{ categoryId: food.id, name: 'Makan', color: '#ef4444', total: '100' }])
    expect((await call('/api/categories', { method: 'POST', cookie, body: { name: 'makan', color: '#000000' } })).status).toBe(409)
  })

  it('validates trust boundaries without consuming an operation ID or partly saving splits', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const food = await category(cookie, 'Makan', '#ef4444')
    const home = await category(cookie, 'Rumah', '#22c55e')
    const operationId = crypto.randomUUID()
    for (const overrides of [
      { amount: 0 }, { amount: 1.5 }, { amount: Number.MAX_SAFE_INTEGER + 1 }, { date: '2026-02-29' }, { date: '0000-01-01' },
      { categoryId: 999 }, { splits: [{ categoryId: food.id, amount: 40 }, { categoryId: home.id, amount: 59 }] },
      { splits: [{ categoryId: food.id, amount: 50 }, { categoryId: food.id, amount: 50 }] },
      { splits: [{ categoryId: food.id, amount: 100 }] },
    ]) {
      const response = await call('/api/expenses', { method: 'POST', cookie, body: { ...base, operationId, accountId: user.id, ...overrides } })
      expect(response.status).toBe(400)
      expect((await snapshot(cookie)).expenses).toHaveLength(0)
    }
    const { body, expense } = await create(cookie, user.id, { operationId })
    const replay = await call('/api/expenses', { method: 'POST', cookie, body })
    expect(replay.status).toBe(200)
    expect((await replay.json<CreateExpenseResult>()).expenseId).toBe(expense.id)
    const conflict = await call('/api/expenses', { method: 'POST', cookie, body: { ...body, amount: 101 } })
    expect(conflict.status).toBe(409)
    expect((await conflict.json<{ code: string }>()).code).toBe('operation_conflict')
    expect((await snapshot(cookie)).summary.total).toBe('100')
    expect((await call('/api/expenses?start=2026-11-31&end=2026-12-01', { cookie })).status).toBe(400)
    expect((await call('/api/expenses?start=2026-12-01&end=2026-11-01', { cookie })).status).toBe(400)
  })

  it('requires the same active account to replay and forbids anonymous reads', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const alice = await member(cookie)
    const { body, expense } = await create(alice.cookie, alice.id)
    const mismatch = await call('/api/expenses', { method: 'POST', cookie, body })
    expect(mismatch.status).toBe(403)
    expect((await mismatch.json<{ code: string }>()).code).toBe('account_mismatch')
    expect((await call(`/api/expenses?accountId=${alice.id}`, { cookie })).status).toBe(403)
    expect((await call(`/api/expenses/${expense.id}?accountId=${alice.id}`, { cookie })).status).toBe(403)
    expect((await call(`/api/expenses?accountId=${user.id}`, { cookie })).status).toBe(200)
    expect((await call(`/api/expenses/${expense.id}?accountId=${user.id}`, { cookie })).status).toBe(200)
    expect((await call('/api/expenses')).status).toBe(401)
    expect((await call('/api/expenses', { method: 'POST', cookie, body: { ...base, accountId: user.id + 1, operationId: crypto.randomUUID() } })).status).toBe(403)
    expect((await call(`/api/admin/users/${alice.id}`, { method: 'PUT', cookie, body: { active: false } })).status).toBe(200)
    expect((await call('/api/expenses', { method: 'POST', cookie: alice.cookie, body })).status).toBe(401)
    expect((await snapshot(cookie)).expenses).toHaveLength(1)
  })

  it('counts inclusive calendar ranges, Monday weeks and exact large totals', async () => {
    const { cookie, user } = await bootstrapAdmin()
    await create(cookie, user.id, { amount: Number.MAX_SAFE_INTEGER, date: '2026-11-01' })
    await create(cookie, user.id, { amount: Number.MAX_SAFE_INTEGER, date: '2026-11-02' })
    await create(cookie, user.id, { amount: 5, date: '2026-10-31' })
    const data = await snapshot(cookie, '?start=2026-11-01&end=2026-11-02')
    expect(data.summary.total).toBe('18014398509481982')
    expect(data.summary.daily).toEqual([{ date: '2026-11-01', total: '9007199254740991' }, { date: '2026-11-02', total: '9007199254740991' }])
    expect(data.summary.weekly).toEqual([{ start: '2026-10-26', total: '9007199254740991' }, { start: '2026-11-02', total: '9007199254740991' }])
    expect(data.summary.monthly).toEqual([{ month: '2026-11', total: '18014398509481982' }])
    expect(data.timezone).toBe('Asia/Jakarta')
    const changed = await call('/api/admin/settings/expenses', { method: 'PUT', cookie, body: { changes: { 'expenses.timezone': 'America/Los_Angeles' } } })
    expect(changed.status).toBe(200)
    expect((await snapshot(cookie)).timezone).toBe('America/Los_Angeles')
    const invalid = await call('/api/admin/settings/expenses', { method: 'PUT', cookie, body: { changes: { 'expenses.timezone': 'Invalid/Timezone' } } })
    expect(invalid.status).toBe(422)
  })
})

it('defines timezone-midnight and Monday boundaries independent of the device clock', () => {
  expect(householdDate('Asia/Jakarta', new Date('2026-11-01T17:00:00Z'))).toBe('2026-11-02')
  expect(householdDate('America/Los_Angeles', new Date('2026-11-02T00:00:00Z'))).toBe('2026-11-01')
  expect(mondayOf('2026-11-01')).toBe('2026-10-26')
  expect(mondayOf('2026-11-02')).toBe('2026-11-02')
  expect(parseExpenseInput({ ...base, date: '2024-02-29' }).ok).toBe(true)
  expect(summarizeExpenses([], [])).toEqual({ total: '0', daily: [], weekly: [], monthly: [], categories: [] })
})
