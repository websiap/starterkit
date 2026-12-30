import { PASSWORD, call, cookieOf, loginName, secretOf } from '../../tests/helpers'

// The shared tests' account helpers for a project that signs in by email (src/project/config.ts `login`): the same
// as the starter's, with `loginName(name)` (`<name>@example.test`) as what accounts sign in with.

export function addAccount(adminCookie: string, name: string, role: 'member' | 'admin' = 'member') {
  return call('/api/admin/users', { method: 'POST', cookie: adminCookie, body: { username: loginName(name), password: secretOf(role), role, current_password: PASSWORD } })
}

export async function accountSession(adminCookie: string, name = 'alice', role: 'member' | 'admin' = 'member') {
  const created = await addAccount(adminCookie, name, role)
  if (!created.ok) throw new Error(`addAccount failed: ${created.status} ${await created.text()}`)
  const username = loginName(name)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: secretOf(role) } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: secretOf(role), newPassword: secretOf(role, 'Permanent-member-123!') } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: secretOf(role, 'Permanent-member-123!') } }))
}
