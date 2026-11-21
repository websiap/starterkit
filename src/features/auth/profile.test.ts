import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import type { AuthUser } from './contract'
import { SIGNUP_EDITABLE, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const db = () => database(env)
const PHOTO = 'https://lh3.googleusercontent.com/a/profile=s96-c'
const NEXT_PHOTO = 'https://lh5.googleusercontent.com/a/new-profile=s96-c'
const EMAIL = 'profile@example.test'

async function me(cookie: string) {
  const response = await call('/api/auth/me', { cookie })
  expect(response.status).toBe(200)
  const { user } = await response.json<{ user: AuthUser | null }>()
  if (!user) throw new Error('Expected an authenticated user')
  return user
}

const save = (cookie: string, body: unknown) => call('/api/auth/profile', { method: 'PUT', cookie, body })
const googleCookie = (cookie: string, token: string) => `${cookie.split('=')[0]}=${token}`

async function googleSignup() {
  const { cookie } = await bootstrapAdmin()
  expect((await call('/api/admin/settings/auth', {
    method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } },
  })).status).toBe(200)
  return cookie
}

async function googleAccount(name: string, picture: string) {
  const result = await db().authGoogleLogin('profile-sub', EMAIL, name, picture)
  if ('error' in result) throw new Error(result.error)
  return result
}

describe('own account profile', () => {
  it('trims the display name and persists it in the authenticated session without changing account fields', async () => {
    const { cookie } = await bootstrapAdmin()
    const before = await me(cookie)
    expect(before.has_password).toBe(true)
    const response = await save(cookie, { display_name: '  Nama Saya É  ' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ user: { ...before, display_name: 'Nama Saya É' } })
    expect(await me(cookie)).toEqual({ ...before, display_name: 'Nama Saya É' })

    const maximum = 'a'.repeat(200)
    expect((await save(cookie, { display_name: maximum })).status).toBe(200)
    expect((await me(cookie)).display_name).toBe(maximum)
  })

  it('only updates the signed-in member even when extra input targets another account or protected fields', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const member = await accountSession(admin, 'profile-member')
    const ownerBefore = await me(admin)
    const memberBefore = await me(member)
    expect(memberBefore.role).toBe('member')

    const response = await save(member, {
      display_name: 'Nama Anggota',
      id: ownerBefore.id,
      user_id: ownerBefore.id,
      username: 'take-over',
      role: 'admin',
      active: false,
      must_change_password: true,
      avatar_url: PHOTO,
      display_name_custom: false,
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ user: { ...memberBefore, display_name: 'Nama Anggota' } })
    expect(await me(member)).toEqual({ ...memberBefore, display_name: 'Nama Anggota' })
    expect(await me(admin)).toEqual(ownerBefore)
  })

  it('requires a valid authenticated session and leaves the profile unchanged', async () => {
    const { cookie } = await bootstrapAdmin()
    const before = await me(cookie)
    for (const session of ['', googleCookie(cookie, '0'.repeat(64))]) {
      const response = await save(session, { display_name: 'Tidak Diizinkan' })
      expect(response.status).toBe(401)
      expect(await response.json()).toHaveProperty('error', expect.any(String))
    }
    expect(await me(cookie)).toEqual(before)
  })

  it('rejects missing, non-string, empty, overlong, and control-containing names without modifying the saved name', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await save(cookie, { display_name: 'Nama Tersimpan' })).status).toBe(200)
    const before = await me(cookie)
    const invalidBodies: unknown[] = [
      undefined, null, [], {},
      ...[null, 42, true, {}, [], '', '   ', 'a'.repeat(201), 'Nama\u0000Baru', 'Nama\nBaru', 'Nama\rBaru', 'Nama\tBaru', 'Nama\u007fBaru', 'Nama\u0085Baru']
        .map(display_name => ({ display_name })),
    ]
    for (const body of invalidBodies) {
      const response = await save(cookie, body)
      expect(response.status).toBe(400)
      expect(await response.json()).toHaveProperty('error', expect.any(String))
    }
    expect(await me(cookie)).toEqual(before)
  })
})

