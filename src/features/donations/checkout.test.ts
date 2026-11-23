import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { DEFAULT_DONOR, DEFAULT_TEXTS } from './form-meta'
import { dateIn } from './region'
import type { CampaignDetail, Category, CheckoutResult, PaymentAccount } from './contract'

// The checkout (DESIGN §4.1, INVENTORY 4.1–4.5): idempotency, the immutable snapshots, the invoice ids, the CS
// assignment, the referral attribution and the transactional unique-code allocation with its visible exhaustion.

const donor = { salutation: 'Bapak', name: 'Hadi', whatsapp: '0812-3456-7890', email: '', anonim: false, prayer: '', answers: {} }
/** The variant answer the box sends for a picked preset card: the card's amount, not its index. */
const preset = (n: number) => ({ t: 'preset', preset: n, custom: '' })

const basics = (categoryId: number, over: Record<string, unknown> = {}) => ({
  slug: 'santunan-yatim-ramadhan', title: 'Santunan Yatim Ramadhan', categoryId, currency: 'IDR',
  target: null, deadline: null, location: '', locationUrl: '', listed: true,
  uniqueCode: { mode: 'off', fixed: null, min: null, max: null }, ...over,
})

/** A published campaign with the default preset-card form (first pick Rp 50.000) and one active bank account. */
async function setup(campaignOver: Record<string, unknown> = {}) {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const { categories } = await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: Category[] }>()
  const made = await call('/api/admin/kampanye', {
    method: 'POST', cookie: admin,
    body: { title: 'Santunan Yatim Ramadhan', categoryId: categories[0]!.id, currency: 'IDR' },
  }).then(async response => (await response.json<{ campaign: CampaignDetail }>()))
  if (Object.keys(campaignOver).length) {
    const saved = await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'PUT', cookie: admin, body: basics(categories[0]!.id, campaignOver) })
    expect(saved.status).toBe(200)
  }
  expect((await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })).status).toBe(200)
  const { accounts } = await (await call('/api/admin/rekening', {
    method: 'POST', cookie: admin, body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' },
  })).json<{ accounts: PaymentAccount[] }>()
  return { admin, campaignId: made.campaign.id, bank: accounts[0]! }
}

const checkout = (body: Record<string, unknown>, cookie = '') => call('/api/donasi/checkout', { method: 'POST', body, cookie })
const body = (campaignId: number, over: Record<string, unknown> = {}) => ({
  key: `key-${Math.random().toString(36).slice(2)}-${Date.now()}`, campaignId, answer: preset(50000), donor,
  bankAccountId: null, referralCode: '', ...over,
})

