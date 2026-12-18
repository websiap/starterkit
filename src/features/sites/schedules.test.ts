// Scheduled updates (SPEC section 10, TC-28), the dashboard's side: a schedule runs once at its time, leaves out what is
// ignored, follows the stop rule of section 7, and its result is sent as one alert. Against the fake site of test-helpers.ts.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import {
  homeBrokeAfter, isMinorCore, nextRun, parseScheduleInput, parseSnapshot, SCHEDULE_GRACE_MS, scheduledUpdates, SITE_MESSAGES,
  type ActivityEntry, type Ignore, type Schedule, type ScheduleInput, type Snapshot,
} from './contract'
import { reportRuns, runSchedules } from './schedules'
import { addSite, applyUpdate, connect, drain, fakeSite, main, member, raw, retry, STATE } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const YOAST = { kind: 'plugin', file: 'wordpress-seo/wp-seo.php' } as const
const ASTRA = { kind: 'theme', file: 'astra' } as const
const HOUR = 3_600_000

async function connected(cookie: string, name: string, host: string) {
  const site = fakeSite(host)
  const ticket = await addSite(cookie, name)
  await connect(site, ticket, host)
  return { site, id: ticket.site.id }
}
const input = (over: Partial<ScheduleInput> = {}): ScheduleInput =>
  ({ name: 'Mingguan', site: null, tag: 'klien', weekday: 0, hour: 3, time_zone: 'Asia/Jakarta', plugins: true, themes: true, core: true, enabled: true, ...over })
const create = (cookie: string, body: unknown) => call('/api/schedules', { method: 'POST', cookie, body })
const change = (cookie: string, id: number, body: unknown) => call(`/api/schedules/${id}`, { method: 'PUT', cookie, body })
const schedules = async (cookie: string) => (await call('/api/schedules', { cookie })).json<Schedule[]>()
/** A schedule for a site, made through the API. */
async function scheduleFor(cookie: string, site: number, over: Partial<ScheduleInput> = {}) {
  const response = await create(cookie, input({ site, tag: null, ...over }))
  expect(response.status).toBe(201)
  return (await response.json<Schedule>()).id
}
const tagged = (cookie: string, id: number, tags: string) => call(`/api/sites/${id}`, { method: 'PATCH', cookie, body: { tags } })
/** Makes the schedule due: its time was `ago` ms ago. */
const due = (id: number, ago = 60_000) => raw('UPDATE sit_schedules SET next_run_at = ? WHERE id = ?', new Date(Date.now() - ago).toISOString(), id)
const nextAt = async (id: number) => Date.parse((await raw<{ next_run_at: string }>('SELECT next_run_at FROM sit_schedules WHERE id = ?', id))[0].next_run_at)
/** One alarm, without waiting for anything. */
async function alarm() {
  await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
  await runDurableObjectAlarm(main())
}
const alerts = () => raw<{ kind: string; site_id: number | null; site_name: string; text: string }>('SELECT kind, site_id, site_name, text FROM alr_log ORDER BY id')
const scheduleAlerts = async () => (await alerts()).filter(entry => entry.kind === 'schedule')
const batches = () => raw<{ batch_id: string; actor: string }>(`SELECT DISTINCT batch_id, json_extract(payload, '$.actor') AS actor FROM sit_jobs WHERE kind = 'update' AND batch_id IS NOT NULL`)
const log = (action: string) => raw<ActivityEntry & { site_id: number | null }>('SELECT * FROM sit_activity WHERE action = ? ORDER BY id', action)
const broken = () => new Response('Fatal error', { status: 500 })
/** What a clock in `timeZone` reads at a moment, as "Sun 03:00". */
const clock = (moment: string | number, timeZone: string) => {
  const read = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(moment)).map(part => [part.type, part.value]))
  return `${read.weekday} ${read.hour}:${read.minute}`
}

