import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const PASS = 'Donatur-password-123!'
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
const settings = (cookie: string, changes: Record<string, unknown>) => call('/api/admin/settings/donations-accounts', { method: 'PUT', cookie, body: { changes } })
const signup = (body: Record<string, unknown>, ip = '203.0.113.1') => call('/api/akun/daftar', { method: 'POST', body: { name: 'Rina', whatsapp: '0812-3456-0789', password: PASS, ...body }, ip })
const openSignup = async () => {
  const { cookie } = await bootstrapAdmin()
  expect((await settings(cookie, { 'donations.signupOpen': true })).status).toBe(200)
  return cookie
}

describe('signup at /daftar', () => {
  it('is closed by default; guests can still donate', async () => {
    await bootstrapAdmin()
    const response = await signup({})
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Pendaftaran akun sedang ditutup. Anda tetap bisa berdonasi tanpa akun.' })
    expect((await call('/daftar', { headers: { 'Content-Type': 'text/html' } })).status).toBe(200)
  })

  it('creates the account, its party and a session in one step', async () => {
    await openSignup()
    const response = await signup({ email: 'Rina@Contoh.id' })
    expect(response.status).toBe(200)
    const cookie = cookieOf(response)
    const { profile } = await (await call('/api/akun/profil', { cookie })).json<{ profile: Record<string, unknown> }>()
    expect(profile).toMatchObject({ name: 'Rina', whatsapp: '6281234560789', whatsappVerified: false, email: 'rina@contoh.id', bank: null })
    const account = await inMain(sql => sql.exec<{ username: string; role: string; must_change_password: number }>("SELECT username, role, must_change_password FROM users WHERE username = '6281234560789'").one())
    expect(account).toEqual({ username: '6281234560789', role: 'member', must_change_password: 0 })
    // The number signs in however it is typed.
    expect((await call('/api/auth/login', { method: 'POST', body: { username: '+62 812 3456 0789', password: PASS } })).status).toBe(200)
  })

  it('asks for the consent the organization set', async () => {
    const admin = await openSignup()
    await settings(admin, { 'donations.signupConsent': 'Saya setuju data saya dipakai untuk laporan donasi.' })
    expect(await (await signup({})).json()).toEqual({ error: 'Centang persetujuan untuk mendaftar.' })
    expect((await signup({ consent: true })).status).toBe(200)
    expect(await inMain(sql => sql.exec<{ consent: number }>('SELECT consent_at IS NOT NULL AS consent FROM donations_parties').one().consent)).toBe(1)
  })

  it('refuses a number already in use and invalid input', async () => {
    await openSignup()
    expect((await signup({})).status).toBe(200)
    const again = await signup({ whatsapp: '+6281234560789' }, '203.0.113.2')
    expect(again.status).toBe(409)
    expect(await again.json()).toEqual({ error: 'Nomor ini sudah terdaftar. Silakan masuk, atau hubungi CS bila lupa kata sandi.' })
    for (const body of [{ name: '' }, { whatsapp: 'budi' }, { whatsapp: '0812' }, { password: 'pendek' }, { email: 'bukan-email' }])
      expect((await signup(body, '203.0.113.3')).status, JSON.stringify(body)).toBe(400)
  })

  it('limits attempts per client', async () => {
    await openSignup()
    const statuses = []
    for (let i = 0; i < 6; i++) statuses.push((await signup({ whatsapp: `08123456000${i}` }, '203.0.113.9')).status)
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429])
  })
})

describe('own profile', () => {
  it('gives the account the profile\'s name, so the sidebar and greetings stop showing the login number', async () => {
    const { cookie } = await bootstrapAdmin('6281100000001')
    await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: 'Admin Yayasan', salutation: '', bio: '', address: '' } })
    const me = await (await call('/api/auth/me', { cookie })).json<{ user: { display_name?: string } }>()
    expect(me.user.display_name).toBe('Admin Yayasan')
  })

  it('an administrator from setup has none until the first save, which takes the login number', async () => {
    const { cookie } = await bootstrapAdmin('6281100000001')
    expect(await (await call('/api/akun/profil', { cookie })).json()).toEqual({ profile: null })
    const saved = await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: 'Admin Yayasan', salutation: 'Bapak', bio: 'Pengurus', address: 'Bandung' } })
    expect(saved.status).toBe(200)
    expect((await saved.json<{ profile: Record<string, unknown> }>()).profile).toMatchObject({ name: 'Admin Yayasan', salutation: 'Bapak', whatsapp: '6281100000001', email: '' })
    expect((await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: '' } })).status).toBe(400)
  })

  it('changes the bank account only with the current password', async () => {
    await openSignup()
    const cookie = cookieOf(await signup({}))
    const bank = (password: string) => call('/api/akun/rekening', { method: 'PUT', cookie, body: { name: 'BCA', account: '1234-5678 90', holder: 'Rina W', password } })
    const wrong = await bank('Salah-password-123!')
    expect(wrong.status).toBe(403)
    expect(await wrong.json()).toEqual({ error: 'Kata sandi salah.' })
    const right = await bank(PASS)
    expect(right.status).toBe(200)
    expect((await right.json<{ profile: { bank: unknown } }>()).profile.bank).toEqual({ name: 'BCA', account: '1234567890', holder: 'Rina W' })
  })

  it('needs an active account that changed its temporary password', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: '6281200000002', password: PASSWORD, role: 'member' } })
    const { user } = await created.json<{ user: { id: number } }>()
    // A forced password change comes first: the domain treats the account as not signed in yet.
    expect(await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (instance) => (instance as unknown as { donationsMyProfile(id: number): unknown }).donationsMyProfile(user.id)))
      .toEqual({ error: 'Silakan login.', status: 403 })
  })
})

describe('deleting a login', () => {
  it('keeps the party, unlinked', async () => {
    const admin = await openSignup()
    expect((await signup({})).status).toBe(200)
    const id = await inMain(sql => sql.exec<{ id: number }>("SELECT id FROM users WHERE username = '6281234560789'").one().id)
    expect((await call(`/api/admin/users/${id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await inMain(sql => sql.exec('SELECT user_id, name, whatsapp FROM donations_parties').toArray())).toEqual([{ user_id: null, name: 'Rina', whatsapp: '6281234560789' }])
  })
})
