import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Category, CheckoutResult, InvoiceView, StaffDonation, StaffDonationDetail } from './contract'
import { UNIQUE_ALLOCATION_RELEASE } from './payments'
import { ORIGIN, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// The settlement (DESIGN §4.5, §7): the one audited path a donation takes to "paid" — and back to "reversed".
// The queue scopes by role; the money events carry the actor, the reference and the reversal's reason; donor
// evidence never settles anything; a duplicate confirmation is a kept no-op; a reversal frees the allocation.

const donor = { salutation: 'Bapak', name: 'Hadi', whatsapp: '0812-3456-7890', email: '', anonim: false, prayer: '', answers: {} }
const preset = (n: number) => ({ t: 'preset', preset: n, custom: '' })
const PASS = 'Permanent-member-123!'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)])

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: 'Initial-password-123!' } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Initial-password-123!', newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name, salutation: '', email: '', bio: '', address: '' } })
  return cookie
}

/** A published campaign with one active bank account; `cs` puts one member on its weighted CS team. */
async function setup() {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const { categories } = await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: Category[] }>()
  const made = await call('/api/admin/kampanye', {
    method: 'POST', cookie: admin, body: { title: 'Santunan Yatim Ramadhan', categoryId: categories[0]!.id, currency: 'IDR' },
  }).then(async response => (await response.json<{ campaign: { id: number } }>()))
  expect((await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })).status).toBe(200)
  await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' } })
  // The staff: one CS who may settle, one CS who may not, one plain member as the donor.
  const helper = await member(admin, '081100000002', 'Siti Pembantu')
  const idle = await member(admin, '081100000003', 'Dewi Cadangan')
  const donorCookie = await member(admin, '081100000004', 'Hadi Santoso')
  const staff = await (await call('/api/admin/anggota', { cookie: admin })).json<{ items: { userId: number; name: string }[] }>()
  const helperId = staff.items.find(entry => entry.name === 'Siti Pembantu')!.userId
  const idleId = staff.items.find(entry => entry.name === 'Dewi Cadangan')!.userId
  await call(`/api/admin/anggota/${helperId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: true } })
  await call(`/api/admin/anggota/${idleId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
  expect((await call(`/api/admin/kampanye/${made.campaign.id}/cs`, { method: 'PUT', cookie: admin, body: { userId: helperId, weight: 3 } })).status).toBe(200)
  return { admin, campaignId: made.campaign.id, helper, idle, donorCookie, helperId, idleId }
}

const checkout = async (campaignId: number, cookie = '') => {
  const response = await call('/api/donasi/checkout', {
    method: 'POST', cookie, body: { key: `key-${crypto.randomUUID()}-${crypto.randomUUID().slice(0, 8)}`, campaignId, answer: preset(50000), donor, bankAccountId: null, referralCode: '' },
  })
  expect(response.status).toBe(200)
  return response.json<CheckoutResult>()
}

const queue = (cookie: string, status = 'open') =>
  call(`/api/operasional/donasi?status=${status}`, { cookie }).then(async r => ({ status: r.status, body: await r.json<{ donations?: StaffDonation[]; error?: string }>() }))

const settle = (id: number, cookie: string, body: Record<string, unknown>) =>
  call(`/api/operasional/donasi/${id}`, { method: 'POST', cookie, body }).then(async r => ({ status: r.status, body: await r.json<{ donation?: StaffDonationDetail; error?: string }>() }))

const uploadProof = (invoice: string, cookie: string, note = '') => {
  const form = new FormData()
  form.set('file', new File([JPEG as Uint8Array<ArrayBuffer>], 'bukti.jpg', { type: 'image/jpeg' }))
  if (note) form.set('note', note)
  return exports.default.fetch(new Request(`${ORIGIN}/api/donasi/invoice/${invoice}/bukti`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}

/** The checkout's view has no database id; the queue and the settlement work with ids. */
const donationId = (invoice: string) => inMain(sql => sql.exec<{ id: number }>('SELECT id FROM donations_donations WHERE invoice = ?', invoice).one().id)

describe('the staff queue', () => {
  it('scopes by role: an admin sees everything, an assigned CS theirs, anyone else nothing', async () => {
    const { admin, campaignId, helper, idle, donorCookie } = await setup()
    const { donation } = await checkout(campaignId, donorCookie)
    expect((await queue(donorCookie)).status).toBe(403)
    expect((await queue(idle)).status).toBe(403)
    const seen = await queue(helper)
    expect(seen.status).toBe(200)
    expect(seen.body.donations!.map(row => row.invoice)).toEqual([donation.invoice])
    expect(seen.body.donations![0]).toMatchObject({ status: 'pending', payable: '50000', proofs: 0, assignedCsName: expect.any(String) })
    const all = await queue(admin)
    expect(all.body.donations!.map(row => row.invoice)).toContain(donation.invoice)
  })

  it('shows one donation with its items, proofs and events, and refuses strangers with a 404', async () => {
    const { admin, campaignId, donorCookie, idle } = await setup()
    const { donation } = await checkout(campaignId, donorCookie)
    expect((await call(`/api/operasional/donasi/${await donationId(donation.invoice)}`, { cookie: idle })).status).toBe(404)
    const detail = await call(`/api/operasional/donasi/${await donationId(donation.invoice)}`, { cookie: admin })
    expect(detail.status).toBe(200)
    const body = await detail.json<{ donation: StaffDonationDetail }>()
    expect(body.donation.items).toEqual([{ label: expect.any(String), qty: 1, unit: '50000', total: '50000' }])
    expect(body.donation.events).toEqual([])
  })
})

describe('the settlement', () => {
  it('marks paid with one receipt event; a duplicate confirmation changes nothing but is kept in the audit', async () => {
    const { admin, campaignId, donorCookie } = await setup()
    const { donation } = await checkout(campaignId, donorCookie)
    const first = await settle(await donationId(donation.invoice), admin, { action: 'confirm', reference: 'BCA 12/03 mutasi 50.000' })
    expect(first.status).toBe(200)
    expect(first.body.donation).toMatchObject({ status: 'paid', paidAt: expect.any(Number) })
    expect(first.body.donation!.events).toEqual([
      { id: expect.any(Number), kind: 'receipt', amount: '50000', reference: 'BCA 12/03 mutasi 50.000', reason: '', source: 'manual', actorName: expect.any(String), createdAt: expect.any(Number) },
    ])
    // The invoice page now shows the paid state, and the receipt assertion the paid date.
    const view = await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: donorCookie })
    expect(((await view.json<{ view: InvoiceView }>())).view.status).toBe('paid')
    // The duplicate: no second event, an audit row instead.
    const again = await settle(await donationId(donation.invoice), admin, { action: 'confirm' })
    expect(again.status).toBe(200)
    expect(again.body.donation!.events).toHaveLength(1)
    const audit = await inMain(sql => sql.exec<{ action: string }>("SELECT action FROM donations_audit WHERE subject = ?", `donation:${donation.invoice}`).toArray().map(row => row.action))
    expect(audit).toContain('donation.settle-duplicate')
  })

  it('lets an assigned CS with canMarkPaid settle, and answers everyone else with a 404', async () => {
    const { admin, campaignId, helper, idle, donorCookie } = await setup()
    const first = await checkout(campaignId, donorCookie)
    const second = await checkout(campaignId, donorCookie)
    expect((await settle(await donationId(first.donation.invoice), idle, { action: 'confirm' })).status).toBe(404)
    expect((await settle(await donationId(first.donation.invoice), donorCookie, { action: 'confirm' })).status).toBe(404)
    const byCs = await settle(await donationId(second.donation.invoice), helper, { action: 'confirm', reference: 'OK' })
    expect(byCs.status).toBe(200)
    expect(byCs.body.donation!.status).toBe('paid')
    // The admin confirms the first one: two donations, two receipt events, no cross-talk.
    expect((await settle(await donationId(first.donation.invoice), admin, { action: 'confirm' })).body.donation!.status).toBe('paid')
    expect((await call(`/api/operasional/donasi/${await donationId(first.donation.invoice)}`, { cookie: helper })).status).toBe(200)
    expect(await inMain(sql => sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM donations_money_events').one().n)).toBe(2)
  })

  it('never lets donor evidence settle, and refuses to confirm a reversed donation', async () => {
    const { admin, campaignId, donorCookie } = await setup()
    const { donation, token } = await checkout(campaignId, donorCookie)
    const exchange = await call('/api/donasi/invoice/tukar', { method: 'POST', body: { token } })
    const cookie = exchange.headers.get('set-cookie')!.split(';')[0]!
    expect((await uploadProof(donation.invoice, cookie, 'Sudah transfer tadi pagi')).status).toBe(200)
    expect((await settle(await donationId(donation.invoice), admin, { action: 'confirm' })).body.donation!.status).toBe('paid')
    expect((await settle(await donationId(donation.invoice), admin, { action: 'reverse' })).status).toBe(400)
    const reversed = await settle(await donationId(donation.invoice), admin, { action: 'reverse', reason: 'Donatur minta dana kembali' })
    expect(reversed.status).toBe(200)
    expect(reversed.body.donation!.status).toBe('reversed')
    expect((await settle(await donationId(donation.invoice), admin, { action: 'confirm' })).status).toBe(409)
    expect((await settle(await donationId(donation.invoice), admin, { action: 'reverse', reason: 'lagi' })).status).toBe(409)
    void token
  })

  it('reverses with a reason: the negative event, the freed allocation and the invoice in reversed state', async () => {
    const { admin, campaignId, donorCookie } = await setup()
    await call(`/api/admin/kampanye/${campaignId}`, { method: 'PUT', cookie: admin, body: {
      slug: 'santunan-yatim-ramadhan', title: 'Santunan Yatim Ramadhan', categoryId: 1, currency: 'IDR',
      target: null, deadline: null, location: '', locationUrl: '', listed: true,
      uniqueCode: { mode: 'random', fixed: null, min: 1, max: 9 },
    } })
    const { donation } = await checkout(campaignId, donorCookie)
    expect(donation.uniqueCode).not.toBeNull()
    expect((await settle(await donationId(donation.invoice), admin, { action: 'confirm', reference: 'mutasi cocok' })).status).toBe(200)
    const reversed = await settle(await donationId(donation.invoice), admin, { action: 'reverse', reason: 'Transfer ganda, dikembalikan ke donatur' })
    expect(reversed.status).toBe(200)
    expect(reversed.body.donation!.events).toHaveLength(2)
    expect(reversed.body.donation!.events![1]).toEqual({
      id: expect.any(Number), kind: 'reversal', amount: `-${donation.payable}`, reference: '', reason: 'Transfer ganda, dikembalikan ke donatur', source: 'manual', actorName: expect.any(String), createdAt: expect.any(Number),
    })
    expect(reversed.body.donation!.events![0]).toMatchObject({ kind: 'receipt', amount: donation.payable })
    expect(reversed.body.donation!.paidAt).toBeNull()
    const view = await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: donorCookie })
    expect(((await view.json<{ view: InvoiceView }>())).view.status).toBe('reversed')
    const id = await donationId(donation.invoice)
    // The release travels as a job; run it the way the alarm would (the job row proves the enqueue).
    const job = await inMain(sql => sql.exec<{ entity: string }>("SELECT entity FROM donations_jobs WHERE kind = 'unique-allocation.release' ORDER BY id DESC").toArray()[0])
    expect(job!.entity).toBeTruthy()
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) => {
      await UNIQUE_ALLOCATION_RELEASE.run(
        { id: 0, kind: 'unique-allocation.release', entity: job!.entity, entityVersion: null, payload: {}, attempts: 0 },
        { env, sql: state.storage.sql, write: async (fn) => fn(), storage: state.storage, signal: new AbortController().signal })
    })
    expect(await inMain(sql => sql.exec<{ released: number | null }>(
      'SELECT released_at AS released FROM donations_unique_allocations WHERE donation_id = ?', id).toArray()[0]))
      .toMatchObject({ released: expect.any(Number) })
  })

  it('still confirms an expired donation, and flags it in the audit', async () => {
    const { admin, campaignId, donorCookie } = await setup()
    const { donation } = await checkout(campaignId, donorCookie)
    const expiring = await donationId(donation.invoice)
    await inMain(sql => sql.exec("UPDATE donations_donations SET status = 'expired' WHERE id = ?", expiring))
    const late = await settle(await donationId(donation.invoice), admin, { action: 'confirm', reference: 'transfer terlambat' })
    expect(late.status).toBe(200)
    expect(late.body.donation!.status).toBe('paid')
    const notes = await inMain(sql => sql.exec<{ note: string }>("SELECT note FROM donations_audit WHERE action = 'donation.settled'").toArray())
    expect(notes[0]!.note).toContain('kedaluwarsa')
  })

  it('logs every opening of a donor proof', async () => {
    const { admin, campaignId, donorCookie } = await setup()
    const { donation, token } = await checkout(campaignId, donorCookie)
    const cookie = (await call('/api/donasi/invoice/tukar', { method: 'POST', body: { token } })).headers.get('set-cookie')!.split(';')[0]!
    expect((await uploadProof(donation.invoice, cookie)).status).toBe(200)
    const detail = await (await call(`/api/operasional/donasi/${await donationId(donation.invoice)}`, { cookie: admin })).json<{ donation: StaffDonationDetail }>()
    const proof = detail.donation.proofs[0]!
    expect(proof.path).toBe(`/api/operasional/donasi/${await donationId(donation.invoice)}/bukti/${proof.id}`)
    const bytes = await call(proof.path!, { cookie: admin })
    expect(bytes.status).toBe(200)
    expect(new Uint8Array(await bytes.arrayBuffer())[0]).toBe(0xff)
    const opened = await inMain(sql => sql.exec<{ action: string; note: string }>("SELECT action, note FROM donations_audit WHERE action = 'donation.proof-opened'").toArray())
    expect(opened[0]).toMatchObject({ action: 'donation.proof-opened', note: expect.stringContaining(`#${proof.id}`) })
  })

  it('narrows the queue by campaign and search inside the caller\'s scope, and offers the scoped campaigns', async () => {
    const { admin, campaignId, idle } = await setup()
    const first = await checkout(campaignId)
    await checkout(campaignId)
    const list = (cookie: string, query: string) => call(`/api/operasional/donasi?status=open&${query}`, { cookie })
      .then(async r => ({ status: r.status, body: await r.json<{ donations?: StaffDonation[]; campaigns?: { id: number; title: string }[] }>() }))
    expect((await list(admin, `kampanye=${campaignId}`)).body.donations).toHaveLength(2)
    expect((await list(admin, `kampanye=${campaignId + 999}`)).body.donations).toHaveLength(0)
    expect((await list(admin, `q=${first.donation.invoice.toLowerCase()}`)).body.donations!.map(d => d.invoice)).toEqual([first.donation.invoice])
    expect((await list(admin, 'q=Hadi')).body.donations).toHaveLength(2)
    expect((await list(admin, 'q=0812-3456')).body.donations).toHaveLength(2)
    expect((await list(admin, 'q=%25')).body.donations).toHaveLength(0)
    expect((await list(admin, 'opsi=1')).body.campaigns).toEqual([{ id: campaignId, title: 'Santunan Yatim Ramadhan' }])
    // A CS who may not settle still gets 403, filter or not.
    expect((await list(idle, `kampanye=${campaignId}`)).status).toBe(403)
  })
})
