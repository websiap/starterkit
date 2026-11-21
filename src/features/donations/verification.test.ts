import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { MyVerification, VerificationDetail, VerificationRow } from './contract'
import { sniff } from './files'
import { isVerified } from './verification'
import { ORIGIN, PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const PASS = 'Permanent-member-123!'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(1)])
const PDF = new TextEncoder().encode('%PDF-1.7\n' + 'x'.repeat(200))
const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>')
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name } })
  return cookie
}

function upload(cookie: string, slot: string, bytes: Uint8Array, filename = 'foto.jpg') {
  const form = new FormData()
  form.set('slot', slot)
  form.set('file', new File([bytes as Uint8Array<ArrayBuffer>], filename, { type: 'image/jpeg' }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/akun/verifikasi/dokumen`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
const mine = async (cookie: string) => (await (await call('/api/akun/verifikasi', { cookie })).json<{ verification: MyVerification }>()).verification
const decide = (admin: string, id: number, action: string, reason = '') => call(`/api/admin/verifikasi/${id}`, { method: 'POST', cookie: admin, body: { action, reason } })
const queue = async (admin: string, query = '') => (await call(`/api/admin/verifikasi${query}`, { cookie: admin })).json<ListPage<VerificationRow>>()
const detail = async (admin: string, id: number) => (await (await call(`/api/admin/verifikasi/${id}`, { cookie: admin })).json<{ verification: VerificationDetail }>()).verification

/** A member with a complete personal verification sent for review; returns its id. */
async function submitted(admin: string, cookie: string) {
  await call('/api/akun/verifikasi', { method: 'PUT', cookie, body: { idName: 'RINA WULANDARI' } })
  expect((await upload(cookie, 'ktp', JPEG)).status).toBe(200)
  expect((await upload(cookie, 'selfie', PNG, 'selfie.png')).status).toBe(200)
  expect((await call('/api/akun/verifikasi/ajukan', { method: 'POST', cookie })).status).toBe(200)
  return (await queue(admin, '?status=review')).items[0]!.id
}

describe('file checks', () => {
  it('reads the type from the bytes', () => {
    expect([JPEG, PNG, PDF, HTML, SVG].map(sniff)).toEqual(['image/jpeg', 'image/png', 'application/pdf', null, null])
    expect(sniff(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
  })

  it('refuses HTML and SVG whatever their name, PDF (photos are asked) and oversized photos', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000001', 'Rina')
    expect((await upload(cookie, 'ktp', HTML, 'ktp.jpg')).status).toBe(415)
    expect((await upload(cookie, 'ktp', SVG, 'ktp.svg')).status).toBe(415)
    expect((await upload(cookie, 'ktp', PDF, 'ktp.pdf')).status).toBe(415)
    const big = new Uint8Array(5 * 1024 * 1024 + 1); big.set(JPEG)
    expect((await upload(cookie, 'ktp', big)).status).toBe(413)
    expect((await upload(cookie, 'paspor', JPEG)).status).toBe(400)
    expect(await inMain(sql => sql.exec('SELECT count(*) AS n FROM donations_assets').one().n)).toBe(0)
  })
})

describe('member side', () => {
  it('fills, uploads and submits; nothing is editable while under review', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000001', 'Rina')
    expect((await mine(cookie)).status).toBe('draft')
    const early = await call('/api/akun/verifikasi/ajukan', { method: 'POST', cookie })
    expect(await early.json()).toEqual({ error: 'Lengkapi Nama di KTP.' })
    await call('/api/akun/verifikasi', { method: 'PUT', cookie, body: { idName: 'RINA WULANDARI' } })
    await upload(cookie, 'ktp', JPEG)
    expect(await (await call('/api/akun/verifikasi/ajukan', { method: 'POST', cookie })).json()).toEqual({ error: 'Unggah Swafoto dengan KTP.' })
    await upload(cookie, 'selfie', PNG)
    // Replacing a document keeps the old one as a detached asset.
    await upload(cookie, 'ktp', JPEG)
    expect(await inMain(sql => sql.exec('SELECT state, count(*) AS n FROM donations_assets GROUP BY state ORDER BY state').toArray())).toEqual([{ state: 'attached', n: 2 }, { state: 'detached', n: 1 }])
    expect((await call('/api/akun/verifikasi/ajukan', { method: 'POST', cookie })).status).toBe(200)
    expect((await mine(cookie))).toMatchObject({ status: 'review', documents: expect.arrayContaining(['ktp', 'selfie']) })
    const locked = await upload(cookie, 'ktp', JPEG)
    expect(locked.status).toBe(409)
    expect(await inMain(sql => sql.exec('SELECT count(*) AS n FROM donations_assets').one().n)).toBe(3)
  })

  it('a member cannot open documents, theirs or anyone else’s', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000001', 'Rina')
    const id = await submitted(admin, cookie)
    expect((await call(`/api/admin/verifikasi/${id}/dokumen/ktp`, { cookie })).status).toBe(403)
    expect((await call(`/api/admin/verifikasi/${id}`, { cookie })).status).toBe(403)
    expect((await call('/api/admin/verifikasi', { cookie })).status).toBe(403)
  })
})

describe('administrator review', () => {
  it('opens documents inline as private files and logs every opening', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const id = await submitted(admin, await member(admin, '6281200000001', 'Rina'))
    const response = await call(`/api/admin/verifikasi/${id}/dokumen/ktp`, { cookie: admin })
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(JPEG)
    expect(Object.fromEntries(['content-type', 'cache-control', 'x-content-type-options', 'referrer-policy'].map(name => [name, response.headers.get(name)])))
      .toEqual({ 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
    expect((await call(`/api/admin/verifikasi/${id}/dokumen/akta`, { cookie: admin })).status).toBe(404)
    const view = await detail(admin, id)
    expect(view.log.map(entry => entry.action)).toEqual(['KTP dibuka', 'Diajukan', 'Swafoto dengan KTP diunggah', 'KTP diunggah'])
    expect(view.slots).toEqual([{ slot: 'ktp', label: 'KTP', required: true, present: true }, { slot: 'selfie', label: 'Swafoto dengan KTP', required: true, present: true }])
  })

  it('approves, rejects with a reason the member sees, and moves through ban, unban and revoke', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const cookie = await member(admin, '6281200000001', 'Rina')
    const id = await submitted(admin, cookie)
    expect(await (await decide(admin, id, 'reject')).json()).toEqual({ error: 'Isi alasannya. Alasan ditampilkan kepada member.' })
    expect((await decide(admin, id, 'reject', 'KTP tidak terbaca.')).status).toBe(200)
    expect((await mine(cookie))).toMatchObject({ status: 'rejected', reason: 'KTP tidak terbaca.' })
    // A rejected verification can be fixed and sent again.
    await upload(cookie, 'ktp', JPEG)
    expect((await call('/api/akun/verifikasi/ajukan', { method: 'POST', cookie })).status).toBe(200)
    expect((await mine(cookie))).toMatchObject({ status: 'review', reason: '' })
    const verified = () => inMain(sql => isVerified(sql, sql.exec<{ id: number }>("SELECT id FROM donations_parties WHERE name = 'Rina'").one().id))
    expect(await verified()).toBe(false)
    expect((await decide(admin, id, 'approve')).status).toBe(200)
    expect(await verified()).toBe(true) // the payout condition (phase 6)
    expect((await decide(admin, id, 'approve')).status).toBe(409)
    expect((await decide(admin, id, 'revoke', 'Rekening atas nama orang lain.')).status).toBe(200)
    expect((await decide(admin, id, 'ban', 'Dokumen milik orang lain.')).status).toBe(200)
    expect((await upload(cookie, 'ktp', JPEG)).status).toBe(409)
    expect((await decide(admin, id, 'unban', 'Sudah diklarifikasi.')).status).toBe(200)
    expect((await mine(cookie)).status).toBe('draft')
    expect((await detail(admin, id)).log.map(entry => entry.action).slice(0, 5)).toEqual(['Blokir dibuka', 'Diblokir', 'Verifikasi dicabut', 'Disetujui', 'Diajukan'])
    expect((await queue(admin, '?status=draft')).items.map(row => row.name)).toEqual(['Rina'])
  })

  it('an administrator does not review their own verification', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await call('/api/akun/profil', { method: 'PUT', cookie: admin, body: { name: 'Admin' } })
    const id = await submitted(admin, admin)
    expect((await decide(admin, id, 'approve')).status).toBe(403)
  })
})
