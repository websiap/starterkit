import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { CheckoutResult, InvoiceView } from './contract'
import { ORIGIN, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// The private invoice (DESIGN §4.6, §6): the capability exchange and its cookie, expiry and revocation, the
// owner/CS access beside the link, the donor's transfer evidence — which never settles anything — and the public
// receipt assertion the printable receipt's QR points at.

const donor = { salutation: 'Bapak', name: 'Hadi', whatsapp: '0812-3456-7890', email: '', anonim: false, prayer: '', answers: {} }
const preset = (n: number) => ({ t: 'preset', preset: n, custom: '' })
const PASS = 'Permanent-member-123!'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)])
const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>')

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: 'Initial-password-123!' } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Initial-password-123!', newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name, salutation: '', email: '', bio: '', address: '' } })
  return cookie
}

/** A published campaign with the default preset-card form and one active bank account. */
async function setup() {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const made = await call('/api/admin/kampanye', {
    method: 'POST', cookie: admin, body: { title: 'Santunan Yatim Ramadhan', categoryId: 1, currency: 'IDR' },
  }).then(async response => response.json<{ campaign: { id: number } }>())
  expect((await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })).status).toBe(200)
  await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' } })
  return { admin, campaignId: made.campaign.id }
}

const checkout = async (campaignId: number, cookie = '') => {
  const response = await call('/api/donasi/checkout', {
    method: 'POST', cookie, body: { key: `key-${crypto.randomUUID()}-${crypto.randomUUID().slice(0, 8)}`, campaignId, answer: preset(50000), donor, bankAccountId: null, referralCode: '' },
  })
  expect(response.status).toBe(200)
  return response.json<CheckoutResult>()
}

const exchange = (token: string, ip = '10.0.0.1') =>
  call('/api/donasi/invoice/tukar', { method: 'POST', body: { token }, ip })