describe('the time of a run', () => {
  it('is the next time a time zone\'s clock reads that hour on that weekday', () => {
    // Sunday 03:00 in Jakarta (UTC+7) is Saturday 20:00 UTC.
    expect(nextRun(Date.UTC(2026, 11, 18, 15), 0, 3, 'Asia/Jakarta')).toBe(Date.UTC(2026, 11, 19, 20))
    // At that moment it is over: the next one is a week later. Earlier the same day it is still ahead.
    expect(nextRun(Date.UTC(2026, 11, 19, 20), 0, 3, 'Asia/Jakarta')).toBe(Date.UTC(2026, 11, 26, 20))
    expect(nextRun(Date.UTC(2026, 11, 19, 18), 0, 3, 'Asia/Jakarta')).toBe(Date.UTC(2026, 11, 19, 20))
    // The weekday is the zone's: Monday 00:00 in Jakarta is Sunday 17:00 UTC.
    expect(nextRun(Date.UTC(2026, 11, 19, 0), 1, 0, 'Asia/Jakarta')).toBe(Date.UTC(2026, 11, 20, 17))
  })

  it('follows daylight saving: a skipped hour reads the next one, a repeated hour the first', () => {
    const newYork = 'America/New_York'
    // The clocks go forward on Sunday 8 March 2026 at 02:00 (07:00 UTC): 03:00 is 07:00 UTC, and so is the hour that does not exist.
    expect(nextRun(Date.UTC(2026, 2, 7, 12), 0, 3, newYork)).toBe(Date.UTC(2026, 2, 8, 7))
    expect(nextRun(Date.UTC(2026, 2, 7, 12), 0, 2, newYork)).toBe(Date.UTC(2026, 2, 8, 7))
    expect(nextRun(Date.UTC(2026, 2, 8, 12), 0, 3, newYork)).toBe(Date.UTC(2026, 2, 15, 7))
    // They go back on Sunday 1 November at 02:00 (06:00 UTC): 01:00 happens twice, and 03:00 is then 08:00 UTC.
    expect(nextRun(Date.UTC(2026, 9, 31, 12), 0, 1, newYork)).toBe(Date.UTC(2026, 10, 1, 5))
    expect(nextRun(Date.UTC(2026, 10, 1, 12), 0, 3, newYork)).toBe(Date.UTC(2026, 10, 8, 8))
  })

  it('is only made for a time zone the runtime knows', () => {
    expect(parseScheduleInput(input({ time_zone: 'Asia/Jakarta' }))).not.toBeNull()
    expect(parseScheduleInput(input({ time_zone: 'UTC' }))).not.toBeNull()
    expect(parseScheduleInput(input({ time_zone: 'Mars/Olympus' }))).toBeNull()
    expect(parseScheduleInput(input({ time_zone: '' }))).toBeNull()
  })
})

