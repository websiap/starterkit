// Client reports (SPEC section 11, TC-34): a report's numbers match the data of its month, leave out other months and
// other clients' sites, and do not change later; an expired or revoked link answers 404.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'
import { addSite, connect, fakeSite, main, member, raw } from '@/features/sites/test-helpers'
import type { Client } from '@/features/sites/contract'
import { monthPeriod, parseReportInput, REPORT_MESSAGES, type ReportSummary, type PublicReport } from './contract'

afterEach(() => { vi.restoreAllMocks() })

const ZONE = 'Asia/Jakarta'
// November 2026 in Jakarta (UTC+7): from 2026-10-31T17:00Z to 2026-11-30T17:00Z.
const NOVEMBER = { client: 0, month: '2026-11', time_zone: ZONE, note: 'Bulan ini kami merapikan plugin.' }

async function client(cookie: string, name: string, email = '') {
  return (await call('/api/clients', { method: 'POST', cookie, body: { name, email } })).json<Client>()
}
async function siteOf(cookie: string, name: string, host: string, clientId: number) {
  const site = fakeSite(host)
  const ticket = await addSite(cookie, name)
  await connect(site, ticket, host)
  await call(`/api/sites/${ticket.site.id}`, { method: 'PATCH', cookie, body: { client_id: clientId } })
  return ticket.site.id
}
const create = (cookie: string, body: unknown) => call('/api/reports', { method: 'POST', cookie, body })
const page = (token: string) => call(`/reports/${token}`)
const update = (site: number, at: string, target: string, result = 'berhasil', action = 'Perbarui plugin') =>
  raw("INSERT INTO sit_activity (at, actor_name, site_id, site_name, action, target, result) VALUES (?, 'admin', ?, '', ?, ?, ?)", at, site, action, target, result)
const report = async (cookie: string, id: number) => (await call(`/api/reports/${id}`, { cookie })).json<ReportSummary>()
const stored = async (id: number) => JSON.parse((await raw<{ data: string }>('SELECT data FROM rep_reports WHERE id = ?', id))[0]!.data) as PublicReport['data']

/** The data of a month for one site, with rows just outside it, and the same for another client's site. */
async function seed(site: number, other: number) {
  await update(site, '2026-10-31T16:59:00.000Z', 'Yoast SEO 1 → 2') // before the month, on Jakarta's clock
  await update(site, '2026-10-31T17:30:00.000Z', 'Yoast SEO 2 → 3')
  await update(site, '2026-11-15T03:00:00.000Z', 'Astra 4.1 → 4.2', 'berhasil', 'Perbarui tema')
  await update(site, '2026-11-16T03:00:00.000Z', 'WooCommerce 9 → 10', 'gagal')
  await update(site, '2026-11-30T17:00:00.000Z', 'Akismet 5 → 6') // the first moment after the month
  await update(other, '2026-11-10T03:00:00.000Z', 'Jetpack 1 → 2')
  for (const [day, checks, failures] of [['2026-10-31', 100, 50], ['2026-11-05', 288, 2], ['2026-11-06', 288, 0], ['2026-12-01', 100, 100]] as const) {
    await raw('INSERT INTO mon_daily (site_id, day, checks, failures, total_ms) VALUES (?, ?, ?, ?, 0)', site, day, checks, failures)
  }
  await raw('INSERT INTO mon_daily (site_id, day, checks, failures, total_ms) VALUES (?, ?, 288, 288, 0)', other, '2026-11-05')
  await raw("INSERT INTO mon_incidents (site_id, started_at, ended_at, problem) VALUES (?, '2026-11-10T00:00:00.000Z', '2026-11-10T00:30:00.000Z', 'menjawab HTTP 502')", site)
  // Crosses the month's end: ten minutes of it are in November.
  await raw("INSERT INTO mon_incidents (site_id, started_at, ended_at, problem) VALUES (?, '2026-11-30T16:50:00.000Z', '2026-11-30T17:20:00.000Z', 'waktu habis')", site)
  await raw("INSERT INTO mon_incidents (site_id, started_at, ended_at, problem) VALUES (?, '2026-10-01T00:00:00.000Z', '2026-10-01T01:00:00.000Z', 'lama')", site)
  await raw(`INSERT INTO mon_fixed (site_id, kind, slug, name, vuln_id, title, found_at, fixed_at) VALUES
    (?, 'plugin', 'wordpress-seo', 'Yoast SEO', 'a', 'XSS di Yoast', '2026-10-01T00:00:00.000Z', '2026-11-02T00:00:00.000Z'),
    (?, 'plugin', 'akismet', 'Akismet', 'b', 'CSRF di Akismet', '2026-10-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z')`, site, site)
  await raw(`INSERT INTO mon_performance (site_id, strategy, at, score, fcp_ms, lcp_ms, tbt_ms, cls, si_ms, error) VALUES
    (?, 'mobile', '2026-11-20T00:00:00.000Z', 71, 1000, 2500, 100, 0.01, 3000, NULL),
    (?, 'mobile', '2026-12-02T00:00:00.000Z', 95, 900, 1200, 0, 0, 1500, NULL),
    (?, 'desktop', '2026-11-21T00:00:00.000Z', NULL, NULL, NULL, NULL, NULL, NULL, 'PageSpeed tidak menjawab dalam 60 detik. Coba lagi.')`, site, site, site)
}

