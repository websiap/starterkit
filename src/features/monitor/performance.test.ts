// Performance (SPEC section 11, TC-35): PageSpeed on demand and weekly, with the admin's own API key, which is never
// returned. Google is the fake of sites/test-helpers.ts (`pagespeedApi`).
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { addSite, connect, fakeSite, main, member, pagespeedAnswer, pagespeedApi, raw } from '@/features/sites/test-helpers'
import { parsePagespeed, PERF_MESSAGES, type MonitorPanel, type PerformancePanel } from './contract'
import { PERF_LIMITS } from './pagespeed'

afterEach(() => { vi.restoreAllMocks() })

const KEY = 'AIzaTestKey_0123456789-abcdefghij'
async function connected(cookie: string) {
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  return ticket.site.id
}
const saveKey = (cookie: string, key = KEY) => call('/api/admin/settings/pagespeed', { method: 'PUT', cookie, body: { changes: { 'monitor.pagespeedKey': key } } })
const runNow = (cookie: string, id: number) => call(`/api/sites/${id}/performance`, { method: 'POST', cookie })
const weekly = (cookie: string, id: number, on: unknown) => call(`/api/sites/${id}/performance`, { method: 'PUT', cookie, body: { weekly: on } })
const panel = async (cookie: string, id: number) => (await call(`/api/sites/${id}/monitor`, { cookie })).json<MonitorPanel>()
const runs = (id: number) => raw<{ strategy: string; score: number | null; error: string | null }>('SELECT strategy, score, error FROM mon_performance WHERE site_id = ? ORDER BY id', id)
async function alarm() {
  await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
  await runDurableObjectAlarm(main())
}

describe('PageSpeed answers', () => {
  it('reads the score and the main lab metrics', () => {
    expect(parsePagespeed(pagespeedAnswer(0.874))).toEqual({ score: 87, fcp_ms: 1200, lcp_ms: 2400, tbt_ms: 150, cls: 0.012, si_ms: 3100 })
    expect(parsePagespeed({ lighthouseResult: { categories: { performance: { score: null } } } })).toBeNull()
    expect(parsePagespeed(null)).toBeNull()
    expect(parsePagespeed({ lighthouseResult: { categories: { performance: { score: 1 } }, audits: {} } })).toMatchObject({ score: 100, lcp_ms: null, cls: null })
  })
})

describe('performance (TC-35)', () => {
  it('says to fill in the API key when there is none, and never returns a saved key', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await connected(cookie)
    const response = await runNow(cookie, id)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: PERF_MESSAGES.noKey })
    expect(pagespeedApi.requests).toEqual([])
    expect((await panel(cookie, id)).performance).toEqual({ weekly: false, next_at: null, key_set: false, mobile: null, desktop: null })

    expect((await saveKey(cookie)).status).toBe(200)
    const done = await runNow(cookie, id)
    expect(done.status).toBe(200)
    const result = await done.json<PerformancePanel>()
    expect(result).toMatchObject({ key_set: true, mobile: { strategy: 'mobile', score: 87, lcp_ms: 2400, error: null }, desktop: { strategy: 'desktop', score: 87 } })
    // Both strategies were asked for the site's address, with the key.
    expect(pagespeedApi.requests.map(url => [url.searchParams.get('strategy'), url.searchParams.get('url'), url.searchParams.get('key')]).sort())
      .toEqual([['desktop', 'https://wp.example.com', KEY], ['mobile', 'https://wp.example.com', KEY]])

    // The key is in no answer: settings, the panel, or the run.
    const settings = await (await call('/api/admin/settings', { cookie })).text()
    expect(settings).toContain('monitor.pagespeedKey')
    for (const text of [settings, JSON.stringify(result), JSON.stringify(await panel(cookie, id))]) expect(text).not.toContain(KEY)
    expect(JSON.stringify(await raw('SELECT * FROM mon_performance'))).not.toContain(KEY)
  })

  it('stores what Google refuses, in words and without the key', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await connected(cookie)
    await saveKey(cookie)
    pagespeedApi.answer = () => Response.json({ error: { code: 400, message: `API key not valid: ${KEY}`, status: 'INVALID_ARGUMENT' } }, { status: 400 })
    const result = await (await runNow(cookie, id)).json<PerformancePanel>()
    expect(result.mobile).toMatchObject({ score: null, error: PERF_MESSAGES.keyRejected })
    pagespeedApi.answer = () => Response.json({ error: { code: 500, message: `Lighthouse returned error: FAILED_DOCUMENT_REQUEST (key ${KEY})` } }, { status: 500 })
    const second = await (await runNow(cookie, id)).json<PerformancePanel>()
    expect(second.desktop?.error).toBe('PageSpeed gagal memeriksa situs: Lighthouse returned error: FAILED_DOCUMENT_REQUEST (key …)')
    pagespeedApi.answer = () => new Response('slow down', { status: 429 })
    expect((await (await runNow(cookie, id)).json<PerformancePanel>()).mobile?.error).toBe(PERF_MESSAGES.quota)
    expect(JSON.stringify(await runs(id))).not.toContain(KEY)
  })

  it('checks a site weekly once its switch is on, and moves the next check a week', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await connected(cookie)
    await saveKey(cookie)
    const on = await weekly(cookie, id, true)
    const switched = await on.json<PerformancePanel>()
    expect(switched.weekly).toBe(true)
    const first = Date.parse(switched.next_at!)
    expect(first).toBeGreaterThan(Date.now())
    expect(first).toBeLessThanOrEqual(Date.now() + PERF_LIMITS.weekMs + 60_000)

    // Not due yet: nothing is asked.
    await alarm()
    expect(pagespeedApi.requests).toEqual([])
    const due = new Date(Date.now() - 60_000).toISOString()
    await raw('UPDATE mon_checks SET perf_at = ? WHERE site_id = ?', due, id)
    await alarm()
    expect((await runs(id)).map(run => run.strategy).sort()).toEqual(['desktop', 'mobile'])
    const [{ perf_at }] = await raw<{ perf_at: string }>('SELECT perf_at FROM mon_checks WHERE site_id = ?', id)
    expect(Date.parse(perf_at)).toBe(Date.parse(due) + PERF_LIMITS.weekMs)
    // A second alarm does not ask again.
    await alarm()
    expect(await runs(id)).toHaveLength(2)

    // Off: no time any more, and no check.
    expect((await (await weekly(cookie, id, false)).json<PerformancePanel>())).toMatchObject({ weekly: false, next_at: null })
    expect((await weekly(cookie, id, 'ya')).status).toBe(400)
  })

  it('waits a day, without asking, while there is no key', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await connected(cookie)
    await weekly(cookie, id, true)
    await raw('UPDATE mon_checks SET perf_at = ? WHERE site_id = ?', new Date(Date.now() - 60_000).toISOString(), id)
    await alarm()
    expect(pagespeedApi.requests).toEqual([])
    const [{ perf_at }] = await raw<{ perf_at: string }>('SELECT perf_at FROM mon_checks WHERE site_id = ?', id)
    expect(Date.parse(perf_at)).toBeGreaterThan(Date.now() + 23 * 3_600_000)
  })

  it('answers a member as if the site did not exist', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await connected(cookie)
    await saveKey(cookie)
    const other = await member(cookie)
    expect((await runNow(other, id)).status).toBe(404)
    expect((await weekly(other, id, true)).status).toBe(404)
    expect(pagespeedApi.requests).toEqual([])
  })
})