describe('what a schedule updates', () => {
  const snapshot = (over: Record<string, unknown> = {}): Snapshot => parseSnapshot({ ...STATE, ...over })!

  it('calls a WordPress update minor when it stays on the installed branch', () => {
    expect([['6.4', '6.4.1'], ['6.4.2', '6.4.3'], ['7.2', '7.2.1']].map(([from, to]) => isMinorCore(from, to))).toEqual([true, true, true])
    expect([['6.4.3', '6.5'], ['6.9.4', '7.0'], ['7.2', '7.3'], ['', '7.3'], ['7.2', 'x']].map(([from, to]) => isMinorCore(from, to))).toEqual([false, false, false, false, false])
  })

  it('takes plugins, themes, and minor WordPress updates, in install order, never translations or the connector', () => {
    const state = snapshot({ core: '7.2.1', self_update: true, connector: '0.1.0' })
    const all = { plugins: true, themes: true, core: true }
    expect(scheduledUpdates(state, [], all).map(update => [update.kind, update.to])).toEqual([['plugin', '27.3'], ['theme', '4.12.2'], ['core', '7.2.1']])
    expect(scheduledUpdates(state, [], { plugins: true, themes: false, core: false }).map(update => update.kind)).toEqual(['plugin'])
    expect(scheduledUpdates(state, [], { plugins: false, themes: true, core: true }).map(update => update.kind)).toEqual(['theme', 'core'])
    expect(scheduledUpdates(snapshot({ core: '7.3' }), [], all).map(update => update.kind)).toEqual(['plugin', 'theme'])
  })

  it('leaves out the ignored ones, for the version they were ignored at', () => {
    const state = snapshot()
    const ignore = (kind: Ignore['kind'], file: string, version: string, scope: Ignore['scope'] = 'site'): Ignore => ({ kind, file, version, scope })
    const all = { plugins: true, themes: true, core: true }
    expect(scheduledUpdates(state, [ignore('plugin', YOAST.file, '27.3')], all).map(update => update.kind)).toEqual(['theme'])
    expect(scheduledUpdates(state, [ignore('theme', 'astra', '4.12.2', 'all')], all).map(update => update.kind)).toEqual(['plugin'])
    // An ignore of an older version does not cover a newer one.
    expect(scheduledUpdates(state, [ignore('plugin', YOAST.file, '27.2')], all).map(update => update.kind)).toEqual(['plugin', 'theme'])
  })

  it('reads a schedule\'s input: a name, one site or one tag, a weekday, an hour, and something to update', () => {
    expect(parseScheduleInput({ ...input(), name: ' Mingguan ', tag: ' klien ' })).toEqual(input())
    expect(parseScheduleInput({ ...input({ site: 4, tag: null }), enabled: undefined })).toMatchObject({ site: 4, tag: null, enabled: true })
    for (const bad of [
      null, 'x', {}, input({ name: '  ' }), input({ name: 'x'.repeat(101) }),
      input({ site: 4 }), input({ tag: null }), input({ site: 0, tag: null }), input({ site: 1.5, tag: null }), input({ tag: '  ' }), input({ tag: 'x'.repeat(41) }),
      input({ weekday: 7 }), input({ weekday: -1 }), input({ weekday: 1.5 }), input({ hour: 24 }), input({ hour: -1 }),
      input({ plugins: false, themes: false, core: false }), { ...input(), plugins: 'ya' }, { ...input(), tag: 5 },
    ]) expect(parseScheduleInput(bad)).toBeNull()
  })
})

