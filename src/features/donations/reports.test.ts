import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// The campaign/global dashboard (PLAN phase 7 item 1). Metrics derive from recorded donations: closing rate is
// paid ÷ all non-trash submissions, the paid average divides by the paid count, currencies are never summed, and
// the day boundaries are WIB. A CS's report carries only the donations assigned to them.

const PASS = 'Permanent-member-123!'
const DAY = 86_400_000
const HOUR = 3_600_000
// WIB midnight of a YYYY-MM-DD day, as epoch milliseconds.
const dayStart = (day: string) => Date.parse(`${day}T00:00:00+07:00`)
const wibDay = (epochMs: number) => new Date(epochMs + 7 * HOUR).toISOString().slice(0, 10)

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: 'Initial-password-123!' } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Initial-password-123!', newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name, salutation: '', email: '', bio: '', address: '' } })
  return cookie
}

async function setup() {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const cs = await member(admin, '081100000002', 'Siti CS')
  const other = await member(admin, '081100000003', 'Bayu CS')
  const staff = await (await call('/api/admin/anggota', { cookie: admin })).json<{ items: { userId: number; name: string }[] }>()
  const csId = staff.items.find(entry => entry.name === 'Siti CS')!.userId
  const otherId = staff.items.find(entry => entry.name === 'Bayu CS')!.userId
  await call(`/api/admin/anggota/${csId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: true } })
  await call(`/api/admin/anggota/${otherId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: true } })
  const category = await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: { id: number }[] }>()
  const campaignOf = async (title: string, currency: 'IDR' | 'MYR') => {
    const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin,
      body: { title, categoryId: category.categories[0]!.id, currency } })).json<{ campaign: { id: number } }>()
    await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })
    return made.campaign.id
  }
  const idr = await campaignOf('Santunan Yatim Ramadhan', 'IDR')
  const myr = await campaignOf('Bantuan Banjir Kuala Krai', 'MYR')
  await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' } })
  await call(`/api/admin/kampanye/${idr}/cs`, { method: 'PUT', cookie: admin, body: { userId: csId, weight: 3 } })
  return { admin, cs, csId, other, otherId, idr, myr }
}

