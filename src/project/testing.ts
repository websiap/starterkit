import { call, cookieOf } from '../../tests/helpers'

// The shared tests' account helpers. The super admin adds an owner by email and the owner chooses a password through
// the activation link; there is one admin (`ulaslink_single_admin`), so tests that need two skip.

export const MULTIPLE_ADMINS = false

const emailOf = (name: string) => `${name}@example.test`

/** The API only adds owners (role `member`). */
export function addAccount(adminCookie: string, name: string, role: 'member' | 'admin' = 'member') {
  if (role === 'admin') throw new Error('This project has a single admin (MULTIPLE_ADMINS is false).')
  return call('/api/admin/users', { method: 'POST', cookie: adminCookie, body: { action: 'create', email: emailOf(name) } })
}

/** Adds an owner, activates it through its link, and signs in. Returns its session cookie. */
export async function accountSession(adminCookie: string, name = 'alice', role: 'member' | 'admin' = 'member') {
  const created = await addAccount(adminCookie, name, role)
  if (!created.ok) throw new Error(`addAccount failed: ${created.status} ${await created.text()}`)
  const token = new URL((await created.json<{ link: string }>()).link).searchParams.get('token')
  await call('/api/auth/activate', { method: 'POST', body: { token, password: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: emailOf(name), password: 'Permanent-member-123!' } }))
}
