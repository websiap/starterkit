import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Member } from './contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const PASS = 'Permanent-member-123!'
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

/** An account made by the administrator, its temporary password already replaced: its id and a session. */
async function member(admin: string, number: string) {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASSWORD, role: 'member' } })
  const { user } = await created.json<{ user: { id: number } }>()
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: PASS } })
  return { id: user.id, cookie: cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } })) }
}
const setStaff = (admin: string, id: number, body: unknown) => call(`/api/admin/anggota/${id}`, { method: 'PUT', cookie: admin, body })
const members = async (admin: string, query = '') => (await call(`/api/admin/anggota${query}`, { cookie: admin })).json<ListPage<Member>>()

describe('CS capability', () => {
  it('an administrator gives and takes it, with or without marking donations paid', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const rina = await member(admin, '6281200000001')
    expect(await (await call('/api/akun/peran', { cookie: rina.cookie })).json()).toEqual({ admin: false, cs: null })
    expect((await setStaff(admin, rina.id, { cs: true, canMarkPaid: true })).status).toBe(200)
    expect(await (await call('/api/akun/peran', { cookie: rina.cookie })).json()).toEqual({ admin: false, cs: { canMarkPaid: true } })
    expect((await members(admin, '?kind=cs')).items.map(m => [m.name, m.canMarkPaid])).toEqual([['6281200000001', true]])
    expect((await setStaff(admin, rina.id, { cs: false })).status).toBe(200)
    expect(await (await call('/api/akun/peran', { cookie: rina.cookie })).json()).toEqual({ admin: false, cs: null })
  })

  it('is never given to an administrator or an inactive account', async () => {
    const { cookie: admin, user } = await bootstrapAdmin('6281100000001')
    expect(await (await setStaff(admin, user.id, { cs: true })).json()).toEqual({ error: 'Admin sudah punya semua akses CS.' })
    const budi = await member(admin, '6281200000002')
    await call(`/api/admin/users/${budi.id}`, { method: 'PUT', cookie: admin, body: { active: false } })
    expect((await setStaff(admin, budi.id, { cs: true })).status).toBe(409)
    expect((await setStaff(admin, 999, { cs: true })).status).toBe(404)
    expect((await setStaff(admin, budi.id, { cs: 'ya' })).status).toBe(400)
  })

  it('goes with the login: deleting the account removes it, the party stays', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const rina = await member(admin, '6281200000001')
    await call('/api/akun/profil', { method: 'PUT', cookie: rina.cookie, body: { name: 'Rina' } })
    await setStaff(admin, rina.id, { cs: true })
    expect((await call(`/api/admin/users/${rina.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await inMain(sql => sql.exec('SELECT count(*) AS n FROM donations_staff').one().n)).toBe(0)
    expect((await members(admin, '?kind=none')).items.map(m => [m.name, m.kind, m.userId])).toEqual([['Rina', 'none', null]])
  })
})

describe('who may call what', () => {
  it('guest, member, CS and administrator each get only their own', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const donor = await member(admin, '6281200000001')
    const cs = await member(admin, '6281200000002')
    await setStaff(admin, cs.id, { cs: true })
    const callers = { guest: '', donor: donor.cookie, cs: cs.cookie, admin }
    const statuses = async (path: string, init: { method?: string; body?: unknown } = {}) =>
      Object.fromEntries(await Promise.all(Object.entries(callers).map(async ([who, cookie]) => [who, (await call(path, { ...init, cookie })).status])))
    expect(await statuses('/api/akun/peran')).toEqual({ guest: 401, donor: 200, cs: 200, admin: 200 })
    expect(await statuses('/api/akun/profil')).toEqual({ guest: 401, donor: 200, cs: 200, admin: 200 })
    expect(await statuses('/api/admin/anggota')).toEqual({ guest: 401, donor: 403, cs: 403, admin: 200 })
    expect(await statuses(`/api/admin/anggota/${donor.id}`, { method: 'PUT', body: { cs: false } })).toEqual({ guest: 401, donor: 403, cs: 403, admin: 200 })
    // A CS member is still a member to the starter: no admin pages.
    expect((await call('/api/admin/users', { cookie: cs.cookie })).status).toBe(403)
  })

  it('an account deactivated after signing in loses domain access at once', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cs = await member(admin, '6281200000002')
    await setStaff(admin, cs.id, { cs: true })
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => { state.storage.sql.exec('UPDATE users SET active = 0 WHERE id = ?', cs.id) })
    expect(await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (instance) => (instance as unknown as { donationsMyRoles(id: number): unknown }).donationsMyRoles(cs.id)))
      .toEqual({ error: 'Silakan login.', status: 403 })
  })
})