const checkout = async (campaignId: number, name: string, amount = 50000, utm?: Record<string, string>) =>
  call('/api/donasi/checkout', { method: 'POST', body: { key: `reports-${Math.random().toString(36).slice(2)}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    campaignId, answer: { t: 'preset', preset: amount, custom: '' },
    donor: { salutation: 'Bapak', name, whatsapp: '6281234567890', email: '', anonim: false, prayer: '', answers: {} },
    bankAccountId: null, referralCode: '', ...(utm ? { utm } : {}) } })
    .then(async r => (await r.json<{ donation: { invoice: string; id?: number } }>()).donation)

/** Rewrites the row the report reads, so a test can place it in time, settle it, or trash it. */
const shape = async (invoice: string, patch: { created?: number; paid?: number | null; status?: string; device?: string; trashed?: boolean; referral?: string }) => {
  await inMain(sql => {
    if (patch.created !== undefined) sql.exec('UPDATE donations_donations SET created_at = ? WHERE invoice = ?', patch.created, invoice)
    if (patch.paid !== undefined) sql.exec('UPDATE donations_donations SET paid_at = ? WHERE invoice = ?', patch.paid, invoice)
    if (patch.status !== undefined) sql.exec('UPDATE donations_donations SET status = ? WHERE invoice = ?', patch.status, invoice)
    if (patch.device !== undefined) sql.exec('UPDATE donations_donations SET device_kind = ? WHERE invoice = ?', patch.device, invoice)
    if (patch.trashed) sql.exec('UPDATE donations_donations SET trashed_at = ? WHERE invoice = ?', Date.now(), invoice)
    if (patch.referral !== undefined) sql.exec('UPDATE donations_donations SET referral_code = ? WHERE invoice = ?', patch.referral, invoice)
    return null
  })
}

const assign = async (invoice: string, userId: number) => {
  await inMain(sql => { sql.exec('UPDATE donations_donations SET assigned_cs = ? WHERE invoice = ?', userId, invoice); return null })
}

type Report = {
  from: string; to: string; fundraiserAvailable: boolean
  campaigns: { id: number; title: string }[]
  staff: { id: number; name: string }[]
  sections: {
    currency: string; submissions: number; paid: number; waiting: number; reversed: number
    paidPrincipal: string; paidUnique: string; waitingPayable: string; closingRate: number; averagePaid: string
    daily: { day: string; principal: string; count: number }[]
    timeToPay: { label: string; count: number }[]
    methods: { label: string; count: number }[]
    devices: { label: string; count: number }[]
    utm: { source: string; medium: string; campaign: string; submissions: number; paid: number; principal: string }[]
    byCampaign: { id: number; title: string; submissions: number; paid: number; principal: string }[] | null
    byCs: { id: number; name: string; submissions: number; paid: number; principal: string; hoursToPaid: number | null }[] | null
  }[]
}

const report = async (cookie: string, query = '') =>
  call(`/api/operasional/laporan${query ? `?${query}` : ''}`, { cookie }).then(async r => ({ status: r.status, body: await r.json<Report & { error?: string }>() }))

const window = () => `from=${wibDay(Date.now() - 29 * DAY)}&to=${wibDay(Date.now())}`

describe('reports', () => {
  it('separates currencies, counts closing rate and the paid average, and skips trashed gifts', async () => {
    const { admin, idr, myr } = await setup()
    const now = Date.now()
    const first = await checkout(idr, 'Ahmad Fauzi', 100000)
    const second = await checkout(idr, 'Siti Aminah', 250000)
    const waiting = await checkout(idr, 'Budi Santoso', 50000)
    const foreign = await checkout(myr, 'Hasan Basri', 100000)
    const trashed = await checkout(idr, 'Andi Wijaya', 50000)
    await shape(first.invoice, { status: 'paid', paid: now - 2 * HOUR, created: now - 3 * HOUR, device: 'mobile' })
    await shape(second.invoice, { status: 'paid', paid: now - 1 * HOUR, created: now - 2 * HOUR, device: 'desktop' })
    await shape(waiting.invoice, { status: 'pending', created: now - HOUR })
    await shape(foreign.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR, device: 'mobile' })
    await shape(trashed.invoice, { status: 'paid', paid: now, created: now, trashed: true })

    const { status, body } = await report(admin, window())
    expect(status).toBe(200)
    expect(body.sections.map(section => section.currency)).toEqual(['IDR', 'MYR'])

    const [idrSection, myrSection] = body.sections
    expect(idrSection).toMatchObject({ submissions: 3, paid: 2, waiting: 1, reversed: 0 })
    // 100000 + 250000 principal; the unique codes are added to the collected total separately.
    expect(BigInt(idrSection!.paidPrincipal)).toBeGreaterThanOrEqual(350000n)
    const unique = BigInt(idrSection!.paidUnique)
    expect(BigInt(idrSection!.paidPrincipal) + unique).toBe(350000n + unique)
    expect(idrSection!.closingRate).toBeCloseTo(2 / 3)
    // The paid average divides the paid principal by the paid count, never by all submissions.
    expect(BigInt(idrSection!.averagePaid)).toBe(BigInt(idrSection!.paidPrincipal) / 2n)
    // Devices count every submission, the waiting one included: its kind was never recorded.
    expect(idrSection!.devices.map(device => device.label).sort()).toEqual(['Desktop', 'Ponsel', 'Tidak diketahui'])
    expect(myrSection).toMatchObject({ submissions: 1, paid: 1, waiting: 0 })
    expect(myrSection!.averagePaid).toBe(myrSection!.paidPrincipal)
  })

  it('windows by WIB day boundaries and reports paid per WIB day', async () => {
    const { admin, idr } = await setup()
    const today = wibDay(Date.now())
    const yesterday = wibDay(Date.now() - DAY)
    const late = await checkout(idr, 'Malam Hari')
    const early = await checkout(idr, 'Pagi Hari')
    // 23:30 WIB yesterday and 00:30 WIB today, both paid at their creation time.
    await shape(late.invoice, { created: dayStart(yesterday) + 23.5 * HOUR, paid: dayStart(yesterday) + 23.5 * HOUR, status: 'paid' })
    await shape(early.invoice, { created: dayStart(today) + 0.5 * HOUR, paid: dayStart(today) + 0.5 * HOUR, status: 'paid' })

    const both = await report(admin, `from=${yesterday}&to=${today}`)
    expect(both.body.sections[0]).toMatchObject({ submissions: 2, paid: 2 })
    const days = both.body.sections[0]!.daily
    expect(days.find(day => day.day === yesterday)).toMatchObject({ count: 1 })
    expect(days.find(day => day.day === today)).toMatchObject({ count: 1 })
    expect(days.find(day => day.day === yesterday)!.principal).toBe(both.body.sections[0]!.daily.find(day => day.day === today)!.principal)

    const onlyToday = await report(admin, `from=${today}&to=${today}`)
    expect(onlyToday.body.sections[0]).toMatchObject({ submissions: 1, paid: 1 })
  })

  it('buckets the time it took to pay and labels the payment method', async () => {
    const { admin, idr } = await setup()
    const now = Date.now()
    const hours = [0.5, 3, 10, 50, 100]
    for (const [index, elapsed] of hours.entries()) {
      const made = await checkout(idr, `Donatur ${index}`)
      await shape(made.invoice, { created: now - (elapsed + 1) * HOUR, paid: now - HOUR, status: 'paid' })
    }
    const { body } = await report(admin, window())
    const section = body.sections[0]!
    const buckets = Object.fromEntries(section.timeToPay.map(bucket => [bucket.label, bucket.count]))
    expect(buckets).toEqual({ '< 1 jam': 1, '1–6 jam': 1, '6–24 jam': 1, '1–3 hari': 1, '> 3 hari': 1 })
    expect(section.methods).toEqual([{ label: 'Transfer manual', count: 5 }])
  })

  it('limits a CS to the donations assigned to them and hides the administrator tables', async () => {
    const { admin, cs, csId, otherId, idr, myr } = await setup()
    const now = Date.now()
    const mine = await checkout(idr, 'Donatur Saya', 100000)
    const theirs = await checkout(idr, 'Donatur Lain', 250000)
    const foreign = await checkout(myr, 'Donatur MYR', 100000)
    await assign(mine.invoice, csId)
    await assign(theirs.invoice, otherId)
    for (const made of [mine, theirs, foreign]) await shape(made.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR })

    const asCs = await report(cs, window())
    expect(asCs.status).toBe(200)
    const only = asCs.body.sections.find(section => section.currency === 'IDR')!
    expect(only.submissions).toBe(1)
    expect(only.byCs).toBeNull()
    expect(asCs.body.sections.some(section => section.currency === 'MYR')).toBe(false)
    expect(asCs.body.staff).toEqual([])
    expect(asCs.body.campaigns).toEqual([])

    const asAdmin = await report(admin, window())
    const idrSection = asAdmin.body.sections.find(section => section.currency === 'IDR')!
    expect(idrSection.submissions).toBe(2)
    expect(idrSection.byCs!.map(row => row.name).sort()).toEqual(['Bayu CS', 'Siti CS'])
    expect(idrSection.byCs!.every(row => row.hoursToPaid === 1)).toBe(true)
    expect(asAdmin.body.staff.length).toBe(2)

    // The administrator may ask for one CS; the CS keeps being scoped to themselves whatever the query says.
    const filtered = await report(admin, `${window()}&cs=${csId}`)
    expect(filtered.body.sections[0]!.submissions).toBe(1)
    const sneaky = await report(cs, `${window()}&cs=${otherId}`)
    expect(sneaky.body.sections[0]!.submissions).toBe(1)
  })

  it('applies the campaign, paid-only and referral filters, and builds the per-campaign table', async () => {
    const { admin, idr, myr } = await setup()
    const now = Date.now()
    const idrPaid = await checkout(idr, 'Lunas IDR', 100000)
    const idrWaiting = await checkout(idr, 'Menunggu IDR', 50000)
    const myrPaid = await checkout(myr, 'Lunas MYR', 100000)
    await shape(idrPaid.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR })
    await shape(idrWaiting.invoice, { status: 'pending', created: now - HOUR })
    await shape(myrPaid.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR, referral: 'HNF-07' })

    const campaignScoped = await report(admin, `${window()}&kampanye=${idr}`)
    expect(campaignScoped.body.sections).toHaveLength(1)
    expect(campaignScoped.body.sections[0]!.byCampaign).toBeNull()

    const paidOnly = await report(admin, `${window()}&status=paid`)
    expect(paidOnly.body.sections.map(section => [section.currency, section.submissions]))
      .toEqual([['IDR', 1], ['MYR', 1]])

    // The fundraiser filter's slot: a referral code already filters, though its dropdown waits for phase 6.
    expect(paidOnly.body.fundraiserAvailable).toBe(false)
    const referral = await report(admin, `${window()}&fundraiser=HNF-07`)
    expect(referral.body.sections.map(section => [section.currency, section.submissions])).toEqual([['MYR', 1]])

    const global = await report(admin, window())
    // The per-campaign table stays inside its currency section; currencies are never mixed.
    const byCurrency = Object.fromEntries(global.body.sections.map(section => [section.currency, section.byCampaign!.map(row => row.title)]))
    expect(byCurrency).toEqual({ IDR: ['Santunan Yatim Ramadhan'], MYR: ['Bantuan Banjir Kuala Krai'] })
    expect(global.body.sections.find(section => section.currency === 'IDR')!.byCampaign![0]).toMatchObject({ id: idr, submissions: 2, paid: 1 })

    // A plain member and a bad date are refused.
    const outsider = await member(admin, '081100000004', 'Warga Biasa')
    expect((await report(outsider, window())).status).toBe(403)
    expect((await report(admin, 'from=2026-13-40&to=2026-01-01')).status).toBe(400)
    expect((await report(admin, 'from=2025-01-01&to=2026-12-31')).status).toBe(400)
  })

  it('groups submissions by UTM source/medium/campaign and keeps unpaid ones out of the paid count', async () => {
    const { admin, idr } = await setup()
    const now = Date.now()
    const ig = await checkout(idr, 'Dari Instagram', 100000, { source: 'instagram', medium: 'social', campaign: 'ramadhan' })
    const ig2 = await checkout(idr, 'Instagram lagi', 50000, { source: 'instagram', medium: 'social', campaign: 'ramadhan' })
    const wa = await checkout(idr, 'Dari WhatsApp', 50000, { source: 'whatsapp', medium: 'broadcast', campaign: '' })
    const direct = await checkout(idr, 'Langsung', 50000)
    await shape(ig.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR })
    await shape(ig2.invoice, { status: 'pending', created: now - HOUR })
    await shape(wa.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR })
    await shape(direct.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR })

    const { body } = await report(admin, window())
    const section = body.sections[0]!
    expect(section.submissions).toBe(4)
    // A direct submission has no source and stays out of the UTM table; a visit without a submission never counts.
    expect(section.utm).toEqual([
      { source: 'instagram', medium: 'social', campaign: 'ramadhan', submissions: 2, paid: 1, principal: '100000' },
      { source: 'whatsapp', medium: 'broadcast', campaign: '', submissions: 1, paid: 1, principal: '50000' },
    ])
    // The dashboard's device numbers stay submission-based: all four, direct included.
    expect(section.devices.reduce((total, device) => total + device.count, 0)).toBe(4)

    // The campaign-scoped report carries the same attribution.
    const scoped = await report(admin, `${window()}&kampanye=${idr}`)
    expect(scoped.body.sections[0]!.utm.map(row => row.source)).toEqual(['instagram', 'whatsapp'])
  })

  it('pages the export under the same scope, one row per donation with the money columns apart', async () => {
    const { admin, cs, csId, idr, myr } = await setup()
    const now = Date.now()
    const mine = await checkout(idr, 'Ahmad Fauzi', 100000, { source: 'instagram', medium: 'social', campaign: 'ramadhan' })
    const foreign = await checkout(myr, 'Hasan Basri', 100000)
    await shape(mine.invoice, { status: 'paid', paid: now - HOUR, created: now - 2 * HOUR, device: 'mobile' })
    await assign(mine.invoice, csId)
    await shape(foreign.invoice, { status: 'pending', created: now - HOUR })

    const page = async (cookie: string, query: string) =>
      call(`/api/operasional/laporan/ekspor?${query}`, { cookie }).then(async r => ({ status: r.status, body: await r.json<{ total: number; rows: Record<string, unknown>[]; error?: string }>() }))

    const all = await page(admin, `${window()}&limit=1000`)
    expect(all.status).toBe(200)
    expect(all.body.total).toBe(2)
    const idrRow = all.body.rows.find(row => row.invoice === mine.invoice)!
    // The legacy field coverage: identity, campaign, money columns apart with their currency, attribution.
    expect(idrRow).toMatchObject({
      campaign: 'Santunan Yatim Ramadhan', status: 'paid', name: 'Ahmad Fauzi', whatsapp: '6281234567890',
      currency: 'IDR', principal: '100000', method: 'manual-transfer', utmSource: 'instagram',
      utmMedium: 'social', utmCampaign: 'ramadhan', deviceKind: 'mobile',
    })
    expect(idrRow.paidAt).toBe(now - HOUR)
    expect(String(idrRow.uniqueCode)).toMatch(/^\d+$/)
    expect(all.body.rows.find(row => row.invoice === foreign.invoice)).toMatchObject({ currency: 'MYR', status: 'pending', paidAt: null })

    // Paging reports the same total and hands out the rows once.
    const first = await page(admin, `${window()}&limit=1&offset=0`)
    const second = await page(admin, `${window()}&limit=1&offset=1`)
    expect(first.body).toMatchObject({ total: 2 })
    expect(first.body.rows).toHaveLength(1)
    expect(second.body.rows[0]!.invoice).not.toBe(first.body.rows[0]!.invoice)

    // A CS exports only their assignments, even when the query asks for everything.
    const scoped = await page(cs, `${window()}&limit=1000`)
    expect(scoped.body.total).toBe(1)
    expect(scoped.body.rows[0]!.invoice).toBe(mine.invoice)
    expect((await page(cs, `${window()}&cs=999999`)).body.total).toBe(1)

    const outsider = await member(admin, '081100000005', 'Warga Biasa')
    expect((await page(outsider, window())).status).toBe(403)
    expect((await page(admin, 'from=2026-13-40')).status).toBe(400)
  })
})