describe('making and changing schedules', () => {
  it('keeps what a person set, finds the next run, and logs it', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id: site } = await connected(cookie, 'Contoh', 'a.example.com')
    const before = Date.now()
    const response = await create(cookie, input({ name: 'Malam Minggu', site, tag: null, themes: false }))
    expect(response.status).toBe(201)
    const made = await response.json<Schedule>()
    expect(made).toMatchObject({ name: 'Malam Minggu', site, site_name: 'Contoh', tag: null, sites: 1, weekday: 0, hour: 3, time_zone: 'Asia/Jakarta',
      plugins: true, themes: false, core: true, enabled: true, last_run_at: null, last_batch: null, last_note: '' })
    // The next run is a Sunday 03:00 in Jakarta within the coming week.
    expect(clock(made.next_at, 'Asia/Jakarta')).toBe('Sun 03:00')
    expect(Date.parse(made.next_at)).toBeGreaterThan(before)
    expect(Date.parse(made.next_at)).toBeLessThanOrEqual(Date.now() + 7 * 24 * HOUR)
    expect(await schedules(cookie)).toEqual([made])
    expect(await log('Tambah jadwal')).toMatchObject([{ actor_name: 'owner', site_id: null, target: 'Malam Minggu', result: 'berhasil', detail: 'Situs Contoh, Minggu 03:00 (Asia/Jakarta)' }])
  })

  it('counts the sites a tag covers, and lists schedules by name', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    await connected(cookie, 'C', 'c.example.com')
    await tagged(cookie, a.id, 'Klien')
    await tagged(cookie, b.id, 'klien, toko')
    await create(cookie, input({ name: 'Zeta', tag: 'KLIEN' }))
    await create(cookie, input({ name: 'alfa', tag: 'toko' }))
    expect((await schedules(cookie)).map(schedule => [schedule.name, schedule.tag, schedule.sites, schedule.site_name])).toEqual([['alfa', 'toko', 1, null], ['Zeta', 'KLIEN', 2, null]])
  })

  it('wakes the alarm at the next run, and not for a schedule that is off', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const alarmAt = () => runInDurableObject(main(), (_, state) => state.storage.getAlarm())
    const made = await (await create(cookie, input())).json<Schedule>()
    expect(await alarmAt()).toBe(Date.parse(made.next_at))
    expect((await change(cookie, made.id, input({ enabled: false }))).status).toBe(200)
    expect(await alarmAt()).toBeNull()
  })

  it('finds the next run again when the time changes or the schedule is switched on, and keeps it otherwise', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const made = await (await create(cookie, input())).json<Schedule>()
    // The name and what it updates change nothing about when.
    const renamed = await (await change(cookie, made.id, input({ name: 'Lain', themes: false }))).json<Schedule>()
    expect(renamed).toMatchObject({ name: 'Lain', themes: false, next_at: made.next_at })
    const later = await (await change(cookie, made.id, input({ name: 'Lain', hour: 5 }))).json<Schedule>()
    expect(clock(later.next_at, 'Asia/Jakarta')).toBe('Sun 05:00')
    const off = await (await change(cookie, made.id, input({ hour: 5, enabled: false }))).json<Schedule>()
    expect([off.enabled, off.next_at]).toEqual([false, later.next_at])
    // Switched on after its time had passed: it does not run for the time it missed while it was off.
    await due(made.id, 3 * 24 * HOUR)
    const on = await (await change(cookie, made.id, input({ hour: 5 }))).json<Schedule>()
    expect(on.enabled).toBe(true)
    expect(Date.parse(on.next_at)).toBeGreaterThan(Date.now())
    expect((await log('Ubah jadwal')).map(entry => entry.detail)).toEqual([
      'Tag klien, Minggu 03:00 (Asia/Jakarta)', 'Tag klien, Minggu 05:00 (Asia/Jakarta)', 'Tag klien, Minggu 05:00 (Asia/Jakarta). Dijeda.', 'Tag klien, Minggu 05:00 (Asia/Jakarta). Dilanjutkan.'])
  })

  it('removes a schedule, and leaves the updates it already queued', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    const schedule = await scheduleFor(cookie, id)
    await due(schedule)
    await alarm()
    const queued = (await raw<{ id: number }>("SELECT id FROM sit_jobs WHERE kind = 'update'")).length
    expect(queued).toBeGreaterThan(0)
    expect((await call(`/api/schedules/${schedule}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await schedules(cookie)).toEqual([])
    expect((await raw("SELECT id FROM sit_jobs WHERE kind = 'update'")).length).toBe(queued)
    expect(await log('Hapus jadwal')).toMatchObject([{ target: 'Mingguan', detail: 'Situs A, Minggu 03:00 (Asia/Jakarta)' }])
    expect((await call(`/api/schedules/${schedule}`, { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('refuses what is not a schedule, a site that is not there, and anyone but an admin', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    const made = await (await create(cookie, input())).json<Schedule>()
    const refused = await create(cookie, input({ weekday: 9 }))
    expect([refused.status, await refused.json()]).toEqual([400, { error: SITE_MESSAGES.badSchedule }])
    const noSite = await create(cookie, input({ site: id + 100, tag: null }))
    expect([noSite.status, await noSite.json()]).toEqual([400, { error: SITE_MESSAGES.notFound }])
    expect((await change(cookie, made.id, input({ site: id + 100, tag: null }))).status).toBe(400)
    expect((await change(cookie, made.id + 100, input())).status).toBe(404)
    expect((await call('/api/schedules/abc', { method: 'DELETE', cookie })).status).toBe(404)
    expect(await schedules(cookie)).toEqual([made])

    const other = await member(cookie)
    expect(await (await call('/api/schedules', { cookie: other })).json()).toEqual([])
    for (const [path, method] of [['/api/schedules', 'POST'], [`/api/schedules/${made.id}`, 'PUT'], [`/api/schedules/${made.id}`, 'DELETE']] as const) {
      const response = await call(path, { method, cookie: other, body: input() })
      expect([method, response.status, await response.json()]).toEqual([method, 404, { error: SITE_MESSAGES.scheduleNotFound }])
    }
    expect(await schedules(cookie)).toEqual([made])
    expect((await call('/api/schedules')).status).toBe(401)
  })
})

describe('a run (TC-28)', () => {
  it('queues the updates once, at its time, as one batch by the schedule', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    const schedule = await scheduleFor(cookie, id, { name: 'Malam' })
    // Not yet its time: nothing happens, however many alarms.
    await alarm()
    expect(site.updates).toEqual([])
    await due(schedule)
    await drain()
    // Plugins, then themes; the translations the site also offers are not scheduled.
    expect(site.updates).toEqual([YOAST, ASTRA])
    expect(await batches()).toEqual([{ batch_id: expect.any(String), actor: 'Jadwal Malam' }])
    const [row] = await raw<{ next_run_at: string; last_run_at: string; last_batch: string; last_note: string }>('SELECT * FROM sit_schedules WHERE id = ?', schedule)
    expect(row).toMatchObject({ last_batch: (await batches())[0].batch_id, last_note: '2 pembaruan di 1 situs.' })
    expect(Date.parse(row.next_run_at)).toBeGreaterThan(Date.now())
    expect(clock(row.next_run_at, 'Asia/Jakarta')).toBe('Sun 03:00')
    expect(await log('Jalankan jadwal')).toMatchObject([{ actor_name: 'Jadwal Malam', site_id: null, target: 'Malam', result: 'berhasil', detail: '2 pembaruan di 1 situs.' }])
    expect((await log('Mulai pembaruan')).map(entry => [entry.actor_name, entry.site_id, entry.target])).toEqual([['Jadwal Malam', id, '2 item']])
    expect((await log('Perbarui plugin')).map(entry => [entry.actor_name, entry.result])).toEqual([['Jadwal Malam', 'berhasil']])

    // The same time never runs again: new updates wait for the next one.
    site.state = { ...site.state, plugins: site.state.plugins.map(plugin => plugin.file === YOAST.file ? { ...plugin, update: '27.4' } : plugin) }
    await retry(cookie, id)
    await alarm()
    await alarm()
    expect(site.updates).toEqual([YOAST, ASTRA])
    expect(await batches()).toHaveLength(1)
    expect(await log('Jalankan jadwal')).toHaveLength(1)
  })

  it('leaves out what is ignored, for the site or for every site, and what it is not set to update', { timeout: 40_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    await tagged(cookie, a.id, 'klien')
    await tagged(cookie, b.id, 'klien')
    const ignore = (site: number, item: { kind: string; file: string; version: string }, everywhere = false) =>
      call('/api/updates/ignore', { method: 'POST', cookie, body: { items: [{ site, ...item }], everywhere } })
    // A ignores Yoast for itself; Astra is ignored for every site.
    await ignore(a.id, { ...YOAST, version: '27.3' })
    await ignore(a.id, { ...ASTRA, version: '4.12.2' }, true)
    const schedule = await (await create(cookie, input())).json<Schedule>()
    await due(schedule.id)
    await drain()
    expect(a.site.updates).toEqual([])
    expect(b.site.updates).toEqual([YOAST])

    // Another run, set to themes only, once Yoast 27.4 is out at B: the plugin is not what it updates.
    b.site.state = { ...b.site.state, plugins: b.site.state.plugins.map(plugin => plugin.file === YOAST.file ? { ...plugin, update: '27.4' } : plugin) }
    await retry(cookie, b.id)
    await change(cookie, schedule.id, input({ plugins: false, core: false }))
    await due(schedule.id)
    await drain()
    expect(b.site.updates).toEqual([YOAST])
    expect(a.site.updates).toEqual([])
  })

  it('updates WordPress only when the update stays on the installed branch', { timeout: 40_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const minor = await connected(cookie, 'Minor', 'a.example.com')
    const major = await connected(cookie, 'Major', 'b.example.com')
    minor.site.state = { ...minor.site.state, core: '7.2.1', plugins: [], themes: [], translations: 0 }
    major.site.state = { ...major.site.state, core: '7.3', plugins: [], themes: [], translations: 0 }
    await retry(cookie, minor.id)
    await retry(cookie, major.id)
    await tagged(cookie, minor.id, 'klien')
    await tagged(cookie, major.id, 'klien')
    const schedule = await (await create(cookie, input())).json<Schedule>()
    await due(schedule.id)
    await drain()
    expect(minor.site.updates).toEqual([{ kind: 'core', file: 'wordpress' }])
    expect(major.site.updates).toEqual([])
  })

  it('covers the sites that carry its tag, but not a paused one or one still queued by a batch', { timeout: 40_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    const c = await connected(cookie, 'C', 'c.example.com')
    const d = await connected(cookie, 'D', 'd.example.com')
    await tagged(cookie, a.id, 'Klien')
    await tagged(cookie, b.id, 'klien')
    await tagged(cookie, c.id, 'klien')
    await tagged(cookie, d.id, 'toko')
    expect((await call(`/api/sites/${c.id}/pause`, { method: 'POST', cookie, body: { paused: true } })).status).toBe(200)
    // A's Yoast update is already in a batch that has not run yet.
    expect((await call('/api/batches', { method: 'POST', cookie, body: { items: [{ site: a.id, ...YOAST }] } })).status).toBe(202)
    const schedule = await (await create(cookie, input({ tag: 'KLIEN' }))).json<Schedule>()
    expect(schedule.sites).toBe(3)
    await due(schedule.id)
    await drain()
    expect(a.site.updates).toEqual([YOAST, ASTRA])
    expect(b.site.updates).toEqual([YOAST, ASTRA])
    expect([c.site.updates, d.site.updates]).toEqual([[], []])
    expect((await raw<{ last_note: string }>('SELECT last_note FROM sit_schedules'))[0].last_note).toBe('3 pembaruan di 2 situs.')
    expect(await batches()).toHaveLength(2)
  })

  it('says so in the log, and makes no batch, when there is nothing to update', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    site.state = { ...site.state, translations: 0, plugins: site.state.plugins.map(plugin => ({ ...plugin, update: null })), themes: site.state.themes.map(theme => ({ ...theme, update: null })) }
    await retry(cookie, id)
    const schedule = await scheduleFor(cookie, id)
    await due(schedule)
    await drain()
    expect(site.updates).toEqual([])
    expect(await batches()).toEqual([])
    expect(await log('Jalankan jadwal')).toMatchObject([{ result: 'berhasil', detail: 'Tidak ada pembaruan yang perlu dijalankan.' }])
    expect((await schedules(cookie))[0]).toMatchObject({ last_batch: null, last_note: 'Tidak ada pembaruan yang perlu dijalankan.' })
    expect(await alerts()).toEqual([])
  })

  it('is not run when the alarm comes more than two hours late, and goes on to its next time', { timeout: 40_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    const schedule = await scheduleFor(cookie, id, { name: 'Malam' })
    await due(schedule, SCHEDULE_GRACE_MS + 60_000)
    await drain()
    expect(site.updates).toEqual([])
    expect(await batches()).toEqual([])
    const note = 'Terlewat: dashboard terlambat lebih dari 2 jam dari waktunya.'
    expect(await log('Lewati jadwal')).toMatchObject([{ actor_name: 'Jadwal Malam', site_id: null, target: 'Malam', result: 'dilewati', detail: note }])
    expect(await log('Jalankan jadwal')).toEqual([])
    expect((await schedules(cookie))[0]).toMatchObject({ last_batch: null, last_note: note })
    expect(await nextAt(schedule)).toBeGreaterThan(Date.now())
    expect(await alerts()).toMatchObject([{ kind: 'schedule', site_id: null, site_name: 'Malam', text: expect.stringContaining('🗓️ Jadwal Malam: terlewat') }])

    // A little under the two hours is still its time.
    await due(schedule, SCHEDULE_GRACE_MS - 60_000)
    await drain()
    expect(site.updates).toEqual([YOAST, ASTRA])
  })

  it('does not run while it is off', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    const schedule = await scheduleFor(cookie, id, { enabled: false })
    await due(schedule)
    await alarm()
    expect(site.updates).toEqual([])
    expect(await log('Jalankan jadwal')).toEqual([])
  })

  it('is paused when it cannot run, so the alarm does not come back for it at once, for ever', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    const fine = await scheduleFor(cookie, id, { name: 'Baik', hour: 4 })
    const broken = await scheduleFor(cookie, id, { name: 'Rusak' })
    // A time zone the runtime does not know (it was valid when saved) makes the next time impossible to find.
    await raw("UPDATE sit_schedules SET time_zone = 'Nowhere/Land' WHERE id = ?", broken)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await due(broken)
    await due(fine)
    await alarm()
    // The broken one is paused with a note; the other still ran.
    expect(await schedules(cookie)).toMatchObject([
      { name: 'Baik', enabled: true, last_batch: expect.any(String) },
      { name: 'Rusak', enabled: false, last_batch: null, last_note: expect.stringContaining('Dijeda') },
    ])
    expect(site.updates).toEqual([YOAST, ASTRA])
    expect(await log('Lewati jadwal')).toMatchObject([{ actor_name: 'Jadwal Rusak', result: 'gagal', target: 'Rusak' }])
    expect((await scheduleAlerts()).map(alert => alert.text.split('\n')[0])).toEqual(['🗓️ Jadwal Rusak: dijeda', '🗓️ Jadwal Baik: selesai'])
    // Nothing is due any more: more alarms add nothing.
    await alarm()
    expect(await log('Lewati jadwal')).toHaveLength(1)
    expect(await scheduleAlerts()).toHaveLength(2)
  })

  it('ends with its site, and a tag\'s schedule outlives the sites that carried it', { timeout: 40_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    await tagged(cookie, id, 'klien')
    const own = await scheduleFor(cookie, id, { name: 'Satu situs' })
    const tag = await (await create(cookie, input({ name: 'Satu tag' }))).json<Schedule>()
    expect((await call(`/api/sites/${id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await schedules(cookie)).map(schedule => [schedule.id, schedule.sites])).toEqual([[tag.id, 0]])
    expect(own).not.toBe(tag.id)
  })
})