describe('the checkout', () => {
  it('creates a donation with server-computed totals, a unique invoice id and the bank snapshot', async () => {
    const { campaignId } = await setup()
    const result = await checkout(body(campaignId, { referralCode: 'fund-77' }))
    expect(result.status).toBe(200)
    const { donation, token } = await result.json<CheckoutResult>()
    expect(donation.invoice).toMatch(/^DJ-[0-9A-Z]{12}$/)
    expect(donation).toMatchObject({ status: 'pending', currency: 'IDR', principal: '50000', payable: '50000', uniqueCode: null })
    expect(donation.bank).toEqual({ label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' })
    expect(donation.items).toEqual([{ label: 'Donasi', qty: 1, unit: '50000', total: '50000' }])
    expect(token).toMatch(/^[0-9a-f]{64}$/)
  })

  it('is idempotent: the same key and intent replays the same donation, a different intent conflicts', async () => {
    const { campaignId } = await setup()
    const key = 'same-key-across-retries-1234'
    const first = await (await checkout(body(campaignId, { key }))).json<CheckoutResult>()
    const replay = await (await checkout(body(campaignId, { key }))).json<CheckoutResult>()
    expect(replay.donation.invoice).toBe(first.donation.invoice)
    expect(replay.token).toBe(first.token)
    // The same key with a different amount is a client bug, not a second donation.
    expect((await checkout(body(campaignId, { key, answer: preset(100000) }))).status).toBe(409)
    // A different key donates again: its own donation, its own invoice.
    const second = await (await checkout(body(campaignId))).json<CheckoutResult>()
    expect(second.donation.invoice).not.toBe(first.donation.invoice)
  })

  it('snapshots the pricing: editing the form later never moves an existing donation', async () => {
    const { admin, campaignId } = await setup()
    const key = 'snapshot-key-across-edit'
    const first = await (await checkout(body(campaignId, { key }))).json<CheckoutResult>()
    expect(first.donation.payable).toBe('50000')
    // The form's first pick becomes Rp 75.000; the old donation keeps what it charged.
    const saved = await call(`/api/admin/kampanye/${campaignId}/formulir`, {
      method: 'PUT', cookie: admin,
      body: {
        type: 'preset-card',
        config: { kind: 'preset-card', amounts: [{ n: 75000, pop: false }], other: true, min: 10000, max: 100000000 },
        donor: { ...DEFAULT_DONOR }, fields: [], formula: null, texts: { ...DEFAULT_TEXTS },
      },
    })
    expect(saved.status).toBe(200)
    const replay = await (await checkout(body(campaignId, { key }))).json<CheckoutResult>()
    expect(replay.donation.payable).toBe('50000')
    const next = await (await checkout(body(campaignId, { answer: preset(75000) }))).json<CheckoutResult>()
    expect(next.donation.payable).toBe('75000')
  })

  it('assigns CS by the weighted rotator and grows the counters', async () => {
    const { admin, campaignId } = await setup()
    const makeCs = async (number: string) => {
      const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
      const { user } = await created.json<{ user: { id: number } }>()
      await call(`/api/admin/anggota/${user.id}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
      return user.id
    }
    const first = await makeCs('6281200000001')
    const second = await makeCs('6281200000002')
    await call(`/api/admin/kampanye/${campaignId}/cs`, { method: 'PUT', cookie: admin, body: { userId: first, weight: 1 } })
    await call(`/api/admin/kampanye/${campaignId}/cs`, { method: 'PUT', cookie: admin, body: { userId: second, weight: 1 } })
    for (let index = 0; index < 4; index++) expect((await checkout(body(campaignId))).status).toBe(200)
    const team = await (await call(`/api/admin/kampanye/${campaignId}/cs`, { cookie: admin })).json<{ members: { userId: number; assigned: number }[] }>()
    // Equal weights converge to equal counts, and both members took donations.
    expect(team.members.map(member => member.assigned).sort()).toEqual([2, 2])
  })

  it('allocates unique codes per bank and amount, and refuses visibly when they run out', async () => {
    const { admin, campaignId } = await setup({ uniqueCode: { mode: 'random', fixed: null, min: 1, max: 2 } })
    const first = await (await checkout(body(campaignId))).json<CheckoutResult>()
    const second = await (await checkout(body(campaignId))).json<CheckoutResult>()
    expect(first.donation.uniqueCode).toBe(1)
    expect(first.donation.payable).toBe('50001')
    expect(second.donation.uniqueCode).toBe(2)
    expect(second.donation.payable).toBe('50002')
    // Both codes of this bank and amount are taken: the exhaustion is a visible error, never a collision fallback.
    const third = await checkout(body(campaignId))
    expect(third.status).toBe(409)
    expect((await third.json<{ error: string }>()).error).toContain('habis')
    // A different amount has its own code space.
    const other = await (await checkout(body(campaignId, { answer: preset(100000) }))).json<CheckoutResult>()
    expect(other.donation).toMatchObject({ uniqueCode: 1, payable: '100001' })
    // The other modes: a fixed surcharge, and no surcharge at all.
    await call(`/api/admin/kampanye/${campaignId}`, { method: 'PUT', cookie: admin, body: basics(1, { uniqueCode: { mode: 'fixed', fixed: 250, min: null, max: null } }) })
    const fixed = await (await checkout(body(campaignId))).json<CheckoutResult>()
    expect(fixed.donation).toMatchObject({ uniqueCode: 250, payable: '50250' })
    await call(`/api/admin/kampanye/${campaignId}`, { method: 'PUT', cookie: admin, body: basics(1) })
    const off = await (await checkout(body(campaignId))).json<CheckoutResult>()
    expect(off.donation).toMatchObject({ uniqueCode: null, payable: '50000' })
  })

  it('ends a deadline day at local midnight, not at UTC midnight', () => {
    // 03:00 on 2026-03-02 in Jakarta is still 2026-03-01 in UTC: the deadline day 2026-03-01 is over there.
    const instant = Date.parse('2026-03-01T20:00:00Z')
    expect(dateIn(instant, 'Asia/Jakarta')).toBe('2026-03-02')
    expect('2026-03-01' < dateIn(instant, 'Asia/Jakarta')).toBe(true)
    expect(dateIn(Date.parse('2026-03-01T16:59:00Z'), 'Asia/Jakarta')).toBe('2026-03-01')
  })

  it('refuses a past-deadline or archived campaign', async () => {
    const { admin, campaignId } = await setup({ deadline: '2020-01-01' })
    expect((await checkout(body(campaignId))).status).toBe(409)
    await call(`/api/admin/kampanye/${campaignId}`, { method: 'PUT', cookie: admin, body: basics(1) })
    expect((await checkout(body(campaignId))).status).toBe(200)
    await call(`/api/admin/kampanye/${campaignId}`, { method: 'POST', cookie: admin, body: { action: 'archive' } })
    expect((await checkout(body(campaignId))).status).toBe(409)
  })

  it('takes a past-deadline campaign off the listing and closes its page\'s box, keeping the link', async () => {
    const { admin, campaignId } = await setup({ deadline: '2020-01-01' })
    expect(await (await call('/')).text()).not.toContain('/k/santunan-yatim-ramadhan')
    const page = await (await call('/k/santunan-yatim-ramadhan')).text()
    expect(page).toContain('sudah berakhir dan tidak menerima donasi baru')
    expect(page).toContain('"closed":true')
    expect(page).not.toContain('id="donate-cta"')
    await call(`/api/admin/kampanye/${campaignId}`, { method: 'PUT', cookie: admin, body: basics(1) })
    expect(await (await call('/')).text()).toContain('/k/santunan-yatim-ramadhan')
    expect(await (await call('/k/santunan-yatim-ramadhan')).text()).toContain('"closed":false')
  })

  it('asks a guest to sign in on a login-required form, and takes a member\'s contact from the party', async () => {
    const { admin, campaignId } = await setup()
    await call(`/api/admin/kampanye/${campaignId}/formulir`, {
      method: 'PUT', cookie: admin,
      body: {
        type: 'preset-card', config: { kind: 'preset-card', amounts: [{ n: 50000, pop: false }], other: true, min: 10000, max: 100000000 },
        donor: { ...DEFAULT_DONOR, login: true }, fields: [], formula: null, texts: { ...DEFAULT_TEXTS },
      },
    })
    const refused = await checkout(body(campaignId))
    expect(refused.status).toBe(403)
    expect((await refused.json<{ error: string }>()).error).toBe('Masuk untuk berdonasi di formulir ini.')
    // A member without a profile has no party to take the contact from.
    const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: '6281200000009', password: 'Initial-password-123!', role: 'member' } })
    expect(created.status).toBe(201)
    const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: '6281200000009', password: 'Initial-password-123!' } }))
    await call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword: 'Initial-password-123!', newPassword: 'Permanent-member-123!' } })
    const session = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: '6281200000009', password: 'Permanent-member-123!' } }))
    expect((await checkout(body(campaignId), session)).status).toBe(409)
    // With a profile, the donation is created under the party's own contact.
    await call('/api/akun/profil', { method: 'PUT', cookie: session, body: { name: 'Siti Aminah', salutation: 'Ibu', email: 'siti@example.test', bio: '', address: '' } })
    expect((await checkout(body(campaignId), session)).status).toBe(200)
  })

  it('manages the bank accounts the checkout snapshots', async () => {
    const { admin, campaignId, bank } = await setup()
    const added = await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BSI', number: '7111 2222', holder: 'Yayasan Amal Sejahtera' } })
    expect(added.status).toBe(200)
    // Two active accounts: the donor must choose, and a bogus choice is refused.
    expect((await checkout(body(campaignId))).status).toBe(400)
    expect((await checkout(body(campaignId, { bankAccountId: 9999 }))).status).toBe(400)
    expect((await checkout(body(campaignId, { bankAccountId: bank.id }))).status).toBe(200)
    // Deactivating an account takes it out of the choice.
    await call(`/api/admin/rekening/${bank.id}`, { method: 'PUT', cookie: admin, body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera', active: false } })
    expect((await checkout(body(campaignId))).status).toBe(200)
    const { accounts } = await (await call('/api/admin/rekening', { cookie: admin })).json<{ accounts: PaymentAccount[] }>()
    expect(accounts.find(account => account.id === bank.id)?.active).toBe(false)
    await call(`/api/admin/rekening/${bank.id}`, { method: 'DELETE', cookie: admin })
    const left = await (await call('/api/admin/rekening', { cookie: admin })).json<{ accounts: PaymentAccount[] }>()
    expect(left.accounts.map(account => account.label)).toEqual(['BSI'])
  })

  it('stores the six UTM fields with the submission, cut to their limit', async () => {
    const { campaignId } = await setup()
    const long = 'x'.repeat(150)
    const made = await (await checkout(body(campaignId, {
      utm: { source: ' instagram ', medium: 'social', campaign: 'ramadhan', term: 'yatim', content: 'story-1', id: long, extra: 'ignored' },
    }))).json<CheckoutResult>()
    const stored = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{
      utm_source: string; utm_medium: string; utm_campaign: string; utm_term: string; utm_content: string; utm_id: string
    }>('SELECT utm_source, utm_medium, utm_campaign, utm_term, utm_content, utm_id FROM donations_donations WHERE invoice = ?', made.donation.invoice).one())
    expect(stored).toMatchObject({ utm_source: 'instagram', utm_medium: 'social', utm_campaign: 'ramadhan', utm_term: 'yatim', utm_content: 'story-1' })
    expect(stored.utm_id).toHaveLength(100)

    // A checkout that sends nothing (or junk) leaves the columns empty rather than failing the gift.
    const plain = await (await checkout(body(campaignId, { utm: { source: 42, medium: null } }))).json<CheckoutResult>()
    const empty = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ utm_source: string; utm_medium: string }>(
      'SELECT utm_source, utm_medium FROM donations_donations WHERE invoice = ?', plain.donation.invoice).one())
    expect(empty).toEqual({ utm_source: '', utm_medium: '' })
  })
})
