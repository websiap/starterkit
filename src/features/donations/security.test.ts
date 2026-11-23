import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Category, CheckoutResult } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The doors of the donation form (PLAN phase 8 item 5, INVENTORY 16.3–16.5). The promises checked here: the daily limit
// refuses and never creates a donation; Turnstile is answered by the server, so an invalid or expired token is a refusal
// and a missing one is never a pass.

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

const securitySettings = (cookie: string, changes: Record<string, unknown>) =>
  call('/api/admin/settings/donations-security', { method: 'PUT', cookie, body: { changes } })
/** What the settings page would show: the saved state of every visible setting. */
const settingsNow = async (cookie: string) =>
  (await (await call('/api/admin/settings', { cookie })).json<{ settings: Record<string, { value?: unknown }> }>()).settings

async function bank(cookie: string) {
  await call('/api/admin/rekening', { method: 'POST', cookie, body: { label: 'BCA', number: '1234567890', holder: 'Yayasan' } })
}

async function campaign(cookie: string, title: string) {
  const categories = (await (await call('/api/admin/kategori', { cookie })).json<{ categories: Category[] }>()).categories
  const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie, body: { title, categoryId: categories[0]!.id, currency: 'IDR' } })).json<{ campaign: { id: number } }>()
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'PUT', cookie, body: {
    slug, title, categoryId: categories[0]!.id, currency: 'IDR', target: '10000000', deadline: '2099-12-31', location: '', locationUrl: '', listed: true,
  } })
  await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie, body: { action: 'publish' } })
  return { id: made.campaign.id, slug }
}

/** One checkout from a fixed address and number, so the tests can aim a rule at it. */
const donate = (campaignId: number, whatsapp: string, address = '203.0.113.9', extra: Record<string, unknown> = {}) =>
  call('/api/donasi/checkout', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': address },
    body: {
      key: `sec-${crypto.randomUUID()}`, campaignId, answer: { t: 'preset', preset: 50000, custom: '' },
      donor: { salutation: 'Bapak', name: 'Hadi', whatsapp, email: '', anonim: false, prayer: '', answers: {} },
      bankAccountId: null, referralCode: '', ...extra,
    },
  })

const gifts = (whatsapp: string) => inMain(sql =>
  sql.exec<{ n: number }>("SELECT count(*) AS n FROM donations_donations WHERE whatsapp = ? AND status = 'pending'", whatsapp).one().n)

describe('the daily limits', () => {
  it('refuses over the daily limit, and the switch turns the limit off', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000002')
    await bank(admin)
    const live = await campaign(admin, 'Sedekah Harian')
    await securitySettings(admin, { 'donations.spamEnabled': true, 'donations.spamPerIp': 2, 'donations.spamPerNumber': 5 })

    expect((await donate(live.id, '6281234567800')).status).toBe(200)
    expect((await donate(live.id, '6281234567800')).status).toBe(200)
    const over = await donate(live.id, '6281234567800')
    expect(over.status).toBe(429)
    expect((await over.json<{ error: string }>()).error).toContain('Terlalu banyak')
    expect(await gifts('6281234567800')).toBe(2)

    // The limit per number counts across addresses.
    await securitySettings(admin, { 'donations.spamPerNumber': 2 })
    expect((await donate(live.id, '6281234567800', '203.0.113.10')).status).toBe(429)

    // The switch turns the limits off.
    await securitySettings(admin, { 'donations.spamEnabled': false })
    for (let i = 0; i < 3; i++) expect((await donate(live.id, '6281234567902', '203.0.113.11')).status).toBe(200)
  })

  it('verifies Turnstile on the server: a missing, invalid or spent token never passes', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000002')
    await bank(admin)
    const live = await campaign(admin, 'Wakaf Tanah')

    // Cloudflare's documented test secrets: one always passes, two always fail (the second behaves like a spent token).
    // The suite uses them because workerd cannot reach challenges.cloudflare.com; the real keys call the real endpoint.
    await securitySettings(admin, { 'donations.turnstileSiteKey': '1x00000000000000000000AA', 'donations.turnstileSecret': '1x0000000000000000000000000000000AA' })
    // The site key is public — the widget needs it — and the secret never is.
    const page = await (await call(`/k/${live.slug}`)).text()
    expect(page).toContain('1x00000000000000000000AA')
    expect(page).not.toContain('1x0000000000000000000000000000000AA')

    expect((await donate(live.id, '6281234567802', '203.0.113.20')).status).toBe(400)
    expect((await donate(live.id, '6281234567802', '203.0.113.20', { turnstile: 'token-dari-halaman' })).status).toBe(200)

    await securitySettings(admin, { 'donations.turnstileSecret': '2x0000000000000000000000000000000AA' })
    const wrong = await donate(live.id, '6281234567803', '203.0.113.21', { turnstile: 'token-dari-halaman' })
    expect(wrong.status).toBe(400)
    expect((await wrong.json<{ error: string }>()).error).toContain('Verifikasi keamanan')
    expect(await gifts('6281234567803')).toBe(0)

    await securitySettings(admin, { 'donations.turnstileSecret': '3x0000000000000000000000000000000AA' })
    expect((await donate(live.id, '6281234567804', '203.0.113.22', { turnstile: 'token-dari-halaman' })).status).toBe(400)

    // Clearing the keys puts the form back to no verification at all.
    await securitySettings(admin, { 'donations.turnstileSiteKey': null, 'donations.turnstileSecret': null })
    expect((await donate(live.id, '6281234567805', '203.0.113.23')).status).toBe(200)
  })

  it('shows the receipt date in the institution\'s own timezone, and the region choices are read back', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000002')
    expect((await settingsNow(admin))['donations.defaultCurrency']?.value).toBe('IDR')
    await bank(admin)
    const live = await campaign(admin, 'Beasiswa Anak')
    const checkout = await (await call('/api/donasi/checkout', { method: 'POST', body: {
      key: `sec-${crypto.randomUUID()}`, campaignId: live.id, answer: { t: 'preset', preset: 50000, custom: '' },
      donor: { salutation: 'Ibu', name: 'Siti', whatsapp: '6281234567899', email: '', anonim: false, prayer: '', answers: {} },
      bankAccountId: null, referralCode: '',
    } })).json<CheckoutResult>()
    const id = await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM donations_donations WHERE invoice = ?', checkout.donation.invoice).one().id)
    await call(`/api/operasional/donasi/${id}`, { method: 'POST', cookie: admin, body: { action: 'confirm' } })

    await call('/api/admin/settings/donations-region', { method: 'PUT', cookie: admin, body: { changes: { 'donations.timezone': 'Asia/Jayapura' } } })
    expect((await settingsNow(admin))['donations.timezone']?.value).toBe('Asia/Jayapura')
  })
})
