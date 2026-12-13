import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { addDays, dayOf, DAY_MS, dayStart, DIMENSIONS, isDay, OTHER, type Link } from './contract'
import { browserOf, countable, deviceOf, referrerOf, visitorHash, type Visit } from './visit'
import { dropOldVisits, KEEP_RAW_DAYS, nextRun, recordVisit, rollupDay, TOP_VALUES } from './visits'

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1'
const PEOPLE: [string, string, string][] = [
  [ANDROID, 'Android', 'Chrome'],
  [IPHONE, 'iPhone', 'Safari'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 341.0.0.0 (iPhone14,5; iOS 17_5; id_ID)', 'iPhone', 'Instagram'],
  ['Mozilla/5.0 (Linux; Android 13; M2101K7BG Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/476.0.0.0;]', 'Android', 'Facebook'],
  ['Mozilla/5.0 (Linux; Android 12; CPH2059; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 trill_350003 BytedanceWebview/d8a21c6', 'Android', 'TikTok'],
  ['Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36', 'Android', 'Chrome'],
  ['Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36', 'Android', 'Samsung Internet'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36 Edg/129.0', 'Windows', 'Edge'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:130.0) Gecko/20100101 Firefox/130.0', 'Mac', 'Firefox'],
  ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36', 'Linux', 'Chrome'],
]
const BOTS = ['WhatsApp/2.23.20.0', 'WhatsApp/2.24.1.6 A', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'TelegramBot (like TwitterBot)', 'Twitterbot/1.0',
  'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'LinkedInBot/1.0 (compatible; Mozilla/5.0)',
  'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (compatible; bingbot/2.0)', 'curl/8.4.0', 'python-requests/2.32', '']

const visit = (patch: Partial<Visit> = {}): Visit => ({ qr: false, visitor: 'a', country: 'ID', city: 'Bandung', device: 'Android', browser: 'Chrome', referrer: '', ...patch })
const object = () => env.DB.get(env.DB.idFromName('main'))
const inside = <T>(run: (storage: DurableObjectStorage) => T | Promise<T>) => runInDurableObject(object(), (_, state) => run(state.storage))
const rows = (storage: DurableObjectStorage, table: string) => storage.sql.exec(`SELECT * FROM pintaslink_${table}`).toArray()
const NOON = dayStart('2026-03-10', 'Asia/Jakarta') + DAY_MS / 2

async function newLink(code = 'promo') {
  const { cookie } = await bootstrapAdmin()
  const link = await (await call('/api/pintaslink/links', { method: 'POST', cookie, body: { destination: 'https://example.org/', code } })).json<Link>()
  return { cookie, link }
}
/** Opens a link and waits until the visit is counted or clearly will not be. */
async function open(path: string, headers: Record<string, string> = {}, method = 'GET') {
  const response = await call(path, { method, headers: { 'User-Agent': ANDROID, ...headers } })
  expect(response.status).toBe(302)
  await new Promise(resolve => setTimeout(resolve, 30))
}

describe('reading a request', () => {
  it.each(PEOPLE)('knows %s', (agent, device, browser) => {
    expect([countable('GET', new Headers({ 'User-Agent': agent })), deviceOf(agent), browserOf(agent)]).toEqual([true, device, browser])
  })
  it.each(BOTS)('does not count %s', agent => { expect(countable('GET', new Headers({ 'User-Agent': agent }))).toBe(false) })

  it('does not count HEAD or prefetches', () => {
    expect(countable('HEAD', new Headers({ 'User-Agent': ANDROID }))).toBe(false)
    expect(countable('GET', new Headers({ 'User-Agent': ANDROID, 'Sec-Purpose': 'prefetch;prerender' }))).toBe(false)
    expect(countable('GET', new Headers({ 'User-Agent': ANDROID, Purpose: 'prefetch' }))).toBe(false)
  })

  it('keeps only the host of the referrer', () => {
    expect(referrerOf('https://www.instagram.com/p/rahasia?x=1', 'go.test')).toBe('instagram.com')
    expect(referrerOf('android-app://com.google.android.gm/', 'go.test')).toBe('com.google.android.gm')
    expect(['https://go.test/x', 'bukan url', null].map(value => referrerOf(value, 'go.test'))).toEqual(['', '', ''])
  })

  it('hashes a visitor differently per day and link', async () => {
    const hash = (day: string, link: number, ip: string) => visitorHash('secret', day, link, ip, ANDROID)
    const base = await hash('2026-03-10', 1, '1.2.3.4')
    expect(base).toMatch(/^[0-9a-f]{16}$/)
    expect(await hash('2026-03-10', 1, '1.2.3.4')).toBe(base)
    const others = await Promise.all([hash('2026-03-11', 1, '1.2.3.4'), hash('2026-03-10', 2, '1.2.3.4'), hash('2026-03-10', 1, '1.2.3.5'), visitorHash('other', '2026-03-10', 1, '1.2.3.4', ANDROID)])
    expect(new Set([base, ...others]).size).toBe(5)
  })

  it('works out days per time zone', () => {
    const at = Date.parse('2026-03-10T16:30:00Z')
    expect([dayOf(at, 'Asia/Jakarta'), dayOf(at, 'Asia/Makassar')]).toEqual(['2026-03-10', '2026-03-11'])
    expect(dayStart('2026-03-11', 'Asia/Jakarta')).toBe(Date.parse('2026-03-10T17:00:00Z'))
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(['2026-02-28', '2026-02-30', '2026-2-1', null].map(isDay)).toEqual([true, false, false, false])
    expect(nextRun(at, 'Asia/Jakarta')).toBe(Date.parse('2026-03-10T17:05:00Z'))
  })
})

describe('recording', () => {
  it('counts clicks and scans apart, and stores no address or user agent', async () => {
    await newLink()
    await open('/promo', { 'CF-Connecting-IP': '203.0.113.77', Referer: 'https://www.instagram.com/p/rahasia' })
    await open('/promo?q', { 'CF-Connecting-IP': '203.0.113.77', 'User-Agent': IPHONE })
    await open('/promo', {}, 'HEAD')
    await open('/promo', { 'User-Agent': 'WhatsApp/2.23.20.0' })
    await inside(async storage => {
      expect(rows(storage, 'daily')).toEqual([expect.objectContaining({ clicks: 1, scans: 1 })])
      const visits = rows(storage, 'visits')
      expect(visits).toEqual([expect.objectContaining({ qr: 0, device: 'Android', referrer: 'instagram.com' }), expect.objectContaining({ qr: 1, device: 'iPhone' })])
      const stored = JSON.stringify(visits)
      for (const secret of ['203.0.113.77', 'Mozilla', 'SM-A546E', 'rahasia']) expect(stored).not.toContain(secret)
      expect(await storage.getAlarm()).toBe(nextRun(Date.now(), 'Asia/Jakarta'))
    })
  })

  it('writes two rows per visit', async () => {
    const { link } = await newLink()
    await inside(storage => {
      expect(recordVisit(storage, link.id, visit(), NOON)).toBe(2)
      expect(recordVisit(storage, link.id, visit({ qr: true }), NOON)).toBe(2)
      expect(recordVisit(storage, 999, visit(), NOON)).toBe(0)
    })
  })

  it('redirects even when recording fails', async () => {
    await newLink()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await inside(storage => { storage.sql.exec('ALTER TABLE pintaslink_visits RENAME TO broken') })
    await open('/promo')
    expect(log).toHaveBeenCalledWith('pintaslink: visit not recorded', expect.anything())
    await inside(storage => { storage.sql.exec('ALTER TABLE broken RENAME TO pintaslink_visits') })
    log.mockRestore()
  })

  it('forgets the statistics of a deleted link', async () => {
    const { cookie, link } = await newLink()
    await inside(storage => {
      recordVisit(storage, link.id, visit(), NOON)
      rollupDay(storage, NOON + DAY_MS)
      recordVisit(storage, link.id, visit(), NOON + DAY_MS)
    })
    await call(`/api/pintaslink/links/${link.id}`, { method: 'DELETE', cookie })
    await inside(storage => { for (const table of ['visits', 'daily', 'breakdown']) expect(rows(storage, table), table).toEqual([]) })
  })
})

describe('closing days', () => {
  it('sums up each finished day once, however many were missed', async () => {
    const { link } = await newLink()
    await inside(storage => {
      for (const [days, visitor, device] of [[0, 'a', 'Android'], [0, 'a', 'Android'], [0, 'b', 'iPhone'], [1, 'c', 'Android'], [3, 'd', 'Mac']] as const) recordVisit(storage, link.id, visit({ visitor, device }), NOON + days * DAY_MS)
      const now = NOON + 3 * DAY_MS
      expect([rollupDay(storage, now), rollupDay(storage, now), rollupDay(storage, now), rollupDay(storage, now)]).toEqual([true, true, false, false])
      expect(rows(storage, 'daily').map(({ day, clicks, visitors }) => [day, clicks, visitors])).toEqual([['2026-03-10', 3, 2], ['2026-03-11', 1, 1], ['2026-03-13', 1, 0]])
      const devices = storage.sql.exec(`SELECT day, value, visits FROM pintaslink_breakdown WHERE dimension = 'device' ORDER BY day, value`).toArray()
      expect(devices).toEqual([{ day: '2026-03-10', value: 'Android', visits: 2 }, { day: '2026-03-10', value: 'iPhone', visits: 1 }, { day: '2026-03-11', value: 'Android', visits: 1 }])
      expect(new Set(rows(storage, 'breakdown').map(row => row.dimension))).toEqual(new Set(DIMENSIONS))
    })
  })

  it('keeps the top values and sums the rest', async () => {
    const { link } = await newLink()
    await inside(storage => {
      for (let i = 0; i < TOP_VALUES + 3; i++) for (let n = i < 2 ? 2 : 1; n > 0; n--) recordVisit(storage, link.id, visit({ city: `Kota ${String(i).padStart(2, '0')}` }), NOON)
      rollupDay(storage, NOON + DAY_MS)
      const cities = storage.sql.exec<{ value: string; visits: number }>(`SELECT value, visits FROM pintaslink_breakdown WHERE dimension = 'city'`).toArray()
      expect(cities).toHaveLength(TOP_VALUES + 1)
      expect(cities.find(city => city.value === OTHER)?.visits).toBe(3)
      expect(cities.reduce((sum, city) => sum + city.visits, 0)).toBe(TOP_VALUES + 5)
    })
  })

  it('never adds to a closed day', async () => {
    const { link } = await newLink()
    await inside(storage => {
      recordVisit(storage, link.id, visit(), NOON)
      rollupDay(storage, NOON + DAY_MS)
      recordVisit(storage, link.id, visit(), NOON) // the clock or the time zone went back
      expect(rows(storage, 'daily').map(({ day, clicks }) => [day, clicks])).toEqual([['2026-03-10', 1], ['2026-03-11', 1]])
    })
  })

  it('drops raw visits after a week, only when summed up', async () => {
    const { link } = await newLink()
    await inside(storage => {
      recordVisit(storage, link.id, visit(), NOON)
      const later = NOON + (KEEP_RAW_DAYS + 1) * DAY_MS
      dropOldVisits(storage.sql, later)
      expect(rows(storage, 'visits')).toHaveLength(1)
      rollupDay(storage, later)
      dropOldVisits(storage.sql, NOON + KEEP_RAW_DAYS * DAY_MS)
      expect(rows(storage, 'visits')).toHaveLength(1)
      dropOldVisits(storage.sql, later)
      expect(rows(storage, 'visits')).toEqual([])
      expect(rows(storage, 'daily')).toHaveLength(1)
      // Ids go on from the last one summed up, so a visit after the cleanup is still found.
      recordVisit(storage, link.id, visit(), later)
      expect(rollupDay(storage, later + DAY_MS)).toBe(true)
    })
  })

  it('runs from the alarm, sets the next one, and starts again after a restore lost it', async () => {
    const { link } = await newLink()
    const yesterday = Date.now() - DAY_MS
    await inside(async storage => { recordVisit(storage, link.id, visit(), yesterday); await storage.setAlarm(Date.now() + 60_000) })
    expect(await runDurableObjectAlarm(object())).toBe(true)
    await inside(async storage => {
      expect(rows(storage, 'breakdown')).toHaveLength(DIMENSIONS.length)
      expect(await storage.getAlarm()).toBe(nextRun(Date.now(), 'Asia/Jakarta'))
      await storage.deleteAlarm()
    })
    await database(env).pintaslinkRecordVisit(link.id, visit())
    await inside(async storage => { expect(await storage.getAlarm()).toBe(nextRun(Date.now(), 'Asia/Jakarta')) })
  })
})
