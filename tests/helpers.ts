import { exports } from 'cloudflare:workers'
import { registry } from '@/features/settings/registry'
import { LOGIN, PROJECT, pinOf } from '@/app.config'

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

/**
 * What an account with `role` uses where a test says `password`: the password itself, or with ProjectConfig `memberPin`
 * a member's PIN derived from it (the same one for the same password). Shared tests use it for every member account.
 */
export function secretOf(role: 'member' | 'admin', password: string = PASSWORD): string {
  const digits = pinOf(role)
  if (!digits) return password
  let hash = 7
  for (const char of password) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_003
  return String(hash).padStart(digits, '4').slice(-digits)
}

/** The body that changes an account's role: with ProjectConfig `memberPin` it also needs the other kind of secret, and for an admin the password of the admin who does it (`bootstrapAdmin`). */
export const roleChange = (role: 'member' | 'admin') => ({ role, current_password: PASSWORD, ...(pinOf('member') ? { password: secretOf(role) } : {}) })

/** The name a test account signs in with: `name`, or `name@example.test` in a project that signs in by email. */
export const loginName = (name: string) => (LOGIN === 'email' ? `${name}@example.test` : name)

/**
 * Whether accounts are the starter's: usernames, managed through its /api/admin/users. Tests of that API skip in a
 * project that signs in by email or serves its own users page (ProjectConfig `login`, `replace`).
 */
export const STARTER_ACCOUNTS = LOGIN === 'username' && !PROJECT.replace?.['/api/admin/users']

/** Whether a starter plugin is on. A project turns some off (`disabled` in src/project/config.ts); tests that need one skip. */
export const pluginEnabled = (name: string) => !PROJECT.disabled?.includes(name)

/** Registers the first admin (signing in as `loginName(name)`) and returns its session cookie and user. */
export async function bootstrapAdmin(name = 'owner') {
  const response = await call('/api/auth/register', { method: 'POST', body: { username: loginName(name), password: PASSWORD } })
  if (response.status !== 200) throw new Error(`register failed: ${response.status} ${await response.text()}`)
  const { user } = await response.json<{ user: { id: number; role: string } }>()
  return { cookie: cookieOf(response), user }
}

// Account management through the API, for tests shared with project branches (the backup tests). A project whose
// accounts work differently (by email, activation links) exports its own `MULTIPLE_ADMINS`, `addAccount`, or
// `accountSession` from src/project/testing.ts (a file `main` does not have); they replace the ones below.
type ProjectTesting = { MULTIPLE_ADMINS?: boolean; addAccount?: typeof starterAddAccount; accountSession?: typeof starterAccountSession }
const project: ProjectTesting = Object.values(import.meta.glob<ProjectTesting>('/src/project/testing.ts', { eager: true }))[0] ?? {}

/** Whether the project allows more than one admin. A project with a single admin sets false; tests that need two skip. */
export const MULTIPLE_ADMINS = project.MULTIPLE_ADMINS ?? true

/**
 * The public settings a project's own plugins add, at their defaults: tests of the starter's public settings expect
 * these besides the starter's.
 */
export const PROJECT_PUBLIC_SETTINGS: Record<string, unknown> = Object.fromEntries(Object.entries(registry.settings)
  .filter(([key, definition]) => 'public' in definition && definition.public && !['site.title', 'auth.publicSignup'].includes(key))
  .map(([key, definition]) => [key, definition.default]))

/** Whether an admin may turn `auth.publicSignup` on. A project that hides it (signup always closed) skips the tests that do. */
export const SIGNUP_EDITABLE = !registry.settings['auth.publicSignup']?.hidden

/** A write every project has: an admin creates an account. Resolves to the HTTP response, `ok` on success. */
export const addAccount = (...args: Parameters<typeof starterAddAccount>) => (project.addAccount ?? starterAddAccount)(...args)

/** Creates an account, signs in as it, and finishes the first-login password change. Returns its session cookie. */
export const accountSession = (...args: Parameters<typeof starterAccountSession>) => (project.accountSession ?? starterAccountSession)(...args)

function starterAddAccount(adminCookie: string, name: string, role: 'member' | 'admin' = 'member') {
  return call('/api/admin/users', { method: 'POST', cookie: adminCookie, body: { username: name, password: secretOf(role), role, current_password: PASSWORD } })
}

async function starterAccountSession(adminCookie: string, name = 'alice', role: 'member' | 'admin' = 'member') {
  const created = await addAccount(adminCookie, name, role)
  if (!created.ok) throw new Error(`addAccount failed: ${created.status} ${await created.text()}`)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: name, password: secretOf(role) } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: secretOf(role), newPassword: secretOf(role, 'Permanent-member-123!') } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: name, password: secretOf(role, 'Permanent-member-123!') } }))
}
