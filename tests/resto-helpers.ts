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

// setupCompany() (company, outlets A and B, one logged-in account per role) is added in step 2, once the
// company and membership APIs exist. It builds on member() above.
