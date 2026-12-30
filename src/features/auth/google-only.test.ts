import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { saveSettings } from '@/features/settings/server'
import { STARTER_ACCOUNTS, SIGNUP_EDITABLE, PASSWORD, accountSession, bootstrapAdmin, call, cookieOf, secretOf } from '../../../tests/helpers'

const db = () => database(env)
const inMain = <T>(callback: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(db(), (_, state) => callback(state.storage))
const MEMBER_PASSWORD = secretOf('member', 'Permanent-member-123!')
const save = (cookie: string, section: string, changes: Record<string, unknown>) =>
  call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body: { changes } })
async function configure(cookie: string) {
  expect((await save(cookie, 'auth-google', { 'auth.googleEnabled': true, 'auth.googleClientId': 'mode-test.apps.googleusercontent.com', 'auth.googleClientSecret': 'mode-test-secret' })).status).toBe(200)
}
async function enable(cookie: string) {
  await configure(cookie)
  expect((await save(cookie, 'auth', { 'auth.loginMode': 'google-only' })).status).toBe(200)
}

describe.skipIf(!STARTER_ACCOUNTS)('Google-only member policy', () => {
  it('rejects member password login at the server while admin password login stays available', async () => {
    const { cookie } = await bootstrapAdmin()
    await accountSession(cookie, 'member')
    await inMain(storage => storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.loginMode', '\"google-only\"', '2026-11-21T00:00:00Z')"))
    const member = await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: MEMBER_PASSWORD } })
    expect(member.status).toBe(401)
    expect(member.headers.get('set-cookie')).toBeNull()
    expect((await call('/api/auth/login', { method: 'POST', body: { username: 'owner', password: PASSWORD } })).status).toBe(200)
  })

  it('validates Google prerequisites atomically and prevents disabling or clearing them until switching back', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await save(cookie, 'auth', { 'auth.loginMode': 'google-only', 'auth.publicSignup': true })).status).toBe(422)
    const before = await (await call('/api/auth/settings')).json<Record<string, unknown>>()
    expect(before).toMatchObject({ 'auth.loginMode': 'password', 'auth.publicSignup': false })
    await enable(cookie)
    for (const changes of [{ 'auth.googleEnabled': false }, { 'auth.googleEnabled': null }, { 'auth.googleClientId': '' }, { 'auth.googleClientId': null }, { 'auth.googleClientSecret': null }]) {
      expect((await save(cookie, 'auth-google', changes)).status).toBe(422)
      expect(await db().authGoogleConfig()).not.toBeNull()
    }
    expect((await save(cookie, 'auth', { 'auth.loginMode': null })).status).toBe(200)
    expect((await save(cookie, 'auth-google', { 'auth.googleEnabled': false, 'auth.googleClientSecret': null })).status).toBe(200)
  })

  it('requires enabled Google and a decryptable secret, without partially opening signup', async () => {
    const { cookie } = await bootstrapAdmin()
    await configure(cookie)
    expect((await save(cookie, 'auth-google', { 'auth.googleEnabled': false })).status).toBe(200)
    expect((await save(cookie, 'auth', { 'auth.loginMode': 'google-only' })).status).toBe(422)
    expect((await save(cookie, 'auth-google', { 'auth.googleEnabled': true })).status).toBe(200)
    await inMain(storage => storage.sql.exec("UPDATE settings SET value = ? WHERE key = 'auth.googleClientSecret'", JSON.stringify('invalid-encrypted-secret')))
    expect((await save(cookie, 'auth', { 'auth.loginMode': 'google-only', 'auth.publicSignup': true })).status).toBe(422)
    expect(await (await call('/api/auth/settings')).json()).toMatchObject({ 'auth.loginMode': 'password', 'auth.publicSignup': false })
  })

  it('rejects activation if another settings save removes the secret during decryption', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie, 'member')
    await configure(cookie)
    const result = await inMain(async storage => {
      const decrypt = crypto.subtle.decrypt.bind(crypto.subtle)
      const concurrent = vi.spyOn(crypto.subtle, 'decrypt').mockImplementationOnce(async (...args) => {
        const plaintext = await decrypt(...args)
        const removed = await saveSettings(storage, env, cookie.split('=')[1]!, 'auth-google', { 'auth.googleClientSecret': null })
        expect(removed).toHaveProperty('settings')
        return plaintext
      })
      try {
        return await saveSettings(storage, env, cookie.split('=')[1]!, 'auth', { 'auth.loginMode': 'google-only' })
      } finally { concurrent.mockRestore() }
    })
    expect(result).toMatchObject({ status: 422, errors: { 'auth.loginMode': expect.any(String) } })
    expect(await (await call('/api/auth/settings')).json()).toMatchObject({ 'auth.loginMode': 'password' })
    expect(await (await call('/api/auth/me', { cookie: member })).json()).toMatchObject({ user: { role: 'member' } })
  })

  it('ends member sessions but preserves accounts, admin access and admin password management', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie, 'member')
    const original = await inMain(storage => storage.sql.exec<{ password_hash: string }>("SELECT password_hash FROM users WHERE username = 'member'").one().password_hash)
    await enable(cookie)
    expect(await (await call('/api/auth/me', { cookie: member })).json()).toMatchObject({ user: null })
    expect(await (await call('/api/auth/me', { cookie })).json()).toMatchObject({ user: { role: 'admin' } })
    expect(await inMain(storage => storage.sql.exec<{ password_hash: string }>("SELECT password_hash FROM users WHERE username = 'member'").one().password_hash)).toBe(original)
    const created = await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'second_admin', password: PASSWORD, role: 'admin', current_password: PASSWORD } })
    expect(created.status).toBe(201)
    const { user } = await created.json<{ user: { id: number } }>()
    expect((await call(`/api/admin/users/${user.id}`, { method: 'PUT', cookie, body: { password: 'Temporary-admin-123!', current_password: PASSWORD } })).status).toBe(200)
    const login = await call('/api/auth/login', { method: 'POST', body: { username: 'second_admin', password: 'Temporary-admin-123!' } })
    expect(login.status).toBe(200)
    expect((await call('/api/auth/password', { method: 'POST', cookie: cookieOf(login), body: { currentPassword: 'Temporary-admin-123!', newPassword: 'Permanent-admin-123!' } })).status).toBe(200)
    expect(await db().recoverAdmin('second_admin', PASSWORD)).toMatchObject({ success: true })
    expect((await call('/api/auth/login', { method: 'POST', body: { username: 'second_admin', password: PASSWORD } })).status).toBe(200)
    expect((await save(cookie, 'auth', { 'auth.loginMode': 'password' })).status).toBe(200)
    expect((await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: MEMBER_PASSWORD } })).status).toBe(200)
  })

  it.skipIf(!SIGNUP_EDITABLE)('rejects member password creation and changes, while Google signup follows public registration', async () => {
    const { cookie } = await bootstrapAdmin()
    await enable(cookie)
    expect(await db().authGoogleLogin('new-sub', 'new@example.test')).toMatchObject({ code: 'registration_closed' })
    expect((await save(cookie, 'auth', { 'auth.publicSignup': true })).status).toBe(200)
    expect((await call('/api/auth/register', { method: 'POST', body: { username: 'password_signup', password: secretOf('member') } })).status).toBe(403)
    expect((await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'password_member', password: secretOf('member'), role: 'member' } })).status).toBe(403)
    const google = await db().authGoogleLogin('new-sub', 'new@example.test')
    if ('error' in google) throw new Error(google.error)
    expect(google.user.role).toBe('member')
    const memberCookie = cookie.split('=')[0] + '=' + google.token
    expect((await call(`/api/admin/users/${google.user.id}`, { method: 'PUT', cookie, body: { password: secretOf('member') } })).status).toBe(403)
    expect((await call('/api/auth/password', { method: 'POST', cookie: memberCookie, body: { currentPassword: secretOf('member'), newPassword: MEMBER_PASSWORD } })).status).toBe(403)
    expect((await call('/password', { cookie: memberCookie })).headers.get('location')).toBe('/app')
    expect((await call('/signup?next=%2Fapp%2Fnotes')).headers.get('location')).toBe('/login?next=%2Fapp%2Fnotes')
    expect((await call('/signup?next=https%3A%2F%2Fevil.test')).headers.get('location')).toBe('/login')
    expect((await save(cookie, 'auth', { 'auth.publicSignup': false })).status).toBe(200)
    expect(await db().authGoogleLogin('new-sub', 'new@example.test')).toHaveProperty('token')
    expect(await db().authGoogleLogin('other-sub', 'other@example.test')).toMatchObject({ code: 'registration_closed' })
  })

  it.skipIf(!SIGNUP_EDITABLE)('does not trap linked members with old temporary passwords and restores the flag in password mode', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await save(cookie, 'auth', { 'auth.publicSignup': true })).status).toBe(200)
    const account = await db().authGoogleLogin('linked-sub', 'linked@example.test')
    if ('error' in account) throw new Error(account.error)
    expect((await call(`/api/admin/users/${account.user.id}`, { method: 'PUT', cookie, body: { password: secretOf('member') } })).status).toBe(200)
    await enable(cookie)
    const google = await db().authGoogleLogin('linked-sub', 'linked@example.test')
    if ('error' in google) throw new Error(google.error)
    expect(google.user).toMatchObject({ has_password: true, must_change_password: false })
    const memberCookie = cookie.split('=')[0] + '=' + google.token
    expect((await call('/app/notes', { cookie: memberCookie })).status).toBe(200)
    expect((await call('/api/auth/profile', { method: 'PUT', cookie: memberCookie, body: { display_name: 'New Name' } })).status).toBe(200)
    expect((await save(cookie, 'auth', { 'auth.loginMode': 'password' })).status).toBe(200)
    expect(await (await call('/api/auth/me', { cookie: memberCookie })).json()).toMatchObject({ user: { must_change_password: true } })
    expect((await call('/app/notes', { cookie: memberCookie })).headers.get('location')).toBe('/password')
  })

  it('keeps bootstrap password setup available even with a project defaulting to Google-only', async () => {
    await inMain(storage => storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.loginMode', '\"google-only\"', '2026-11-21T00:00:00Z')"))
    expect((await call('/login')).headers.get('location')).toBe('/setup')
    expect((await bootstrapAdmin()).user.role).toBe('admin')
  })
})
