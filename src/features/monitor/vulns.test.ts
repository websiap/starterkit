// Vulnerabilities (SPEC section 9, TC-23): versions compared with WPVulnerability's ranges, answers kept a day, the
// Kerentanan page, and the "new vulnerability" alert. WPVulnerability is the fake of sites/test-helpers.ts (`vulnDb`).
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { addSite, connect, fakeSite, main, raw, retry, STATE, vulnDb } from '@/features/sites/test-helpers'
import { compareVersions } from '@/features/sites/contract'
import { affects, fixedIn, parseVulnAnswer, type VulnOverview } from './contract'
import { VULN_LIMITS } from './vulns'

afterEach(() => { vi.restoreAllMocks() })

/** A WPVulnerability plugin answer with one vulnerability per range. */
function answer(name: string | null, ranges: { id: string; max: string; op?: string; min?: string; severity?: string; unfixed?: string }[]) {
  return {
    error: 0, message: null, updated: 0,
    data: {
      name, plugin: 'x', vulnerability: ranges.length ? ranges.map(r => ({
        uuid: r.id, name: `${name} < ${r.max}`, description: null,
        operator: { min_version: r.min ?? null, min_operator: r.min ? 'ge' : null, max_version: r.max, max_operator: r.op ?? 'lt', unfixed: r.unfixed ?? '0', closed: '0' },
        source: [{ id: `CVE-2026-${r.id}`, name: `CVE-2026-${r.id}`, link: `https://www.cve.org/CVERecord?id=CVE-2026-${r.id}`, description: '', date: '2026-01-01' },
          { id: 'w', name: `${name} &lt; ${r.max} - Cross-Site Scripting`, link: 'https://wpscan.com/vulnerability/w', description: '', date: '2026-01-01' }],
        impact: { cvss3: { score: '7.5', severity: r.severity ?? 'high' } },
      })) : null,
    },
  }
}

/** Every due lookup, as the alarm would make them (more alarms when there are many). */
async function lookUpAll() {
  await raw("UPDATE mon_vulns SET next_at = '2000-01-01T00:00:00.000Z' WHERE fetched_at IS NULL OR next_at <= ?", new Date().toISOString())
  for (let i = 0; i < 5; i++) {
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    if (!(await raw("SELECT 1 FROM mon_vulns WHERE next_at <= ?", new Date().toISOString())).length) return
  }
}
const overview = async (cookie: string) => (await call('/api/vulns', { cookie })).json<VulnOverview>()

describe('versions (TC-23)', () => {
  it('compares WordPress versions', () => {
    expect(compareVersions('5.3.2', '5.3.10')).toBeLessThan(0)
    expect(compareVersions('6.8.13.1', '6.8.13')).toBeGreaterThan(0)
    expect(compareVersions('1.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0-beta2', '1.0')).toBeLessThan(0)
    expect(compareVersions('1.0-rc1', '1.0-beta3')).toBeGreaterThan(0)
    expect(compareVersions('2.0', '10.0')).toBeLessThan(0)
  })

  it('places a version inside or outside a range', () => {
    const below = { min: null, min_op: null, max: '5.3.2', max_op: 'lt' } as const
    expect([affects(below, '5.3.1'), affects(below, '5.3.2'), affects(below, '5.4')]).toEqual([true, false, false])
    const through = { min: '2.0', min_op: 'ge', max: '2.4', max_op: 'le' } as const
    expect([affects(through, '1.9'), affects(through, '2.0'), affects(through, '2.4'), affects(through, '2.4.1')]).toEqual([false, true, true, false])
    const above = { min: '3.0', min_op: 'gt', max: null, max_op: null } as const
    expect([affects(above, '3.0'), affects(above, '3.0.1')]).toEqual([false, true])
    expect(fixedIn({ max: '5.3.2', max_op: 'lt', unfixed: false })).toBe('5.3.2')
    expect(fixedIn({ max: '2.4', max_op: 'le', unfixed: false })).toBeNull()
    expect(fixedIn({ max: '5.3.2', max_op: 'lt', unfixed: true })).toBeNull()
  })

  it('reads an answer, an unknown component, and a core answer', () => {
    const plugin = parseVulnAnswer('plugin', answer('Yoast SEO', [{ id: '1', max: '27.2' }]))!
    expect(plugin).toMatchObject({ known: true, vulns: [{ id: '1', title: 'Yoast SEO < 27.2 - Cross-Site Scripting', max: '27.2', max_op: 'lt', severity: 'high', score: 7.5, cve: ['CVE-2026-1'] }] })
    expect(parseVulnAnswer('plugin', answer(null, []))).toEqual({ known: false, vulns: [] })
    expect(parseVulnAnswer('plugin', answer('Akismet', []))).toEqual({ known: true, vulns: [] })
    expect(parseVulnAnswer('core', { error: 0, data: { core: '7.2', link: null, vulnerability: null } })).toEqual({ known: true, vulns: [] })
    expect(parseVulnAnswer('plugin', { error: 1, data: null })).toBeNull()
  })
})

