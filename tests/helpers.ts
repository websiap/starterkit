import { exports } from 'cloudflare:workers'

export const ORIGIN = 'http://example.com'

type CallOptions = { method?: string; body?: unknown; cookie?: string; ip?: string; headers?: Record<string, string> }

/** Calls the Worker under test with a same-origin JSON request by default. */
export function call(path: string, { method = 'GET', body, cookie = '', ip, headers = {} }: CallOptions = {}) {
  return exports.default.fetch(new Request(ORIGIN + path, {
    method,
    redirect: 'manual',
    headers: {
      Origin: ORIGIN,
      'Content-Type': 'application/json',
      Cookie: cookie,
      ...(ip ? { 'CF-Connecting-IP': ip } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

export const cookieOf = (response: Response) => response.headers.get('set-cookie')?.split(';')[0] ?? ''

export const PASSWORD = 'Initial-password-123!'

/** Registers the first admin and returns its session cookie and user. */
export async function bootstrapAdmin(username = 'owner') {
  const response = await call('/api/auth/register', { method: 'POST', body: { username, password: PASSWORD } })
  if (response.status !== 200) throw new Error(`register failed: ${response.status} ${await response.text()}`)
  const { user } = await response.json<{ user: { id: number; role: string } }>()
  return { cookie: cookieOf(response), user }
}

/** Creates a `member` account (the admin sets a temporary password, the member changes it) and returns its session cookie. */
export async function memberSession(admin: string, username = 'member') {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

// Account management through the API, for tests shared with project branches (the backup tests). A project whose
// accounts work differently (by email, activation links) replaces these two functions, not the tests that call them.

/** Whether the project allows more than one admin. A project with a single admin sets false; tests that need two skip. */
export const MULTIPLE_ADMINS = true

/** A write every project has: an admin creates an account. Resolves to the HTTP response, `ok` on success. */
export function addAccount(adminCookie: string, name: string, role: 'member' | 'admin' = 'member') {
  return call('/api/admin/users', { method: 'POST', cookie: adminCookie, body: { username: name, password: PASSWORD, role } })
}

/** Creates an account, signs in as it, and finishes the first-login password change. Returns its session cookie. */
export async function accountSession(adminCookie: string, name = 'alice', role: 'member' | 'admin' = 'member') {
  const created = await addAccount(adminCookie, name, role)
  if (!created.ok) throw new Error(`addAccount failed: ${created.status} ${await created.text()}`)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: name, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: name, password: 'Permanent-member-123!' } }))
}
