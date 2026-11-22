import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Category, CheckoutResult } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Optional tracking (PLAN phase 8 item 4, INVENTORY 2.17 and 14.1–14.3). The tests check the promises the feature makes:
// a page loads nothing without an id, a campaign's ids win over the institution's, the Conversions API credential never
// reaches the browser, the conversion is queued once per paid donation with the browser's own event id, and a private
// invoice page carries no tag at all.

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

const categories = async (cookie: string) => (await call('/api/admin/kategori', { cookie })).json<{ categories: Category[] }>()

async function campaign(cookie: string, title: string) {
  const categoryId = (await categories(cookie)).categories[0]!.id
  const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie, body: { title, categoryId, currency: 'IDR' } })).json<{ campaign: { id: number } }>()
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'PUT', cookie, body: {
    slug, title, categoryId, currency: 'IDR', target: '10000000', deadline: '2099-12-31', location: '', locationUrl: '', listed: true,
  } })
  await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie, body: { action: 'publish' } })
  return { id: made.campaign.id, slug }
}

const trackingSettings = (cookie: string, changes: Record<string, unknown>) =>
  call('/api/admin/settings/donations-tracking', { method: 'PUT', cookie, body: { changes } })

describe('optional tracking', () => {
  it('renders no tag at all until an id is set, then only the ids and never the credential', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Bantu Sekolah')
    expect((await (await call(`/k/${live.slug}`)).text()).includes('tracking-config')).toBe(false)

    expect((await trackingSettings(admin, {
      'donations.metaPixelId': '1234567890123', 'donations.tiktokPixelId': 'CABCDEF1234567', 'donations.gtmId': 'GTM-ABC1234',
      'donations.metaCapiToken': 'rahasia-server', 'donations.metaCapiTestCode': 'TEST123',
    })).status).toBe(200)
    const page = await (await call(`/k/${live.slug}`)).text()
    expect(page).toContain('tracking-config')
    expect(page).toContain('1234567890123')
    expect(page).toContain('CABCDEF1234567')
    expect(page).toContain('GTM-ABC1234')
    // The Conversions API credential and the test code are server-only.
    expect(page).not.toContain('rahasia-server')
    expect(page).not.toContain('TEST123')
    // Consent is asked by default, and the client entry is the only thing that loads a third-party tag.
    expect(page).toContain('"consentRequired":true')

    // A malformed id never reaches a page: the settings keep only what fits the provider's shape.
    await trackingSettings(admin, { 'donations.metaPixelId': 'bukan-angka', 'donations.gtmId': 'APA-SAJA' })
    const cleaned = await (await call(`/k/${live.slug}`)).text()
    expect(cleaned.includes('tracking-config')).toBe(true)
    expect(cleaned).not.toContain('bukan-angka')
    expect(cleaned).not.toContain('APA-SAJA')
  })

  it('lets a campaign override the ids, or turn tracking off entirely', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await trackingSettings(admin, { 'donations.metaPixelId': '1111111111111' })
    const live = await campaign(admin, 'Wakaf Tanah')
    const save = (body: Record<string, unknown>) => call(`/api/admin/kampanye/${live.id}/pelacakan`, { method: 'PUT', cookie: admin, body: { enabled: null, metaPixelId: '', tiktokPixelId: '', gtmId: '', ...body } })

    expect((await save({ metaPixelId: '9999999999999' })).status).toBe(200)
    const own = await (await call(`/k/${live.slug}`)).text()
    expect(own).toContain('9999999999999')
    expect(own).not.toContain('1111111111111')

    expect((await save({ enabled: false })).status).toBe(200)
    expect((await (await call(`/k/${live.slug}`)).text()).includes('tracking-config')).toBe(false)

    // A value that is not an id is refused, not stored: a campaign cannot paste a script here.
    expect((await save({ metaPixelId: '<script>alert(1)</script>' })).status).toBe(400)
    expect((await save({ gtmId: 'javascript:alert(1)' })).status).toBe(400)
  })

  it('keeps every tag off the private invoice and receipt pages', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await trackingSettings(admin, { 'donations.metaPixelId': '1234567890123', 'donations.gtmId': 'GTM-ABC1234' })
    const live = await campaign(admin, 'Sedekah Harian')
    await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BCA', number: '1234567890', holder: 'Yayasan' } })
    const checkout = await (await call('/api/donasi/checkout', { method: 'POST', body: {
      key: `track-${crypto.randomUUID()}`, campaignId: live.id, answer: { t: 'preset', preset: 50000, custom: '' },
      donor: { salutation: 'Bapak', name: 'Hadi', whatsapp: '6281234567890', email: '', anonim: false, prayer: '', answers: {} },
      bankAccountId: null, referralCode: '', eventId: 'browser-event-1',
    } })).json<CheckoutResult>()
    const invoice = await (await call(`/invoice/${checkout.donation.invoice}`)).text()
    expect(invoice.includes('tracking-config')).toBe(false)
    expect(invoice).not.toContain('connect.facebook.net')
    const receipt = await (await call(`/kuitansi/${checkout.donation.invoice}`)).text()
    expect(receipt.includes('tracking-config')).toBe(false)
  })

  it('queues one conversion per paid donation, with the browser event id, and none without a credential', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BCA', number: '1234567890', holder: 'Yayasan' } })
    const live = await campaign(admin, 'Beasiswa Anak')
    const checkout = await (await call('/api/donasi/checkout', { method: 'POST', body: {
      key: `track-${crypto.randomUUID()}`, campaignId: live.id, answer: { t: 'preset', preset: 50000, custom: '' },
      donor: { salutation: 'Ibu', name: 'Siti', whatsapp: '6281234567891', email: '', anonim: false, prayer: '', answers: {} },
      bankAccountId: null, referralCode: '', eventId: 'browser-event-2',
    } })).json<CheckoutResult>()
    const idOf = async (invoice: string) => inMain(sql => sql.exec<{ id: number }>('SELECT id FROM donations_donations WHERE invoice = ?', invoice).one().id)
    const staffId = await idOf(checkout.donation.invoice)

    // No credential: the job exists but has nothing to send.
    await trackingSettings(admin, { 'donations.metaPixelId': '1234567890123' })
    expect((await call(`/api/operasional/donasi/${staffId}`, { method: 'POST', cookie: admin, body: { action: 'confirm' } })).status).toBe(200)
    const jobs = await inMain(sql => sql.exec<{ kind: string; entity: string; dedupe_key: string }>(
      "SELECT kind, entity, dedupe_key FROM donations_jobs WHERE kind = 'tracking.conversion'").toArray())
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.entity).toBe(String(staffId))
    // The event id the browser made is stored on the donation, so a browser and a server event for it dedupe.
    expect(await inMain(sql => sql.exec<{ event_id: string }>('SELECT event_id FROM donations_donations WHERE id = ?', staffId).one().event_id)).toBe('browser-event-2')

    // A second confirmation changes nothing and never queues a second conversion.
    await call(`/api/operasional/donasi/${staffId}`, { method: 'POST', cookie: admin, body: { action: 'confirm' } })
    expect(await inMain(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM donations_jobs WHERE kind = 'tracking.conversion'").one().n)).toBe(1)
  })
})
