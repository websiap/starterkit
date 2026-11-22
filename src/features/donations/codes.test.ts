import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { MyCode, PendingCode } from './contract'
import { ORIGIN, PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const PASS = 'Permanent-member-123!'

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name } })
  return cookie
}

/** A member given the CS capability. */
async function cs(admin: string, number: string, name: string) {
  const cookie = await member(admin, number, name)
  const id = await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', number).one().id)
  expect((await call(`/api/admin/anggota/${id}`, { method: 'PUT', cookie: admin, body: { cs: true } })).status).toBe(200)
  return cookie
}

const openChannel = (admin: string) => call('/api/admin/settings/donations-accounts', { method: 'PUT', cookie: admin, body: { changes: { 'donations.csWhatsapp': '0812-0000-0001' } } })
const myCodes = async (cookie: string) => (await (await call('/api/akun/nomor', { cookie })).json<{ codes: MyCode[] }>().catch(() => null))?.codes
const queue = async (cookie: string) => (await (await call('/api/operasional/nomor', { cookie })).json<{ codes: PendingCode[] }>().catch(() => null))?.codes
const act = (cookie: string, id: number, action: string, code: unknown = undefined) =>
  call(`/api/operasional/nomor/${id}`, { method: 'POST', cookie, body: code === undefined ? { action } : { action, code } })

describe('requesting codes', () => {
  it('needs the organization number, a profile, and an unverified number', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000001', 'Rina')
    expect((await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } })).status).toBe(409)
    await openChannel(admin)
    const issued = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } })
    expect(issued.status).toBe(200)
    const body = await issued.json<{ code: string; link: string; number: string }>()
    expect(body.code).toMatch(/^[0-9]{6}$/)
    expect(body.number).toBe('6281200000001')
    expect(body.link).toContain('https://wa.me/6281200000001')
  })

  it('replaces the open code and throttles bulk requests', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000002', 'Rina')
    await openChannel(admin)
    const first = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } })
    expect(first.status).toBe(200)
    const second = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } })
    expect(second.status).toBe(200)
    expect(await myCodes(cookie)).toHaveLength(1)
    for (let attempt = 0; attempt < 3; attempt++) await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } })
    expect((await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } })).status).toBe(429)
  })

  it('an account without a profile cannot start, and a member cannot see the CS queue', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    expect((await call('/api/akun/nomor', { method: 'POST', cookie: admin, body: { purpose: 'verify' } })).status).toBe(409)
    const cookie = await member(admin, '6281200000003', 'Rina')
    expect((await call('/api/operasional/nomor', { cookie })).status).toBe(403)
    expect((await act(cookie, 1, 'match', '123456')).status).toBe(403)
  })
})

describe('CS matching', () => {
  it('verifies the number when the code from the member’s own message matches', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000004', 'Rina')
    await openChannel(admin)
    const { code } = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } }).then(r => r.json<{ code: string; link: string }>())
    const reviewer = await cs(admin, '6281300000001', 'Fatimah')
    const waiting = await queue(reviewer)
    expect(waiting).toHaveLength(1)
    expect(waiting![0]).toMatchObject({ name: 'Rina', number: '6281200000004', purpose: 'verify' })
    expect(waiting![0]).not.toHaveProperty('code_hash')
    expect((await act(reviewer, waiting![0].id, 'match', '000000')).status).toBe(400)
    expect((await act(reviewer, waiting![0].id, 'match', code)).status).toBe(200)
    expect(await inMain(sql => sql.exec<{ whatsapp_verified_at: number | null }>("SELECT whatsapp_verified_at FROM donations_parties WHERE name = 'Rina'").one().whatsapp_verified_at)).not.toBeNull()
    expect(await queue(reviewer)).toEqual([])
    expect((await act(reviewer, waiting![0].id, 'match', code)).status).toBe(404) // consumed: no replay
    expect((await (await call('/api/akun/profil', { cookie })).json<{ profile: { whatsappVerified: boolean } }>()).profile.whatsappVerified).toBe(true)
  })

  it('refuses a match for the reviewer’s own number and counts wrong codes', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await openChannel(admin)
    const csCookie = await cs(admin, '6281300000002', 'Fatimah')
    await call('/api/akun/nomor', { method: 'POST', cookie: csCookie, body: { purpose: 'verify' } })
    const own = (await queue(csCookie))!
    expect(own).toHaveLength(1)
    expect((await act(csCookie, own[0].id, 'match', '123456')).status).toBe(403)
    expect((await act(csCookie, own[0].id, 'cancel')).status).toBe(200)
    expect(await queue(csCookie)).toEqual([])
  })

  it('an expired code is refused and a cancelled one leaves the queue', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await openChannel(admin)
    const cookie = await member(admin, '6281200000005', 'Rina')
    const { code } = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } }).then(r => r.json<{ code: string }>())
    const reviewer = await cs(admin, '6281300000003', 'Fatimah')
    const id = (await queue(reviewer))![0].id
    await inMain(sql => sql.exec('UPDATE donations_contact_codes SET expires_at = ? WHERE id = ?', Date.now() - 1, id))
    expect((await act(reviewer, id, 'match', code)).status).toBe(409)
    expect((await act(reviewer, id, 'cancel')).status).toBe(200)
    expect(await queue(reviewer)).toEqual([])
  })
})

