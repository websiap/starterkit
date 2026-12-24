import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { FULL_FLOW } from './contract'

export const MEMBER_PASSWORD = 'Permanent-member-123!'

/**
 * Starter admin creates a global account; it finishes the forced password change and logs in again.
 * Returns the id and a session cookie. Restaurant roles come from company/outlet membership, never from this account.
 */
export async function member(admin: string, username: string) {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })
  if (created.status !== 201) throw new Error(`create ${username} failed: ${created.status} ${await created.text()}`)
  const { user: { id } } = await created.json<{ user: { id: number } }>()
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: MEMBER_PASSWORD } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: MEMBER_PASSWORD } }))
  return { id, cookie }
}

/** Runs `fn` inside the main Durable Object (migrations already applied) with its SQL storage. */
export const inMain = <T>(fn: (sql: SqlStorage) => T | Promise<T>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))

/**
 * Direct-SQL seeding for tests that run before the company and membership APIs exist (step 1).
 * Step 2 adds setupCompany() on top of the real APIs; prefer that once it exists.
 */
export const seed = {
  company: (name: string, createdBy: number) =>
    inMain(sql => sql.exec<{ id: number }>('INSERT INTO resto_companies (name, created_by) VALUES (?, ?) RETURNING id', name, createdBy).one().id),
  outlet: (companyId: number, code: string, name = code) =>
    inMain(sql => sql.exec<{ id: number }>('INSERT INTO resto_outlets (company_id, code, name) VALUES (?, ?, ?) RETURNING id', companyId, code, name).one().id),
  member: (companyId: number, userId: number, { admin = false, active = true } = {}) =>
    inMain(sql => { sql.exec('INSERT INTO resto_members (company_id, user_id, is_admin, active) VALUES (?, ?, ?, ?)', companyId, userId, admin ? 1 : 0, active ? 1 : 0) }),
  staff: (outletId: number, companyId: number, userId: number, role: string) =>
    inMain(sql => { sql.exec('INSERT INTO resto_outlet_staff (outlet_id, company_id, user_id, role) VALUES (?, ?, ?, ?)', outletId, companyId, userId, role) }),
}

type Account = { id: number; cookie: string }
export type Staff = Record<'supervisor' | 'cashier' | 'waiter' | 'kitchen', Account>

/** Calls an API path as `cookie` and returns the status and parsed body. */
export async function api<T = any>(path: string, cookie: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, body })
  return { status: response.status, body: (await response.json().catch(() => null)) as T }
}

export const createCompany = (admin: string, name: string, adminUsername: string) =>
  api<{ company: { id: number; name: string } }>('/api/admin/resto/companies', admin, 'POST', { name, adminUsername })

/** Sets an outlet's flow options (any subset) as `cookie`. */
export const flow = (cookie: string, outletId: number, options: Record<string, boolean>) => api<{ outlet: { flow: Record<string, boolean> } }>(`/api/resto/outlets/${outletId}/flow`, cookie, 'PUT', options)

let shiftKeys = 0
/** Opens the caller's shift at the outlet with `openingFloat` (default 0). */
export const openShift = (cookie: string, outletId: number, openingFloat = 0, key = `shift-key-${String(++shiftKeys).padStart(6, '0')}`) =>
  api<{ recap: { shift: { id: number; number: string } } }>(`/api/resto/outlets/${outletId}/shifts`, cookie, 'POST', { key, openingFloat })

export async function createOutlet(cookie: string, companyId: number, code: string, name = code) {
  const result = await api<{ outlet: { id: number } }>(`/api/resto/companies/${companyId}/outlets`, cookie, 'POST', { code, name })
  if (result.status !== 201) throw new Error(`create outlet ${code} failed: ${result.status} ${JSON.stringify(result.body)}`)
  return result.body.outlet.id
}

/**
 * Company "Ahwal" with outlets A and B, run through the real APIs: `boss` is its company admin, and one account
 * per outlet role works at outlet A. `admin` is the starter admin, who has no restaurant access by itself.
 * Both outlets use the full flow (two kitchen steps, waiter screen, closing by hand), as every outlet did before
 * the flow options; tests of the short flow switch it themselves (`flow`). Every account that settles bills in the
 * tests has an open shift with no float (boss at A and B, cashier and supervisor at A), as settlement requires;
 * shift tests close or avoid them where they need an account without one.
 */
export async function setupCompany() {
  const { cookie: admin, user: owner } = await bootstrapAdmin()
  const boss = await member(admin, 'boss')
  const created = await createCompany(admin, 'Ahwal', 'boss')
  if (created.status !== 201) throw new Error(`create company failed: ${created.status} ${JSON.stringify(created.body)}`)
  const companyId = created.body.company.id
  const a = await createOutlet(boss.cookie, companyId, 'AAA', 'Outlet A')
  const b = await createOutlet(boss.cookie, companyId, 'BBB', 'Outlet B')
  for (const id of [a, b]) expectOk((await flow(boss.cookie, id, FULL_FLOW)).status, 200)
  const staff = {} as Staff
  for (const role of ['supervisor', 'cashier', 'waiter', 'kitchen'] as const) {
    const account = await member(admin, role)
    expectOk((await api(`/api/resto/companies/${companyId}/members`, boss.cookie, 'POST', { username: role })).status, 201)
    expectOk((await api(`/api/resto/companies/${companyId}/members/${account.id}/outlets/${a}`, boss.cookie, 'PUT', { role })).status, 200)
    staff[role] = account
  }
  for (const [cookie, outletId] of [[boss.cookie, a], [boss.cookie, b], [staff.cashier.cookie, a], [staff.supervisor.cookie, a]] as const) {
    expectOk((await openShift(cookie, outletId)).status, 201)
  }
  return { admin, owner, boss, companyId, a, b, staff }
}

function expectOk(actual: number, expected: number) {
  if (actual !== expected) throw new Error(`setup step failed: expected ${expected}, got ${actual}`)
}

/** A second company ("Rival") with its own admin account and one outlet, to prove isolation. */
export async function rivalCompany(admin: string, username = 'rival') {
  const account = await member(admin, username)
  const created = await createCompany(admin, 'Rival', username)
  if (created.status !== 201) throw new Error(`create rival failed: ${created.status} ${JSON.stringify(created.body)}`)
  const companyId = created.body.company.id
  const outletId = await createOutlet(account.cookie, companyId, 'RRR', 'Rival outlet')
  return { ...account, companyId, outletId }
}

/** Runs `fn` inside the main Durable Object with its storage (transactions included), for calls that need an injected clock. */
export const inStorage = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))

export type ItemStep = { from_status: string; to_status: string; actor_user_id: number; at: string; reason: string | null; settled: number }

/** Every step a line went through, oldest first: the ones kept on the line, then its cancellation or void. */
export const itemHistory = (sql: SqlStorage, itemId: number): ItemStep[] => [
  ...(JSON.parse(sql.exec<{ history: string }>('SELECT history FROM resto_bill_items WHERE id = ?', itemId).one().history) as [string, string, number, string, number][])
    .map(([from_status, to_status, actor_user_id, at, settled]) => ({ from_status, to_status, actor_user_id, at, reason: null, settled })),
  ...sql.exec<ItemStep>('SELECT from_status, to_status, actor_user_id, at, reason, settled FROM resto_item_events WHERE item_id = ? ORDER BY id', itemId).toArray(),
]
