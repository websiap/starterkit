import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { PASSWORD, call, cookieOf } from './helpers'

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

// setupCompany() (company, outlets A and B, one logged-in account per role) is added in step 2, once the
// company and membership APIs exist. It builds on member() above.