describe('the Kerentanan page (TC-23)', () => {
  it('lists affected sites only, with the fixing version, and unknown components as "Tidak ada data"', { timeout: 30_000 }, async () => {
    const site = fakeSite()
    vulnDb.answers.set('plugin/wordpress-seo', answer('Yoast SEO', [{ id: '1', max: '27.2', severity: 'critical' }, { id: '2', max: '26.0' }]))
    vulnDb.answers.set('plugin/akismet', answer('Akismet', []))
    vulnDb.answers.set('theme/astra', answer('Astra', [{ id: '3', max: '4.12.0' }]))
    const { cookie } = await bootstrapAdmin()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    expect((await overview(cookie)).pending).toBe(4)
    await lookUpAll()
    expect(vulnDb.lookups.sort()).toEqual(['core/7.2', 'plugin/akismet', 'plugin/wordpress-seo', 'theme/astra'])

    const page = await overview(cookie)
    // Yoast 27.1 is below 27.2 (affected) but not below 26.0; Astra 4.12.0 is the fixed version itself.
    expect(page.components).toMatchObject([{ kind: 'plugin', slug: 'wordpress-seo', name: 'Yoast SEO', severity: 'critical',
      vulns: [{ id: '1', fixed: '27.2' }], sites: [{ id: ticket.site.id, version: '27.1', update: '27.3', file: 'wordpress-seo/wp-seo.php', active: true }] }])
    expect(page.unknown).toEqual([])
    expect(page.pending).toBe(0)

    // A plugin switched off on the site shows as inactive once the site is read again.
    await raw("UPDATE mon_components SET active = 0 WHERE slug = 'wordpress-seo'")
    expect((await overview(cookie)).components[0]!.sites[0]!.active).toBe(false)

    vulnDb.answers.delete('plugin/akismet')
    await raw("UPDATE mon_vulns SET next_at = '2000-01-01T00:00:00.000Z' WHERE slug = 'akismet'")
    await lookUpAll()
    expect((await overview(cookie)).unknown).toEqual([{ kind: 'plugin', slug: 'akismet', name: 'Akismet Anti-spam', sites: 1 }])
  })

  it('drops a finding once the site runs a fixed version', { timeout: 30_000 }, async () => {
    const site = fakeSite()
    vulnDb.answers.set('plugin/wordpress-seo', answer('Yoast SEO', [{ id: '1', max: '27.2' }]))
    const { cookie } = await bootstrapAdmin()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    await lookUpAll()
    expect((await overview(cookie)).components).toHaveLength(1)
    site.state = { ...STATE, plugins: STATE.plugins.map(p => p.slug === 'wordpress-seo' ? { ...p, version: '27.3', update: null, package: null } : p) }
    await retry(cookie, ticket.site.id)
    expect((await overview(cookie)).components).toEqual([])
    // Kept as fixed, for the client reports (SPEC section 11), with the name and title it had.
    expect(await raw('SELECT site_id, kind, slug, name, vuln_id, title FROM mon_fixed')).toEqual([
      { site_id: ticket.site.id, kind: 'plugin', slug: 'wordpress-seo', name: 'Yoast SEO', vuln_id: '1', title: 'Yoast SEO < 27.2 - Cross-Site Scripting' },
    ])
  })

  it('asks WPVulnerability once per component and day, whatever the number of sites', { timeout: 30_000 }, async () => {
    const one = fakeSite('a.example.com')
    const two = fakeSite('b.example.com')
    const { cookie } = await bootstrapAdmin()
    await connect(one, await addSite(cookie, 'A'), 'a.example.com')
    await connect(two, await addSite(cookie, 'B'), 'b.example.com')
    await lookUpAll()
    expect(vulnDb.lookups).toHaveLength(4)
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    expect(vulnDb.lookups).toHaveLength(4)
    const [{ next }] = await raw<{ next: string }>("SELECT min(next_at) AS next FROM mon_vulns")
    expect(Date.parse(next)).toBeGreaterThan(Date.now() + VULN_LIMITS.refreshMs - 120_000)
  })

  it('refuses members', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/vulns', { cookie: await accountSession(cookie, 'alice') })).status).toBe(404)
  })
})

