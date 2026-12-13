import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { Customer, ResellerGroup } from './customer'
import { readyStore } from './order.sample'
import type { Application, SignupForm } from './reseller-signup'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const FORM = '/api/admin/shopkit/reseller-form'
const APPS = '/api/admin/shopkit/reseller-applications'
const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))
const outbox = () => inMain((sql) => sql.exec<{ to_address: string; ref: string; text_body: string }>('SELECT to_address, ref, text_body FROM mail_outbox ORDER BY id').toArray())
const mailOn = () => inMain((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
  sql.exec("UPDATE users SET profile_email = 'owner@toko.id'")
})
const cookieOf = (response: Response) => (response.headers.get('Set-Cookie') ?? '').split(';')[0]!
const signup = async (email = 'rina@example.com', ip = '203.0.113.30') => cookieOf(await call('/api/shopkit/account/signup', { method: 'POST', ip,
  body: { name: 'Rina Wati', email, password: 'Rahasia-Rina-2026', newsletter: false } }))
const apply = (cookie: string, body: Record<string, unknown>) => call('/api/shopkit/reseller-application', { method: 'POST', cookie, body })
const page = async (cookie = '') => (await call('/daftar-reseller', { cookie })).text()
const form = (patch: Partial<SignupForm> = {}) => call(FORM, { method: 'PUT', cookie: admin, body: { ...DEFAULTS, ...patch } })
const DEFAULTS: SignupForm = {
  enabled: true, title: 'Gabung Reseller', intro: 'Harga khusus untuk dijual kembali.', defaultGroupId: null,
  questions: [
    { id: 'usaha', label: 'Nama toko', kind: 'text', options: [], required: false },
    { id: '', label: 'Jualan di mana?', kind: 'select', options: ['Online', 'Toko fisik'], required: true },
  ],
}

describe('reseller signup', () => {
  it('is off until staff open it; staff edit its questions', async () => {
    expect((await call('/daftar-reseller')).status).toBe(404)
    expect(await (await call(FORM, { cookie: admin })).json()).toMatchObject({ enabled: false, questions: [{ id: 'usaha' }, { id: 'rencana' }] })
    expect((await form({ title: '' })).status).toBe(422)
    expect((await form({ questions: [{ id: 'x', label: 'Pilih', kind: 'select', options: ['Satu'], required: true }] })).status).toBe(422)
    expect((await form({ defaultGroupId: 999 })).status).toBe(422)
    const saved = await (await form()).json<SignupForm>()
    expect(saved.questions.map((q) => q.id)).toEqual(['usaha', 'q2'])
    expect((await call(FORM, { method: 'PUT', body: DEFAULTS })).status).toBe(401)
    // Visitors who are not signed in are asked to.
    expect(await page()).toContain('/akun/masuk?next=%2Fdaftar-reseller')
  })

  it('a signed-in customer applies once; staff approve into a group and the buyer gets reseller prices', async () => {
    await readyStore(admin)
    await mailOn()
    const agen = await (await call('/api/admin/shopkit/resellers', { method: 'POST', cookie: admin, body: { name: 'Agen', notes: '' } })).json<ResellerGroup>()
    await form({ defaultGroupId: agen.id })
    const rina = await signup()
    expect((await apply('', { phone: '0812 3333 4444', district: '35.78.01', answers: { q2: 'Online' } })).status).toBe(401)
    expect(await (await apply(rina, { phone: '12', district: 'x', answers: { q2: 'Pasar' } })).json()).toEqual({ errors: {
      phone: expect.any(String), district: expect.any(String), 'q:q2': 'Pilih dari daftar.' } })
    expect((await apply(rina, { phone: '0812 3333 4444', district: '35.78.01', answers: { usaha: 'Toko Rina', q2: 'Online' } })).status).toBe(201)
    expect((await apply(rina, { phone: '0812 3333 4444', district: '35.78.01', answers: { q2: 'Online' } })).status).toBe(409)
    expect(await page(rina)).toContain('sedang diperiksa')
    expect((await outbox()).map((m) => [m.to_address, m.ref.replace(/:\d+$/, '')])).toContainEqual(['owner@toko.id', 'shopkit:customer:staff_reseller_application'])

    const waiting = await (await call(APPS, { cookie: admin })).json<{ items: Application[]; counts: Record<string, number> }>()
    expect(waiting.counts).toEqual({ pending: 1, approved: 0, rejected: 0 })
    const app = waiting.items[0]!
    expect(app).toMatchObject({ status: 'pending', phone: '0812 3333 4444', customer: { name: 'Rina Wati', email: 'rina@example.com' },
      answers: [{ label: 'Nama toko', value: 'Toko Rina' }, { label: 'Jualan di mana?', value: 'Online' }] })
    expect(app.regionLabel).not.toBe('')

    expect((await call(`${APPS}/${app.id}`, { method: 'POST', cookie: admin, body: { action: 'approve', groupId: 999 } })).status).toBe(422)
    const approved = await (await call(`${APPS}/${app.id}`, { method: 'POST', cookie: admin, body: { action: 'approve', groupId: agen.id } })).json<Application>()
    expect(approved).toMatchObject({ status: 'approved', groupName: 'Agen', decidedBy: 'owner' })
    expect((await call(`${APPS}/${app.id}`, { method: 'POST', cookie: admin, body: { action: 'reject', reason: '' } })).status).toBe(409)
    const customer = await (await call(`/api/admin/shopkit/customers/${approved.customer!.code}`, { cookie: admin })).json<Customer>()
    expect(customer).toMatchObject({ resellerGroup: { id: agen.id, name: 'Agen' }, phone: '0812 3333 4444' })
    expect((await outbox()).find((m) => m.ref.includes('customer_reseller_approved'))!.text_body).toContain('grup Agen')
    expect(await page(rina)).toContain('sudah terdaftar sebagai reseller')
    expect((await apply(rina, { phone: '0812 3333 4444', district: '35.78.01', answers: { q2: 'Online' } })).status).toBe(409)
  })

  it('a rejected buyer is told why and may apply again', async () => {
    await readyStore(admin)
    await mailOn()
    await form()
    const rina = await signup()
    const body = { phone: '0812 3333 4444', district: '35.78.01', answers: { q2: 'Toko fisik' } }
    await apply(rina, body)
    const [app] = (await (await call(APPS, { cookie: admin })).json<{ items: Application[] }>()).items
    expect(await (await call(`${APPS}/${app!.id}`, { method: 'POST', cookie: admin, body: { action: 'reject', reason: 'Belum ada toko.' } })).json()).toMatchObject({ status: 'rejected', reason: 'Belum ada toko.' })
    expect((await outbox()).find((m) => m.ref.includes('customer_reseller_rejected'))!.text_body).toContain('Alasan: Belum ada toko.')
    const shown = await page(rina)
    expect(shown).toContain('Belum ada toko.')
    expect((await apply(rina, body)).status).toBe(201)
    expect((await (await call(`${APPS}?status=rejected`, { cookie: admin })).json<{ counts: Record<string, number> }>()).counts).toEqual({ pending: 1, approved: 0, rejected: 1 })
    expect(await (await call('/api/shopkit/reseller-application', { method: 'POST', cookie: rina, body })).json()).toEqual({ error: 'Pendaftaranmu sedang diperiksa.' })
  })
})