describe('Google profile synchronization', () => {
  it.skipIf(!SIGNUP_EDITABLE)('lets admins identify and find Google users by name, email or internal username without exposing credentials', async () => {
    const admin = await googleSignup()
    const { user } = await googleAccount('Nama Google', PHOTO)
    for (const query of ['Nama Google', EMAIL, user.username]) {
      const response = await call(`/api/admin/users?q=${encodeURIComponent(query)}`, { cookie: admin })
      expect(response.status).toBe(200)
      const page = await response.json<{ items: AuthUser[]; total: number }>()
      expect(page.total).toBe(1)
      expect(page.items[0]).toMatchObject({ id: user.id, display_name: 'Nama Google', email: EMAIL })
      expect(page.items[0]).not.toHaveProperty('password_hash')
    }
  })

  it.skipIf(!SIGNUP_EDITABLE)('persists the Google name and picture and refreshes them until the name is edited', async () => {
    const admin = await googleSignup()
    const first = await googleAccount('  Nama Google  ', PHOTO)
    expect(first.user).toMatchObject({ display_name: 'Nama Google', avatar_url: PHOTO, email: EMAIL, role: 'member' })
    expect(first.user.has_password).toBe(false)
    expect(await me(googleCookie(admin, first.token))).toEqual(first.user)
    expect(await db().authStatus(first.token)).toMatchObject({ user: first.user })

    const again = await googleAccount('Nama Google Baru', NEXT_PHOTO)
    expect(again.user).toEqual({ ...first.user, display_name: 'Nama Google Baru', avatar_url: NEXT_PHOTO })
    expect(await me(googleCookie(admin, first.token))).toEqual(again.user)
  })

  it.skipIf(!SIGNUP_EDITABLE)('rejects unsafe Google picture URLs without replacing the saved profile or creating sessions', async () => {
    const admin = await googleSignup()
    const first = await googleAccount('Nama Google', PHOTO)
    const beforeSessions = await runInDurableObject(db(), (_, state) =>
      state.storage.sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM auth_sessions').one().total)
    for (const picture of [
      'http://lh3.googleusercontent.com/a/photo',
      'https://example.com/photo',
      'https://googleusercontent.com.evil.test/photo',
      'https://evilgoogleusercontent.com/photo',
      'https://user:password@lh3.googleusercontent.com/photo',
      'https://lh3.googleusercontent.com:8443/photo',
      '//lh3.googleusercontent.com/photo',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'not-a-url',
    ]) {
      expect(await db().authGoogleLogin('profile-sub', EMAIL, 'Jangan Disimpan', picture)).toMatchObject({
        status: 400, error: expect.any(String),
      })
    }
    expect(await runInDurableObject(db(), (_, state) =>
      state.storage.sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM auth_sessions').one().total)).toBe(beforeSessions)
    expect(await me(googleCookie(admin, first.token))).toEqual(first.user)
  })

  it.skipIf(!SIGNUP_EDITABLE)('preserves a custom name on later Google logins while refreshing the photo in every session', async () => {
    const admin = await googleSignup()
    const first = await googleAccount('Nama dari Google', PHOTO)
    const cookie = googleCookie(admin, first.token)
    expect((await save(cookie, { display_name: '  Nama Pilihan Saya  ', email: 'attacker@example.test' })).status).toBe(200)
    expect(await me(cookie)).toMatchObject({ display_name: 'Nama Pilihan Saya', email: EMAIL })

    const again = await googleAccount('Nama Google Berubah', NEXT_PHOTO)
    const expected = { ...first.user, display_name: 'Nama Pilihan Saya', avatar_url: NEXT_PHOTO }
    expect(again.user).toEqual(expected)
    expect(again.token).not.toBe(first.token)
    expect(await me(cookie)).toEqual(expected)
    expect(await me(googleCookie(admin, again.token))).toEqual(expected)
    expect(await db().authStatus(again.token)).toMatchObject({ user: expected })
  })
})
