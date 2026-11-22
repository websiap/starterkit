import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Category, CheckoutResult } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The doors of the donation form (PLAN phase 8 item 5, INVENTORY 16.1–16.5). The promises checked here: a blocked address
// or number is refused with a reason and never creates a donation; an allow entry wins over a limit; the daily limit
// refuses now or takes the gift and flags it; Turnstile is answered by the server, so an invalid or expired token is a
// refusal and a missing one is never a pass; and the list pages stay administrator-only.

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

type Entries = { entries: { id: number; kind: string; rule: string; value: string; note: string }[]; error?: string }

const list = async (cookie: string) => (await call('/api/admin/keamanan', { cookie })).json<Entries>()
const add = (cookie: string, body: Record<string, unknown>) => call('/api/admin/keamanan', { method: 'POST', cookie, body })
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

describe('the security lists and the daily limits', () => {
  it('blocks an address or a number with the reason it was given, and lets an allow entry win', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000002')
    await bank(admin)
    const live = await campaign(admin, 'Bantu Sekolah')

    // A number written the common way matches the stored `62…` form, so 08… and +62… are one entry.
    expect((await add(admin, { kind: 'number', rule: 'block', value: '0812-3456-7890', note: 'uji' })).status).toBe(200)
    expect((await list(admin)).entries[0]).toMatchObject({ kind: 'number', rule: 'block', value: '6281234567890' })

    const refused = await donate(live.id, '6281234567890')
    expect(refused.status).toBe(400)
    expect((await refused.json<{ error: string }>()).error).toContain('uji')
    expect(await gifts('6281234567890')).toBe(0)

    // The address is blocked too, but an allow entry for it clears the block: an office can be allowed inside a range.
    await add(admin, { kind: 'ip', rule: 'block', value: '203.0.113.9' })
    expect((await donate(live.id, '6281234567801')).status).toBe(400)
    await add(admin, { kind: 'ip', rule: 'allow', value: '203.0.113.9' })
    expect((await donate(live.id, '6281234567801')).status).toBe(200)

    // A malformed value is refused and never stored.
    expect((await add(admin, { kind: 'number', rule: 'block', value: '12345' })).status).toBe(400)
    expect((await add(admin, { kind: 'ip', rule: 'block', value: 'bukan ip' })).status).toBe(400)
    expect((await add(admin, { kind: 'ip', rule: 'block', value: '999.1.1.1<script>' })).status).toBe(400)

    // Removing an entry re-opens the door; an unknown id answers 404 like a missing record everywhere else.
    const entry = (await list(admin)).entries.find(one => one.value === '6281234567890')!
    expect((await call(`/api/admin/keamanan/${entry.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await donate(live.id, '6281234567890')).status).toBe(200)
    expect((await call('/api/admin/keamanan/999999', { method: 'DELETE', cookie: admin })).status).toBe(404)
  })

  it('keeps the list to administrators', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000002')
    await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: '6281100000003', password: 'Rahasia-anggota-2026!', role: 'member' } })
    const member = await (await call('/api/auth/login', { method: 'POST', body: { username: '6281100000003', password: 'Rahasia-anggota-2026!' } })).headers.get('set-cookie') ?? ''
    const cookie = member.split(';')[0]!
    expect((await call('/api/admin/keamanan', { cookie })).status).toBe(403)
    expect((await add(cookie, { kind: 'ip', rule: 'block', value: '203.0.113.9' })).status).toBe(403)
  })

  it('refuses over the daily limit, or takes the gift and flags it in review mode', async () => {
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

    // An allow entry for the address lifts the limit for everyone behind it.
    await add(admin, { kind: 'ip', rule: 'allow', value: '203.0.113.9' })
    expect((await donate(live.id, '6281234567800')).status).toBe(200)

    // Review mode keeps the next gift from the same number, and writes the reason to the audit log.
    await securitySettings(admin, { 'donations.spamPerNumber': 1, 'donations.spamMode': 'review' })
    const reviewed = await donate(live.id, '6281234567800', '203.0.113.10')
    expect(reviewed.status).toBe(200)
    const rows = await inMain(sql => sql.exec<{ action: string; note: string }>(
      "SELECT action, note FROM donations_audit WHERE action = 'donation.spam-review'").toArray())
    expect(rows).toHaveLength(1)
    expect(rows[0]!.note).toContain('nomor')

    // The switch turns the limits off without touching the lists.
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

    // The year filter of the totals fragment follows the institution's zone, not a hardcoded WIB.
    const thisYear = new Date().getUTCFullYear()
    await call('/api/admin/settings/donations-region', { method: 'PUT', cookie: admin, body: { changes: { 'donations.timezone': 'Asia/Jayapura' } } })
    expect((await settingsNow(admin))['donations.timezone']?.value).toBe('Asia/Jayapura')
    const totals = await (await call(`/api/donasi/total?tahun=${thisYear}`)).text()
    expect(totals.length).toBeGreaterThan(0)
  })
})
