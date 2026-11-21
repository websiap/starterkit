import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { Hono } from 'hono'
import { expect, it, vi } from 'vitest'
import type { Env } from '@/server/types'
import { GET } from './routes/api/auth/google/[action]'
import { bootstrapAdmin, call, cookieOf, SIGNUP_EDITABLE } from '../../../tests/helpers'
import { database } from '@/server/db'

it.skipIf(!SIGNUP_EDITABLE)('exchanges a browser-bound Google code and creates a usable member session', async () => {
  const { cookie } = await bootstrapAdmin()
  expect((await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } } })).ok).toBe(true)
  const app = new Hono<Env>().get('/api/auth/google/:action', GET)
  expect((await call('/api/admin/settings/auth-google', { method: 'PUT', cookie, body: { changes: { 'auth.googleEnabled': true, 'auth.googleClientId': 'google-test-client.apps.googleusercontent.com', 'auth.googleClientSecret': 'google-test-secret' } } })).ok).toBe(true)
  const availability = await (await call('/api/auth/me')).text()
  expect(JSON.parse(availability).google).toBe(true)
  expect(availability).not.toContain('google-test-secret')
  const adminSettings = await (await call('/api/admin/settings', { cookie })).text()
  expect(adminSettings).not.toContain('google-test-secret')
  const bindings = env
  const start = await app.request('http://example.com/api/auth/google/start?next=/app', {}, bindings)
  const authorization = new URL(start.headers.get('location')!)
  expect(authorization.origin).toBe('https://accounts.google.com')
  expect(authorization.searchParams.get('code_challenge_method')).toBe('S256')
  const state = authorization.searchParams.get('state')!
  const browserCookie = cookieOf(start)
  const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    // Preserve workerd request validation while intercepting Google's network responses.
    new Request(input, init)
    if (String(input) === 'https://oauth2.googleapis.com/token') {
      const body = init!.body as URLSearchParams
      expect(body.get('code')).toBe('test-code')
      expect(body.get('client_secret')).toBe('google-test-secret')
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.get('code_verifier')!)))
      const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      expect(challenge).toBe(authorization.searchParams.get('code_challenge'))
      return Response.json({ access_token: 'test-access-token', token_type: 'Bearer' })
    }
    expect(String(input)).toBe('https://www.googleapis.com/oauth2/v3/userinfo')
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer test-access-token')
    return Response.json({ sub: 'google-route-user', name: 'Ayu Pratama', email: 'route@example.test', email_verified: true })
  })
  try {
    const result = await app.request(`http://example.com/api/auth/google/callback?state=${state}&code=test-code`, { headers: { Cookie: browserCookie } }, bindings)
    expect(result.headers.get('location')).toBe('/app')
    const session = result.headers.getSetCookie().find(value => value.includes('_session='))!.split(';')[0]!
    const me = await (await call('/api/auth/me', { cookie: session })).json<{ user: { role: string; display_name?: string } }>()
    expect(me.user.role).toBe('member')
    expect(me.user.display_name).toBe('Ayu Pratama')
    const replay = await app.request(`http://example.com/api/auth/google/callback?state=${state}&code=test-code`, { headers: { Cookie: browserCookie } }, bindings)
    expect(replay.headers.get('location')).toBe('/login?google_error=1')
    expect(network).toHaveBeenCalledTimes(2)
    const renamed = await database(env).authGoogleLogin('google-route-user', 'route@example.test', 'Ayu Baru')
    expect('error' in renamed).toBe(false)
    const updated = await (await call('/api/auth/me', { cookie: session })).json<{ user: { display_name?: string } }>()
    expect(updated.user.display_name).toBe('Ayu Baru')
    expect((await call('/api/admin/settings/auth-google', { method: 'PUT', cookie, body: { changes: { 'auth.googleEnabled': false } } })).ok).toBe(true)
    expect((await call('/api/auth/google/start')).status).toBe(404)
    expect((await (await call('/api/auth/me')).json<{ google?: true }>()).google).toBeUndefined()
  } finally { network.mockRestore() }
})

it.skipIf(!SIGNUP_EDITABLE)('rejects a new Google identity when registration is closed but still signs in an existing identity', async () => {
  const { cookie } = await bootstrapAdmin()
  const signup = async (enabled: boolean) => {
    expect((await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': enabled } } })).ok).toBe(true)
  }
  await signup(false)
  expect((await call('/api/admin/settings/auth-google', { method: 'PUT', cookie, body: { changes: { 'auth.googleEnabled': true, 'auth.googleClientId': 'google-test-client.apps.googleusercontent.com', 'auth.googleClientSecret': 'google-test-secret' } } })).ok).toBe(true)
  const app = new Hono<Env>().get('/api/auth/google/:action', GET)
  const counts = () => runInDurableObject(database(env), (_, state) => ({
    users: state.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM users').one().count,
    sessions: state.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM auth_sessions').one().count,
  }))
  const callback = async () => {
    const start = await app.request('http://example.com/api/auth/google/start?next=/app', {}, env)
    const authorization = new URL(start.headers.get('location')!)
    expect(authorization.origin).toBe('https://accounts.google.com')
    const state = authorization.searchParams.get('state')!
    return app.request(`http://example.com/api/auth/google/callback?state=${state}&code=test-code`, { headers: { Cookie: cookieOf(start) } }, env)
  }
  const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    // Preserve workerd request validation while intercepting Google's network responses.
    new Request(input, init)
    if (String(input) === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'test-access-token', token_type: 'Bearer' })
    }
    expect(String(input)).toBe('https://www.googleapis.com/oauth2/v3/userinfo')
    return Response.json({ sub: 'google-closed-signup-user', name: 'Existing Google Member', email: 'closed-signup@example.test', email_verified: true })
  })
  try {
    const before = await counts()
    const rejected = await callback()
    expect(rejected.headers.get('location')).toBe('/login?google_error=registration_closed')
    expect(rejected.headers.getSetCookie().some(value => value.includes('_session='))).toBe(false)
    expect(await counts()).toEqual(before)

    await signup(true)
    const registered = await callback()
    expect(registered.headers.get('location')).toBe('/app')
    expect(registered.headers.getSetCookie().some(value => value.includes('_session='))).toBe(true)
    const afterSignup = await counts()
    expect(afterSignup).toEqual({ users: before.users + 1, sessions: before.sessions + 1 })

    await signup(false)
    const signedIn = await callback()
    expect(signedIn.headers.get('location')).toBe('/app')
    const session = signedIn.headers.getSetCookie().find(value => value.includes('_session='))!.split(';')[0]!
    const me = await (await call('/api/auth/me', { cookie: session })).json<{ user: { role: string; display_name?: string } }>()
    expect(me.user.role).toBe('member')
    expect(me.user.display_name).toBe('Existing Google Member')
    expect(await counts()).toEqual({ users: afterSignup.users, sessions: afterSignup.sessions + 1 })
    expect(network).toHaveBeenCalledTimes(6)
  } finally { network.mockRestore() }
})