const uploadProof = (invoice: string, cookie: string, bytes: Uint8Array = JPEG, filename = 'bukti.jpg', note = '') => {
  const form = new FormData()
  form.set('file', new File([bytes as Uint8Array<ArrayBuffer>], filename, { type: 'image/jpeg' }))
  if (note) form.set('note', note)
  return exports.default.fetch(new Request(`${ORIGIN}/api/donasi/invoice/${invoice}/bukti`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}

describe('the capability exchange', () => {
  it('exchanges the token for a cookie that opens exactly this invoice, and refuses everyone else', async () => {
    const { campaignId } = await setup()
    const { donation, token } = await checkout(campaignId)
    const exchanged = await exchange(token)
    expect(exchanged.status).toBe(200)
    expect(await exchanged.json<{ invoice: string }>()).toMatchObject({ invoice: donation.invoice })
    const cookie = cookieOf(exchanged)
    expect(cookie).toContain('donasi_invoice=')
    expect(exchanged.headers.get('set-cookie')).toContain('HttpOnly')
    expect(exchanged.headers.get('set-cookie')).toContain('SameSite=Lax')

    const view = await call(`/api/donasi/invoice/${donation.invoice}`, { cookie })
    expect(view.status).toBe(200)
    const body = await view.json<{ view: InvoiceView }>()
    expect(body.view).toMatchObject({
      invoice: donation.invoice, status: 'pending', currency: 'IDR', principal: '50000', payable: '50000',
      view: 'capability', bank: { label: 'BCA' }, campaign: { title: 'Santunan Yatim Ramadhan' },
    })
    expect(body.view.support).toBeNull()
    // The same cookie opens nothing else: no cookie, another invoice, or a forged value all find nothing.
    expect((await call(`/api/donasi/invoice/${donation.invoice}`)).status).toBe(404)
    const other = await checkout(campaignId)
    expect((await call(`/api/donasi/invoice/${other.donation.invoice}`, { cookie })).status).toBe(404)
    expect((await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: 'donasi_invoice=' + '0'.repeat(64) })).status).toBe(404)
    // The predictable invoice id alone never opens anything, on the page either.
    expect((await call(`/invoice/${donation.invoice}`)).status).toBe(200) // the shell renders; the data API refuses
    expect((await call('/invoice/DJ-XXXXXXXXXXXX')).status).toBe(404)
  })

  it('serves the invoice page and its API with private headers', async () => {
    const { campaignId } = await setup()
    const { donation, token } = await checkout(campaignId)
    const cookie = cookieOf(await exchange(token))
    for (const response of [await call(`/invoice/${donation.invoice}`, { cookie }), await call(`/api/donasi/invoice/${donation.invoice}`, { cookie })]) {
      expect(response.headers.get('Cache-Control')).toContain('no-store')
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
      expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
    }
  })

  it('refuses a wrong, expired or revoked token, and throttles probing', async () => {
    const { campaignId } = await setup()
    const { donation, token } = await checkout(campaignId)
    expect((await exchange('z'.repeat(64))).status).toBe(403)
    expect((await exchange('a'.repeat(64))).status).toBe(403)
    // Five bad-shaped-but-plausible attempts in the window close the endpoint for this client.
    for (let attempt = 0; attempt < 5; attempt++) expect((await exchange('b'.repeat(64), '10.9.9.9')).status).toBe(403)
    expect((await exchange('c'.repeat(64), '10.9.9.9')).status).toBe(429)
    // Expiry: the capability stops working without touching the donation.
    await inMain(sql => sql.exec('UPDATE donations_invoice_capabilities SET expires_at = ? WHERE donation_id = (SELECT id FROM donations_donations WHERE invoice = ?)', Date.now() - 1000, donation.invoice))
    expect((await exchange(token)).status).toBe(403)
    const cookie = cookieOf(await call('/api/donasi/invoice/tukar', { method: 'POST', body: { token }, ip: '10.0.0.2' }).then(r => { expect(r.status).toBe(403); return r }))
    expect(cookie).toBe('')
    expect((await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: 'donasi_invoice=' + token })).status).toBe(404)
  })

  it('lets the owner or an assigned CS open the invoice without the link, and the owner revokes it', async () => {
    const { admin, campaignId } = await setup()
    const owner = await member(admin, '6281200000011', 'Hadi Santoso')
    const cs = await member(admin, '6281200000012', 'Rina CS')
    await call(`/api/admin/anggota/${await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', '6281200000012').one().id)}`, { method: 'PUT', cookie: admin, body: { cs: true } })
    const { donation, token } = await checkout(campaignId, owner)
    // The owner's session opens it without any cookie; a stranger finds nothing.
    const own = await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: owner })
    expect(await own.json<{ view: InvoiceView }>()).toMatchObject({ view: { view: 'owner' } })
    expect((await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: await member(admin, '6281200000013', 'Stranger') })).status).toBe(404)
    // The CS assigned to the donation sees it as staff; before the assignment they find nothing of it.
    expect((await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: cs })).status).toBe(404)
    await inMain(sql => sql.exec('UPDATE donations_donations SET assigned_cs = (SELECT id FROM users WHERE username = ?) WHERE invoice = ?', '6281200000012', donation.invoice))
    const staffView = await (await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: cs })).json<{ view: InvoiceView }>()
    expect(staffView.view.view).toBe('staff')
    // A member cannot revoke; the owner can, and the link dies while the owner's own access survives.
    expect((await call(`/api/donasi/invoice/${donation.invoice}/cabut`, { method: 'POST', cookie: await member(admin, '6281200000014', 'Other') })).status).toBe(404)
    expect((await call(`/api/donasi/invoice/${donation.invoice}/cabut`, { method: 'POST', cookie: owner })).status).toBe(200)
    expect((await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: 'donasi_invoice=' + token })).status).toBe(404)
    expect((await call(`/api/donasi/invoice/${donation.invoice}`, { cookie: owner })).status).toBe(200)
    // Exchanging the revoked token again is refused with the same message as an unknown one.
    expect((await exchange(token)).status).toBe(403)
  })
})