describe('the "new vulnerability" alert', () => {
  it('stays quiet on the first lookup and alerts once when a later answer adds one', { timeout: 30_000 }, async () => {
    const site = fakeSite()
    vulnDb.answers.set('plugin/wordpress-seo', answer('Yoast SEO', [{ id: '1', max: '27.2' }]))
    const { cookie } = await bootstrapAdmin()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    await lookUpAll()
    const alerts = () => raw<{ kind: string; text: string }>("SELECT kind, text FROM alr_log WHERE kind = 'vuln'")
    expect(await alerts()).toEqual([])

    vulnDb.answers.set('plugin/wordpress-seo', answer('Yoast SEO', [{ id: '1', max: '27.2' }, { id: '9', max: '27.3' }]))
    await raw("UPDATE mon_vulns SET next_at = '2000-01-01T00:00:00.000Z'")
    await lookUpAll()
    const [alert] = await alerts()
    expect(alert.text).toBe('🛡️ Zaduna: kerentanan baru\nYoast SEO 27.1: Yoast SEO < 27.3 - Cross-Site Scripting (diperbaiki di 27.3)\nhttps://wp.example.com')

    await raw("UPDATE mon_vulns SET next_at = '2000-01-01T00:00:00.000Z'")
    await lookUpAll()
    expect(await alerts()).toHaveLength(1)
  })

  it('keeps the last answer when a lookup fails, and tries again an hour later', { timeout: 30_000 }, async () => {
    const site = fakeSite()
    vulnDb.answers.set('plugin/wordpress-seo', answer('Yoast SEO', [{ id: '1', max: '27.2' }]))
    const { cookie } = await bootstrapAdmin()
    const ticket = await addSite(cookie)
    await connect(site, ticket)
    await lookUpAll()
    vulnDb.answers.set('plugin/wordpress-seo', { error: 1, message: 'busy', data: null })
    await raw("UPDATE mon_vulns SET next_at = '2000-01-01T00:00:00.000Z' WHERE slug = 'wordpress-seo'")
    await lookUpAll()
    const [row] = await raw<{ error: string; next_at: string }>("SELECT error, next_at FROM mon_vulns WHERE slug = 'wordpress-seo'")
    expect(row.error).toBe('Jawaban WPVulnerability tidak dikenali.')
    expect(Date.parse(row.next_at)).toBeLessThan(Date.now() + VULN_LIMITS.retryMs + 60_000)
    expect((await overview(cookie)).components).toHaveLength(1)
  })
})
