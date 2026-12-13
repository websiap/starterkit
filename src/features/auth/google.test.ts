import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { LOGIN, NORMALIZE_USERNAME } from '@/app.config'
import { database } from '@/server/db'
import { usernameFromEmail } from './server'
import { SIGNUP_EDITABLE, STARTER_ACCOUNTS, bootstrapAdmin, call, loginName, secretOf } from '../../../tests/helpers'

// Deployment secrets are absent in the test Worker. Exercise account/state policy through the real RPC,
// and the disabled public HTTP surface without mutating cloudflare:workers bindings.
const db = () => database(env)
const inMain = <T>(callback: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(db(), (_, state) => callback(state.storage))
const BROWSER = 'b'.repeat(64)
const VERIFIER = 'v'.repeat(43)
const EMAIL = 'google@example.test'

async function signup(cookie: string, enabled: boolean) {
  expect((await call('/api/admin/settings/auth', {
    method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': enabled } },
  })).status).toBe(200)
}

async function start(browser = BROWSER, client = 'google-client', next = '/admin?tab=profile') {
  const result = await db().authGoogleStart(browser, VERIFIER, next, client)
  if ('error' in result) throw new Error(result.error)
  return result.state
}

async function googleAccount(sub = 'google-sub', email = EMAIL) {
  const result = await db().authGoogleLogin(sub, email)
  if ('error' in result) throw new Error(result.error)
  return result
}

async function counts() {
  return inMain(storage => ({
    users: storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM users').one().count,
    sessions: storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM auth_sessions').one().count,
  }))
}

describe('Google without deployment credentials', () => {
  it('does not advertise Google or start a flow, and rejects callbacks without issuing a cookie', async () => {
    expect(await (await call('/api/auth/me')).json()).not.toHaveProperty('google')
    for (const path of ['/api/auth/google/start?next=%2Fadmin', '/api/auth/google/callback?state=invalid&code=invalid']) {
      const response = await call(path)
      expect(response.status).toBe(404)
      expect(await response.json()).toHaveProperty('error')
      expect(response.headers.get('set-cookie')).toBeNull()
    }
    expect(await counts()).toEqual({ users: 0, sessions: 0 })
  })
})

describe('Google browser-bound state RPC', () => {
  it('creates unpredictable state, preserves PKCE and next, and consumes only once under concurrent callbacks', async () => {
    const state = await start()
    const other = await start()
    expect(state).not.toBe(other)
    expect(state.length).toBeGreaterThanOrEqual(32)
    expect(state).not.toBe(BROWSER)
    expect(state).not.toBe(VERIFIER)
    const attempts = await Promise.all([db().authGoogleConsume(state, BROWSER), db().authGoogleConsume(state, BROWSER)])
    expect(attempts.filter(result => 'verifier' in result)).toEqual([{ verifier: VERIFIER, next: '/admin?tab=profile' }])
    expect(attempts.filter(result => 'error' in result)).toHaveLength(1)
    expect(await db().authGoogleConsume(state, BROWSER)).toHaveProperty('error')
    expect(await db().authGoogleConsume(other, BROWSER)).toEqual({ verifier: VERIFIER, next: '/admin?tab=profile' })
    expect(await counts()).toEqual({ users: 0, sessions: 0 })
  })

  it('rejects a different browser and unknown or malformed states without creating a session', async () => {
    const state = await start()
    expect(await db().authGoogleConsume(state, 'c'.repeat(64))).toHaveProperty('error')
    expect(await db().authGoogleConsume('unknown-state', BROWSER)).toHaveProperty('error')
    expect(await db().authGoogleConsume('', BROWSER)).toHaveProperty('error')
    expect(await counts()).toEqual({ users: 0, sessions: 0 })
  })

  it('stores only hashes of state/browser and refuses expired flows', async () => {
    const state = await start()
    const stored = await inMain(storage => storage.sql.exec<{
      state_hash: string; browser_hash: string; verifier: string; expires_at: number
    }>('SELECT state_hash, browser_hash, verifier, expires_at FROM auth_google_flows').one())
    expect(stored.state_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(stored.browser_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(stored.state_hash).not.toBe(state)
    expect(stored.browser_hash).not.toBe(BROWSER)
    expect(stored.verifier).toBe(VERIFIER)
    expect(stored.expires_at).toBeGreaterThan(Date.now())
    expect(stored.expires_at).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000)
    await inMain(storage => {
      storage.sql.exec('UPDATE auth_google_flows SET expires_at = ?', Date.now() - 1)
    })
    expect(await db().authGoogleConsume(state, BROWSER)).toHaveProperty('error')
    expect(await db().authGoogleConsume(state, BROWSER)).toHaveProperty('error')
    expect(await counts()).toEqual({ users: 0, sessions: 0 })
  })

  it('rejects unsafe redirect destinations and malformed PKCE/browser inputs', async () => {
    for (const next of ['https://evil.example/', '//evil.example/', '/\\evil.example/', '/admin\nLocation:evil']) {
      expect(await db().authGoogleStart(BROWSER, VERIFIER, next, 'client')).toMatchObject({ status: 400 })
    }
    expect(await db().authGoogleStart('', VERIFIER, '/', 'client')).toMatchObject({ status: 400 })
    expect(await db().authGoogleStart(BROWSER, 'short', '/', 'client')).toMatchObject({ status: 400 })
    expect(await db().authGoogleStart(BROWSER, VERIFIER, '/', null)).toMatchObject({ status: 400 })
  })

  it('limits starts by client without blocking another client', async () => {
    const attempts = []
    for (let i = 0; i < 6; i++) attempts.push(await db().authGoogleStart(BROWSER, VERIFIER, '/', 'limited-client'))
    expect(attempts.slice(0, 5).every(result => 'state' in result)).toBe(true)
    expect(attempts[5]).toMatchObject({ status: 429 })
    expect(await db().authGoogleStart(BROWSER, VERIFIER, '/', 'another-client')).toHaveProperty('state')
  })
})

describe('usernameFromEmail', () => {
  it('turns the local part into a valid username, or null', () => {
    expect(usernameFromEmail('Budi.Santoso@gmail.com')).toBe('budi-santoso')
    expect(usernameFromEmail('budi+kerja@gmail.com')).toBe('budi')
    expect(usernameFromEmail('a..b--c__d@x.test')).toBe('a-b-c__d')
    expect(usernameFromEmail('-.budi.-@x.test')).toBe('budi')
    expect(usernameFromEmail('ab@x.test')).toBeNull()
    expect(usernameFromEmail('...@x.test')).toBeNull()
    expect(usernameFromEmail(`${'a'.repeat(39)}.b@x.test`)).toBe('a'.repeat(39))
    expect(usernameFromEmail(`${'a'.repeat(60)}@x.test`)).toBe('a'.repeat(40))
  })
})

describe('Google account policy RPC', () => {
  it('cannot bootstrap the first administrator even when signup is enabled in storage', async () => {
    await inMain(storage => {
      storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now')")
    })
    expect(await db().authGoogleLogin('first-google-sub', EMAIL)).toHaveProperty('error')
    expect(await counts()).toEqual({ users: 0, sessions: 0 })
    expect((await bootstrapAdmin()).user.role).toBe('admin')
  })

  it('refuses a new identity while public signup is closed', async () => {
    await bootstrapAdmin()
    const before = await counts()
    expect(await db().authGoogleLogin('closed-sub', EMAIL)).toMatchObject({ status: 409 })
    expect(await counts()).toEqual(before)
  })

  it.skipIf(!SIGNUP_EDITABLE)('creates a member with a working starter session and keeps identity stable after signup closes', async () => {
    const { cookie } = await bootstrapAdmin()
    await signup(cookie, true)
    const first = await googleAccount()
    expect(first.user).toMatchObject({ role: 'member', active: true, must_change_password: false })
    expect(first.token).toMatch(/^[a-f0-9]{64}$/)
    expect(await db().authStatus(first.token)).toMatchObject({ setup: false, user: first.user })
    if (LOGIN === 'username') expect(first.user.username).toMatch(/^[a-z0-9_-]{3,40}$/)
    else expect(first.user.username).toBe(EMAIL)
    const stored = await inMain(storage => storage.sql.exec<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = ?', first.user.id,
    ).one())
    expect(stored.password_hash).not.toMatch(/^pbkdf2-sha256\$/)
    await signup(cookie, false)
    const again = await googleAccount('google-sub', 'changed@example.test')
    expect(again.user.id).toBe(first.user.id)
    expect(again.token).not.toBe(first.token)
    expect(await db().authStatus(again.token)).toMatchObject({ user: { id: first.user.id } })
    expect(await counts()).toEqual({ users: 2, sessions: 3 })
  })

  it.skipIf(!SIGNUP_EDITABLE || LOGIN !== 'username' || !!NORMALIZE_USERNAME)('names a new account after its email, with a number when taken', async () => {
    const { cookie } = await bootstrapAdmin()
    await signup(cookie, true)
    expect((await googleAccount('sub-1', 'Budi.Santoso+kerja@example.test')).user.username).toBe('budi-santoso')
    expect((await googleAccount('sub-2', 'budi.santoso@other.test')).user.username).toBe('budi-santoso-2')
    expect((await googleAccount('sub-3', 'budi_santoso@other.test')).user.username).toBe('budi_santoso')
    expect((await googleAccount('sub-4', 'budi-santoso@third.test')).user.username).toBe('budi-santoso-3')
    expect((await googleAccount('sub-5', 'ab@example.test')).user.username).toMatch(/^google_[a-f0-9]{32}$/)
    // The name stays when the Google email changes.
    expect((await googleAccount('sub-1', 'new.name@example.test')).user.username).toBe('budi-santoso')
  })

  it.skipIf(!SIGNUP_EDITABLE || LOGIN !== 'username' || !NORMALIZE_USERNAME)('keeps a random username when the project formats usernames itself', async () => {
    const { cookie } = await bootstrapAdmin()
    await signup(cookie, true)
    expect((await googleAccount('sub-1', 'budi@example.test')).user.username).toMatch(/^google_[a-f0-9]{32}$/)
  })

  it.skipIf(!SIGNUP_EDITABLE)('rejects invalid provider identity/email input without creating users or sessions', async () => {
    const { cookie } = await bootstrapAdmin()
    await signup(cookie, true)
    const before = await counts()
    for (const [sub, email] of [[null, EMAIL], ['', EMAIL], ['   ', EMAIL], [12, EMAIL], ['valid-sub', null], ['valid-sub', 'not-an-email']]) {
      expect(await db().authGoogleLogin(sub, email)).toHaveProperty('error')
    }
    expect(await counts()).toEqual(before)
  })

  it.skipIf(!SIGNUP_EDITABLE)('does not merge different Google identities that share an email', async () => {
    const { cookie } = await bootstrapAdmin()
    await signup(cookie, true)
    const first = await googleAccount('first-sub')
    const second = await db().authGoogleLogin('second-sub', EMAIL)
    if (LOGIN === 'email') expect(second).toHaveProperty('error')
    else {
      expect(second).toHaveProperty('user')
      if ('user' in second) expect(second.user.id).not.toBe(first.user.id)
    }
    expect((await googleAccount('first-sub')).user.id).toBe(first.user.id)
  })

  it.skipIf(!SIGNUP_EDITABLE)('does not link a password account by matching its login email', async () => {
    const { cookie, user } = await bootstrapAdmin()
    await signup(cookie, true)
    const result = await db().authGoogleLogin('not-the-admin', LOGIN === 'email' ? loginName('owner') : EMAIL)
    if (LOGIN === 'email') expect(result).toHaveProperty('error')
    else {
      expect(result).toHaveProperty('user')
      if ('user' in result) expect(result.user.id).not.toBe(user.id)
    }
    expect(await db().authStatus(cookie.split('=')[1]!)).toMatchObject({ user: { id: user.id, role: 'admin' } })
  })

  it.skipIf(!SIGNUP_EDITABLE || !STARTER_ACCOUNTS)('denies disabled linked users and preserves forced password-change policy', async () => {
    const { cookie } = await bootstrapAdmin()
    await signup(cookie, true)
    const account = await googleAccount()
    expect((await call(`/api/admin/users/${account.user.id}`, {
      method: 'PUT', cookie, body: { active: false },
    })).status).toBe(200)
    const before = await counts()
    expect(await db().authGoogleLogin('google-sub', EMAIL)).toHaveProperty('error')
    expect(await counts()).toEqual(before)
    expect(await db().authStatus(account.token)).toMatchObject({ user: null })
    expect((await call(`/api/admin/users/${account.user.id}`, {
      method: 'PUT', cookie, body: { active: true, password: secretOf('member', 'Reset-password-123!') },
    })).status).toBe(200)
    const beforeResetLogin = await counts()
    expect(await db().authGoogleLogin('google-sub', EMAIL)).toMatchObject({ status: 403 })
    expect(await counts()).toEqual(beforeResetLogin)
  })
})