describe('the donor evidence', () => {
  it('takes a proof upload and a report, shows both on the invoice, and settles nothing', async () => {
    const { campaignId } = await setup()
    const { donation, token } = await checkout(campaignId)
    const cookie = cookieOf(await exchange(token))
    const refused = await uploadProof(donation.invoice, cookie, HTML, 'bukti.html')
    expect(refused.status).toBe(415)
    expect((await uploadProof(donation.invoice, cookie)).status).toBe(200)
    expect((await call(`/api/donasi/invoice/${donation.invoice}/lapor`, { method: 'POST', cookie, body: { note: 'x' } })).status).toBe(400)
    expect((await call(`/api/donasi/invoice/${donation.invoice}/lapor`, { method: 'POST', cookie, body: { note: 'Transfer 12 Mar pk 09.00 dari BCA' } })).status).toBe(200)
    const view = await (await call(`/api/donasi/invoice/${donation.invoice}`, { cookie })).json<{ view: InvoiceView }>()
    expect(view.view.proofs).toHaveLength(2)
    expect(view.view.proofs[0]).toMatchObject({ hasFile: true, source: 'donor' })
    expect(view.view.proofs[1]).toMatchObject({ hasFile: false, note: 'Transfer 12 Mar pk 09.00 dari BCA' })
    expect(view.view.status).toBe('pending')
    // The proof's bytes open for the capability holder and for staff, never without access.
    const path = view.view.proofs[0]!.path!
    const bytes = await call(path, { cookie })
    expect(bytes.status).toBe(200)
    expect(bytes.headers.get('Content-Type')).toBe('image/jpeg')
    expect((await call(path)).status).toBe(403)
    // A stranger's session cannot report either.
    expect((await call(`/api/donasi/invoice/${donation.invoice}/lapor`, { method: 'POST', body: { note: 'saya yang transfer' } })).status).toBe(403)
  })

  it('stops taking evidence once the donation is no longer waiting', async () => {
    const { campaignId } = await setup()
    const { donation, token } = await checkout(campaignId)
    const cookie = cookieOf(await exchange(token))
    await inMain(sql => sql.exec("UPDATE donations_donations SET status = 'paid', paid_at = ? WHERE invoice = ?", Date.now(), donation.invoice))
    expect((await call(`/api/donasi/invoice/${donation.invoice}/lapor`, { method: 'POST', cookie, body: { note: 'Transfer tadi pagi' } })).status).toBe(409)
    expect((await uploadProof(donation.invoice, cookie)).status).toBe(409)
  })
})

describe('the public receipt assertion', () => {
  it('shows id, status, amount and campaign — and no donor data', async () => {
    const { campaignId } = await setup()
    const { donation } = await checkout(campaignId)
    const page = await call(`/kuitansi/${donation.invoice}`)
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain(donation.invoice)
    expect(html).toContain('Menunggu pembayaran')
    expect(html).toContain('Santunan Yatim Ramadhan')
    expect(html).toContain('50.000')
    expect(html).not.toContain('Hadi')
    expect(html).not.toContain('0812')
    expect((await call(`/kuitansi/DJ-XXXXXXXXXXXX`)).status).toBe(404)
  })

  it('prints the administrator’s heading, address and closing note, and can drop the QR', async () => {
    const { admin, campaignId } = await setup()
    const { donation } = await checkout(campaignId)
    const saved = await call('/api/admin/settings/donations-receipts', { method: 'PUT', cookie: admin, body: { changes: {
      'donations.receiptTitle': 'Kuitansi Zakat',
      'donations.receiptOrg': 'Yayasan Amal Sejahtera',
      'donations.receiptAddress': 'Jl. Merdeka 10, Bandung\n0812-0000-0001',
      'donations.receiptNote': 'Jazakumullah khairan.',
      'donations.receiptShowQr': false,
    } } })
    expect(saved.status).toBe(200)

    const html = await (await call(`/kuitansi/${donation.invoice}`)).text()
    expect(html).toContain('Kuitansi Zakat')
    expect(html).toContain('Yayasan Amal Sejahtera')
    expect(html).toContain('Jl. Merdeka 10, Bandung')
    expect(html).toContain('Jazakumullah khairan.')
    // The QR card is gone, while the print button and the invoice id remain.
    expect(html).not.toContain('data-qr')
    expect(html).toContain('data-print')
    expect(html).toContain(donation.invoice)
  })
})
