import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { ResetRequest } from './contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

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

async function cs(admin: string, number: string, name: string) {
  const cookie = await member(admin, number, name)
  const id = await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', number).one().id)
  expect((await call(`/api/admin/anggota/${id}`, { method: 'PUT', cookie: admin, body: { cs: true } })).status).toBe(200)
  return cookie
}

const list = async (cookie: string) => (await (await call('/api/operasional/reset', { cookie })).json<{ resets: ResetRequest[] }>().catch(() => null))?.resets
const ask = (cookie: string, userId: number, note: string) => call('/api/operasional/reset', { method: 'POST', cookie, body: { userId, note } })
const complete = (cookie: string, id: number, password: string) => call(`/api/operasional/reset/${id}`, { method: 'POST', cookie, body: { password } })
const cancel = (cookie: string, id: number) => call(`/api/operasional/reset/${id}`, { method: 'DELETE', cookie })
const idOf = (number: string) => inMain(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', number).one().id)

describe('recording reset requests', () => {
  it('a member cannot ask, and CS must say how the identity was confirmed', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000010', 'Rina')
    expect((await ask(cookie, await idOf('6281200000010'), 'ditelepon')).status).toBe(403)
    expect((await list(cookie))).toBeUndefined()
    const reviewer = await cs(admin, '6281300000005', 'Fatimah')
    expect((await ask(reviewer, await idOf('6281200000010'), '')).status).toBe(400)
    expect((await ask(reviewer, await idOf('6281200000010'), 'Ditelepon di 0812-0000-0010 pukul 10.20; yang menjawab mengenali data dirinya.')).status).toBe(200)
    expect((await ask(reviewer, await idOf('6281200000010'), 'sekali lagi')).status).toBe(409) // one open request per member
  })

  it('only member accounts can be reset this way', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const reviewer = await cs(admin, '6281300000006', 'Fatimah')
    expect((await ask(reviewer, await idOf('6281100000001'), 'admin')).status).toBe(409)
    await call('/api/admin/users', { method: 'PUT', cookie: admin, body: { active: false } })
    const inactive = await member(admin, '6281200000011', 'Budi')
    await inMain(sql => sql.exec('UPDATE users SET active = 0 WHERE username = ?', '6281200000011'))
    expect((await ask(reviewer, await idOf('6281200000011'), 'nonaktif')).status).toBe(409)
    expect(inactive).toBeTruthy()
  })
})

describe('completing a reset', () => {
  it('the administrator sets the temporary password; sessions are revoked and a change is forced', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000012', 'Rina')
    const reviewer = await cs(admin, '6281300000007', 'Fatimah')
    await ask(reviewer, await idOf('6281200000012'), 'Ditelepon di nomor di berkas.')
    const open = (await list(admin))!
    expect(open).toHaveLength(1)
    expect(open[0]).toMatchObject({ name: 'Rina', whatsapp: '6281200000012', requestedBy: 'Fatimah' })
    expect((await complete(reviewer, open[0].id, 'Temporary-pass-123!')).status).toBe(403) // CS cannot complete
    expect((await complete(admin, open[0].id, 'short')).status).toBe(400)
    const done = await complete(admin, open[0].id, 'Temporary-pass-123!')
    expect(done.status).toBe(200)
    expect((await done.json<{ temporary: string }>()).temporary).toBe('Temporary-pass-123!')
    expect(await list(admin)).toEqual([])
    // The old session is gone (revoked), and the temporary password forces a change at next login.
    expect((await call('/api/akun/profil', { cookie })).status).toBe(401)
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: '6281200000012', password: 'Temporary-pass-123!' } }))
    expect((await call('/api/akun/profil', { cookie: first })).status).toBe(403)
    expect((await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Temporary-pass-123!', newPassword: 'Rina-new-pass-123!' } })).status).toBe(200)
    const again = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: '6281200000012', password: 'Rina-new-pass-123!' } }))
    expect((await call('/api/akun/profil', { cookie: again })).status).toBe(200)
    expect(await inMain(sql => sql.exec<{ status: string }>("SELECT status FROM donations_reset_requests WHERE user_id = (SELECT id FROM users WHERE username = '6281200000012')").one().status)).toBe('completed')
  })

  it('cancelling: the CS who asked, or an administrator; not another CS', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const reviewer = await cs(admin, '6281300000008', 'Fatimah')
    const other = await cs(admin, '6281300000009', 'Sari')
    await member(admin, '6281200000013', 'Rina')
    await ask(reviewer, await idOf('6281200000013'), 'Dihubungi di nomor di berkas.')
    const open = (await list(admin))![0]
    expect((await cancel(other, open.id)).status).toBe(403)
    expect((await cancel(reviewer, open.id)).status).toBe(200)
    expect(await list(admin)).toEqual([])
    expect(await inMain(sql => sql.exec<{ status: string }>('SELECT status FROM donations_reset_requests WHERE id = ?', open.id).one().status)).toBe('cancelled')
    expect((await complete(admin, open.id, 'Temporary-pass-123!')).status).toBe(404)
  })
})