describe('the period', () => {
  it('is a calendar month on the clock of the time zone', () => {
    expect(monthPeriod('2026-11', ZONE)).toEqual({ start: Date.UTC(2026, 9, 31, 17), end: Date.UTC(2026, 10, 30, 17), fromDay: '2026-11-01', toDay: '2026-12-01', label: 'November 2026' })
    expect(monthPeriod('2026-12', 'UTC')).toMatchObject({ end: Date.UTC(2027, 0, 1), toDay: '2027-01-01', label: 'Desember 2026' })
    expect(parseReportInput({ client: 1, month: '2026-13', time_zone: ZONE })).toBeNull()
    expect(parseReportInput({ client: 1, month: '2026-11', time_zone: 'Bulan/Mars' })).toBeNull()
    expect(parseReportInput({ client: 1, month: '2026-11', time_zone: ZONE })).toEqual({ client: 1, month: '2026-11', time_zone: ZONE, note: '' })
  })
})

describe('reports (TC-34)', () => {
  it('counts the data of its month for its client\'s sites only, and does not change later', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const sekar = await client(cookie, 'CV Batik Sekar', 'pemilik@batiksekar.my.id')
    const lain = await client(cookie, 'Klien Lain')
    const site = await siteOf(cookie, 'Toko Batik', 'toko.example.com', sekar.id)
    const other = await siteOf(cookie, 'Lain', 'lain.example.com', lain.id)
    await seed(site, other)

    const response = await create(cookie, { ...NOVEMBER, client: sekar.id })
    expect(response.status).toBe(201)
    const made = await response.json<ReportSummary>()
    expect(made).toMatchObject({ client_name: 'CV Batik Sekar', period_label: 'November 2026', period_start: '2026-10-31T17:00:00.000Z', period_end: '2026-11-30T17:00:00.000Z', status: 'active', sites: 1 })
    expect(Date.parse(made.expires_at) - Date.parse(made.created_at)).toBe(90 * 86_400_000)

    const data = await stored(made.id)
    expect(data.sites).toEqual([{
      name: 'Toko Batik', url: 'https://toko.example.com',
      updates: { plugin: 1, theme: 1, translation: 0, core: 0, connector: 0 },
      uptime: (574 / 576) * 100, checks: 576, incidents: 2, downtime_min: 40, fixed: 1, backups: { done: 0, last_at: null },
      performance: { mobile: { at: '2026-11-20T00:00:00.000Z', score: 71, fcp_ms: 1000, lcp_ms: 2500, tbt_ms: 100, cls: 0.01, si_ms: 3000 }, desktop: null },
    }])
    expect(data.totals).toEqual({ updates: 2, fixed: 1, incidents: 2, downtime_min: 40, uptime: (574 / 576) * 100, backups: 0 })
    expect(data.updates.map(u => [u.kind, u.target])).toEqual([['plugin', 'Yoast SEO 2 → 3'], ['theme', 'Astra 4.1 → 4.2']])
    expect(data.fixed).toEqual([{ at: '2026-11-02T00:00:00.000Z', site: 'Toko Batik', name: 'Yoast SEO', title: 'XSS di Yoast' }])
    expect(data.incident_list.map(i => i.problem)).toEqual(['menjawab HTTP 502', 'waktu habis'])

    // Later data, and a changed client and site, leave the report as it was.
    await update(site, '2026-11-20T03:00:00.000Z', 'Elementor 3 → 4')
    await raw("UPDATE mon_daily SET failures = 288 WHERE site_id = ? AND day = '2026-11-06'", site)
    await call(`/api/clients/${sekar.id}`, { method: 'PUT', cookie, body: { name: 'Nama Baru' } })
    expect(await stored(made.id)).toEqual(data)
    const html = await (await page(made.token)).text()
    expect(html).toContain('CV Batik Sekar')
    expect(html).toContain('November 2026')
    expect(html).toContain('Bulan ini kami merapikan plugin.')
    expect(html).toContain('Yoast SEO 2 → 3')
    expect(html).not.toContain('Elementor')
    expect(html).not.toContain('Jetpack')
  })

  it('answers 404 for a link that is unknown, revoked, expired, or deleted', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const sekar = await client(cookie, 'Sekar')
    await siteOf(cookie, 'Toko', 'toko.example.com', sekar.id)
    const first = await (await create(cookie, { ...NOVEMBER, client: sekar.id })).json<ReportSummary>()
    const second = await (await create(cookie, { ...NOVEMBER, client: sekar.id })).json<ReportSummary>()
    const third = await (await create(cookie, { ...NOVEMBER, client: sekar.id })).json<ReportSummary>()
    expect(new Set([first.token, second.token, third.token]).size).toBe(3)
    const open = await page(first.token)
    expect(open.status).toBe(200)
    expect(open.headers.get('cache-control')).toBe('no-store')
    expect(open.headers.get('x-robots-tag')).toContain('noindex')

    // A link emailed before the page moved from /laporan/ still lands on it.
    const old = await call(`/laporan/${first.token}`)
    expect(old.status).toBe(301)
    expect(old.headers.get('location')).toBe(`/reports/${first.token}`)

    expect((await page('x'.repeat(43))).status).toBe(404)
    expect((await page('pendek')).status).toBe(404)

    const revoked = await (await call(`/api/reports/${first.id}/revoke`, { method: 'POST', cookie })).json<ReportSummary>()
    expect(revoked.status).toBe('revoked')
    expect((await page(first.token)).status).toBe(404)

    await raw('UPDATE rep_reports SET expires_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), second.id)
    expect((await report(cookie, second.id)).status).toBe('expired')
    expect((await page(second.token)).status).toBe(404)

    expect((await call(`/api/reports/${third.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await page(third.token)).status).toBe(404)
    // Deleting the client keeps its reports.
    await call(`/api/clients/${sekar.id}`, { method: 'DELETE', cookie })
    expect((await (await call('/api/reports', { cookie })).json<ReportSummary[]>()).map(r => [r.id, r.client_name, r.client_id]))
      .toEqual([[second.id, 'Sekar', null], [first.id, 'Sekar', null]])
  })

  it('refuses a month not begun, a client without sites, and a member', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const sekar = await client(cookie, 'Sekar')
    const empty = await create(cookie, { ...NOVEMBER, client: sekar.id })
    expect(empty.status).toBe(400)
    expect(await empty.json()).toEqual({ error: REPORT_MESSAGES.noSites })
    await siteOf(cookie, 'Toko', 'toko.example.com', sekar.id)
    const future = new Date(Date.now() + 40 * 86_400_000)
    const ahead = await create(cookie, { ...NOVEMBER, client: sekar.id, month: `${future.getUTCFullYear()}-${String(future.getUTCMonth() + 1).padStart(2, '0')}` })
    expect(ahead.status).toBe(400)
    expect((await create(cookie, { ...NOVEMBER, client: 999 })).status).toBe(404)
    expect((await create(cookie, { ...NOVEMBER, client: sekar.id, note: 'x'.repeat(5001) })).status).toBe(400)

    const made = await (await create(cookie, { ...NOVEMBER, client: sekar.id })).json<ReportSummary>()
    const other = await member(cookie)
    expect(await (await call('/api/reports', { cookie: other })).json()).toEqual([])
    expect((await create(other, { ...NOVEMBER, client: sekar.id })).status).toBe(404)
    expect((await call(`/api/reports/${made.id}`, { cookie: other })).status).toBe(404)
    expect((await call(`/api/reports/${made.id}/revoke`, { method: 'POST', cookie: other })).status).toBe(404)
    expect((await call(`/api/reports/${made.id}/email`, { method: 'POST', cookie: other })).status).toBe(404)
    expect((await call(`/api/reports/${made.id}`, { method: 'DELETE', cookie: other })).status).toBe(404)
    expect((await page(made.token)).status).toBe(200)
  })

  it('emails the link to the client once SMTP is set, and says why it cannot otherwise', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const sekar = await client(cookie, 'Sekar')
    await siteOf(cookie, 'Toko', 'toko.example.com', sekar.id)
    const made = await (await create(cookie, { ...NOVEMBER, client: sekar.id })).json<ReportSummary>()
    const send = () => call(`/api/reports/${made.id}/email`, { method: 'POST', cookie })

    const noEmail = await send()
    expect(noEmail.status).toBe(400)
    expect(await noEmail.json()).toEqual({ error: REPORT_MESSAGES.noEmail })
    // The client's current email is used, though the report was made before it was set.
    await call(`/api/clients/${sekar.id}`, { method: 'PUT', cookie, body: { name: 'Sekar', email: 'pemilik@sekar.id' } })
    expect(await (await send()).json()).toEqual({ error: REPORT_MESSAGES.noMail })

    await runInDurableObject(main(), async (_, state) => {
      const sql = state.storage.sql
      for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kantor.id', 'mail.fromAddress': 'noreply@kantor.id', 'mail.username': 'noreply@kantor.id' })) putSetting(sql, key, value, null)
      putSetting(sql, 'mail.password', await encryptSecret(env.SETTINGS_KEY, 'mail.password', 'rahasia'), null)
    })
    const sent = await send()
    expect(sent.status).toBe(200)
    expect((await sent.json<ReportSummary>()).emailed_at).not.toBeNull()
    const [mail] = await raw<{ to_address: string; subject: string; text_body: string; ref: string }>('SELECT to_address, subject, text_body, ref FROM mail_outbox')
    expect(mail).toMatchObject({ to_address: 'pemilik@sekar.id', subject: 'Laporan perawatan situs November 2026', ref: `reports:${made.id}` })
    expect(mail!.text_body).toContain(`/reports/${made.token}`)

    await call(`/api/reports/${made.id}/revoke`, { method: 'POST', cookie })
    expect(await (await send()).json()).toEqual({ error: REPORT_MESSAGES.revoked })
  })
})