describe('the result of a run', () => {
  it('is one alert when the last update is over, saying how many went well (TC-28)', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    const schedule = await scheduleFor(cookie, id, { name: 'Malam' })
    await due(schedule)
    await drain()
    expect(await alerts()).toEqual([{ kind: 'schedule', site_id: null, site_name: 'Malam', text: '🗓️ Jadwal Malam: selesai\n2 berhasil di 1 situs.' }])
    // Nothing repeats it, and it is on the Peringatan page.
    await alarm()
    await alarm()
    expect(await alerts()).toHaveLength(1)
    expect(await raw('SELECT awaiting FROM sit_schedules')).toEqual([{ awaiting: null }])
    const page = await (await call('/api/alerts', { cookie })).json<{ kinds: Record<string, boolean>; log: { kind: string }[] }>()
    expect([page.kinds.schedule, page.log.map(entry => entry.kind)]).toEqual([true, ['schedule']])
  })

  it('waits for the run\'s last job, however the jobs end', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    await tagged(cookie, a.id, 'klien')
    await tagged(cookie, b.id, 'klien')
    const schedule = await (await create(cookie, input({ name: 'Malam' }))).json<Schedule>()
    await due(schedule.id)
    // The run is queued, but nothing has run yet: asking for the report says nothing.
    await runInDurableObject(main(), (_, state) => {
      runSchedules(state.storage.sql, state.storage)
      reportRuns(state.storage.sql, state.storage)
    })
    expect((await raw("SELECT id FROM sit_jobs WHERE kind = 'update' AND status = 'queued'")).length).toBe(4)
    expect(await alerts()).toEqual([])
    expect(await raw('SELECT awaiting FROM sit_schedules')).toEqual([{ awaiting: expect.any(String) }])
    await drain()
    expect(await alerts()).toMatchObject([{ text: '🗓️ Jadwal Malam: selesai\n4 berhasil di 2 situs.' }])
  })

  it('names what failed, with the site\'s own words, and what could not be told yet', { timeout: 40_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    await tagged(cookie, a.id, 'klien')
    await tagged(cookie, b.id, 'klien')
    // A refuses Yoast for want of a licence; B's answer to Astra never comes, and the site stays out of reach for the sync after it.
    a.site.update = args => args.file === YOAST.file
      ? Response.json({ ok: false, error: 'failed', code: 'no_package', message: '' }, { status: 422 }) : applyUpdate(a.site, args)
    b.site.update = args => {
      if (args.file !== ASTRA.file) return applyUpdate(b.site, args)
      b.site.mode = 'unreachable'
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    }
    const schedule = await (await create(cookie, input({ name: 'Malam' }))).json<Schedule>()
    await due(schedule.id)
    await drain()
    // B's site is down as well, which is an alert of its own; the run has one.
    const [alert, ...more] = await scheduleAlerts()
    expect(more).toEqual([])
    expect(alert.text.split('\n')).toEqual([
      '🗓️ Jadwal Malam: selesai dengan masalah',
      '2 berhasil, 1 gagal, 1 belum pasti di 2 situs.',
      `• A: Yoast SEO 27.1 → 27.3: ${SITE_MESSAGES.noPackage}`,
      '• B: Astra 4.12.0 → 4.12.2: Waktu habis: situs tidak menjawab dalam 120 detik.',
    ])
  })

  it('follows the stop rule: the rest of a site whose home page breaks is cancelled, and the report says so', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    site.update = args => { site.home = broken; return applyUpdate(site, args) }
    const schedule = await scheduleFor(cookie, id, { name: 'Malam' })
    await due(schedule)
    await drain()
    expect(site.updates).toEqual([YOAST])
    expect((await raw<{ status: string; result: string }>("SELECT status, result FROM sit_jobs WHERE kind = 'update' ORDER BY id")).map(job => [job.status, JSON.parse(job.result).cancelled ?? null]))
      .toEqual([['done', null], ['failed', true]])
    const [alert, ...more] = await scheduleAlerts()
    expect(more).toEqual([])
    expect(alert.text.split('\n')).toEqual([
      '🗓️ Jadwal Malam: selesai dengan masalah',
      '1 berhasil, 1 dibatalkan di 1 situs.',
      `• A: Astra 4.12.0 → 4.12.2: ${homeBrokeAfter('Yoast SEO')}`,
    ])
  })

  it('lists five problems at most', { timeout: 60_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    site.state = { ...site.state, translations: 0, themes: [], plugins: names.map(name => ({ file: `${name}/${name}.php`, slug: name, name: `Plugin ${name}`, version: '1.0', active: true, update: '1.1', package: true })) }
    await retry(cookie, id)
    site.update = () => Response.json({ ok: false, error: 'failed', code: 'no_package', message: '' }, { status: 422 })
    const schedule = await scheduleFor(cookie, id, { name: 'Malam' })
    await due(schedule)
    await drain()
    const [alert] = await scheduleAlerts()
    const lines = alert.text.split('\n')
    expect(lines[1]).toBe('0 berhasil, 7 gagal di 1 situs.')
    expect(lines.slice(2)).toEqual([...names.slice(0, 5).map(name => `• A: Plugin ${name} 1.0 → 1.1: ${SITE_MESSAGES.noPackage}`), '…dan 2 lainnya (lihat Pembaruan).'])
  })

  it('is not sent when its kind is switched off, though the run is made', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    expect((await call('/api/admin/settings/alerts', { method: 'PUT', cookie, body: { changes: { 'alerts.schedule': false } } })).status).toBe(200)
    const schedule = await scheduleFor(cookie, id)
    await due(schedule)
    await drain()
    expect(site.updates).toEqual([YOAST, ASTRA])
    expect(await alerts()).toEqual([])
    expect(await raw('SELECT awaiting FROM sit_schedules')).toEqual([{ awaiting: null }])
  })

  it('says nothing for a run whose sites were removed before it ended', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    await tagged(cookie, id, 'klien')
    const schedule = await (await create(cookie, input())).json<Schedule>()
    await due(schedule.id)
    // Queued, not run: the site goes before its updates do.
    await runInDurableObject(main(), (_, state) => { runSchedules(state.storage.sql, state.storage) })
    expect(await raw('SELECT awaiting FROM sit_schedules')).toEqual([{ awaiting: expect.any(String) }])
    expect((await call(`/api/sites/${id}`, { method: 'DELETE', cookie })).status).toBe(200)
    await alarm()
    expect(await raw('SELECT awaiting FROM sit_schedules')).toEqual([{ awaiting: null }])
    expect(await scheduleAlerts()).toEqual([])
  })
})