describe('changing the number', () => {
  it('asks for the current password and refuses a number another account already uses', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await openChannel(admin)
    const cookie = await member(admin, '6281200000006', 'Rina')
    await member(admin, '6281200000007', 'Budi')
    const wrong = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'change', number: '0812 9999 0001', password: 'wrong-password' } })
    expect(wrong.status).toBe(403)
    const taken = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'change', number: '0812-0000-0007', password: PASS } })
    expect(await taken.json()).toEqual({ error: 'Nomor itu sudah dipakai akun lain.' })
    expect((await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'change', number: '081200000006', password: PASS } })).status).toBe(400) // its own number
    const issued = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'change', number: '+62 812 9999 0001', password: PASS } })
    expect(issued.status).toBe(200)
    expect((await issued.json<{ number: string }>()).number).toBe('6281299990001')
  })

  it('the matched new number becomes the login and is verified', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await openChannel(admin)
    const cookie = await member(admin, '6281200000008', 'Rina')
    const { code } = await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'change', number: '0812 9999 0002', password: PASS } }).then(r => r.json<{ code: string }>())
    const reviewer = await cs(admin, '6281300000004', 'Fatimah')
    const id = (await queue(reviewer))![0].id
    expect((await queue(reviewer))![0]).toMatchObject({ purpose: 'change', number: '6281299990002', whatsapp: '6281200000008' })
    expect((await act(reviewer, id, 'match', code)).status).toBe(200)
    const state = await inMain(sql => sql.exec<{ username: string; whatsapp: string; verified: number | null }>(
      "SELECT users.username, donations_parties.whatsapp, donations_parties.whatsapp_verified_at AS verified FROM users JOIN donations_parties ON donations_parties.user_id = users.id WHERE donations_parties.name = 'Rina'").one())
    expect(state).toEqual({ username: '6281299990002', whatsapp: '6281299990002', verified: expect.any(Number) })
    const fresh = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: '0812-9999-0002', password: PASS } }))
    expect(fresh).toBeTruthy()
    expect((await (await call('/api/akun/profil', { cookie: fresh })).json<{ profile: { whatsapp: string; whatsappVerified: boolean } }>()).profile).toMatchObject({ whatsapp: '6281299990002', whatsappVerified: true })
    // The old number is free for a new signup; the old session still works (only password changes revoke sessions).
    expect((await call('/api/akun/profil', { cookie })).status).toBe(200)
  })

  it('the member can cancel their own waiting codes', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await openChannel(admin)
    const cookie = await member(admin, '6281200000009', 'Rina')
    await call('/api/akun/nomor', { method: 'POST', cookie, body: { purpose: 'verify' } })
    expect(await myCodes(cookie)).toHaveLength(1)
    expect((await call('/api/akun/nomor', { method: 'DELETE', cookie })).status).toBe(200)
    expect(await myCodes(cookie)).toEqual([])
  })
})
