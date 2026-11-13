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
export async function bootstrapAdmin(email = 'admin@example.test') {
  const response = await call('/api/auth/register', { method: 'POST', body: { email, password: PASSWORD } })
  if (response.status !== 200) throw new Error(`register failed: ${response.status} ${await response.text()}`)
  const { user } = await response.json<{ user: { id: number; role: string; email: string } }>()
  return { cookie: cookieOf(response), user }
}

// Account management through the API, for tests shared with the starter (the backup tests). The starter's versions
// post a username and password; on this branch an admin creates an owner by email and the owner sets a password
// through the activation link, so these two are replaced here and the shared tests stay unchanged.

/** This project allows one admin (`ulaslink_single_admin`), so tests that need two skip. */
export const MULTIPLE_ADMINS = false

const emailOf = (name: string) => `${name}@example.test`

/**
 * A write every project has: an admin creates an account. Resolves to the HTTP response, `ok` on success.
 * The API only creates owners (role `member`).
 */
export function addAccount(adminCookie: string, name: string, role: 'member' | 'admin' = 'member') {
  if (role === 'admin') throw new Error('This project has a single admin (MULTIPLE_ADMINS is false).')
  return call('/api/admin/users', { method: 'POST', cookie: adminCookie, body: { action: 'create', email: emailOf(name) } })
}

/** Creates an account, activates it through its link, and signs in. Returns its session cookie. */
export async function accountSession(adminCookie: string, name = 'alice', role: 'member' | 'admin' = 'member') {
  const created = await addAccount(adminCookie, name, role)
  if (!created.ok) throw new Error(`addAccount failed: ${created.status} ${await created.text()}`)
  const token = new URL((await created.json<{ link: string }>()).link).searchParams.get('token')
  await call('/api/auth/activate', { method: 'POST', body: { token, password: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { email: emailOf(name), password: 'Permanent-member-123!' } }))
}
