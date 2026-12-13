import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import type { Guest, Incident, Overview, Report, ReportSummary } from './contract'
import { GOOD, SLOT, activity, arrive, at, done, exit, fill, get, id, incident, incidentOf, op, progress, startShift, stateOf, submit, sync, world } from './testing'

type Page<T> = { items: T[]; total: number }
const database = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

describe('shifts and operations', () => {
  it('applies a batch once when it is sent twice', async () => {
    const { admin, budi } = await world()
    const shift = id()
    const visit = arrive(shift)
    const batch = [op('shift.start', { id: shift, slot: SLOT, started_at: at(-3600), lat: 1, lng: 2 }), visit, exit(shift, visit.payload.id, 1), ...fill(shift), submit(shift)]
    await done(budi, ...batch)
    await done(budi, ...batch)
    const { items } = await get<Page<ReportSummary>>(admin, '/api/admin/posjaga/reports')
    expect(items).toMatchObject([{ id: shift, officer: 'budi', visits: 1, problems: false }])
    const report = await get<Report>(admin, `/api/admin/posjaga/reports/${shift}`)
    expect(report).toMatchObject({ slot_name: 'Pagi', start_lat: 1, submit_lng: 106.8, guests: [{ remaining: 3, exits: [{ people: 1, officer: 'budi' }] }] })
    expect((await stateOf(budi)).shift).toBeNull()
  })

  it('allows one open shift per officer, and stops a batch whose start is refused', async () => {
    const { budi, sari } = await world()
    const first = await startShift(budi)
    const second = id()
    const results = await sync(budi, op('shift.start', { id: second, slot: SLOT, started_at: at(), lat: null, lng: null }), arrive(second))
    expect(results).toMatchObject([{ ok: false, error: expect.stringMatching(/belum ditutup/) }])
    await startShift(sari)
    expect((await stateOf(budi)).shift?.id).toBe(first)
  })

  it('goes on after a refused operation but does not submit in the same batch', async () => {
    const { budi } = await world()
    const shift = await startShift(budi)
    const results = await sync(budi, exit(shift, id(), 1), ...fill(shift), submit(shift), { op_id: id(), type: 'nope', payload: {} })
    expect(results.map((result) => result.ok)).toEqual([false, true, true, false, false])
    await done(budi, submit(shift))
  })

  it('needs sections A and E to submit, and never changes a submitted shift', async () => {
    const { budi } = await world()
    const shift = await startShift(budi)
    expect(await sync(budi, submit(shift))).toMatchObject([{ ok: false, error: 'Kondisi pos belum diisi.' }])
    await done(budi, op('section.save', { shift_id: shift, section: 'a', value: GOOD }))
    expect(await sync(budi, submit(shift))).toMatchObject([{ ok: false, error: expect.stringMatching(/kerusakan/) }])
    await done(budi, ...fill(shift), op('section.save', { shift_id: shift, section: 'b', value: [activity()] }), submit(shift))
    expect(await sync(budi, arrive(shift), op('section.save', { shift_id: shift, section: 'b', value: null }))).toMatchObject([{ ok: false }, { ok: false }])
  })

  it('keeps the name and hours a shift started with', async () => {
    const { admin, budi, sari } = await world()
    const night = { id: 'malam', name: 'Malam', starts: '22:00', ends: '06:00' }
    const shift = await startShift(budi, at(-8 * 3600), night)
    const saved = await call('/api/admin/posjaga/schedule', { method: 'PUT', cookie: admin, body: { slots: [{ id: 'pagi', name: 'Siaga', starts: '07:00', ends: '19:00' }] } })
    expect(saved.status).toBe(200)
    await done(budi, ...fill(shift), submit(shift))
    expect(await get<Report>(admin, `/api/admin/posjaga/reports/${shift}`)).toMatchObject({ slot_name: 'Malam', starts: '22:00', ends: '06:00' })
    // The device still had the old schedule: a slot that exists takes today's name, a removed one the device's copy.
    await startShift(sari)
    await startShift(budi, at(), night)
    expect((await stateOf(sari)).shift).toMatchObject({ slot_name: 'Siaga', ends: '19:00' })
    expect((await stateOf(budi)).shift?.slot_name).toBe('Malam')
  })

  it("refuses another account's work", async () => {
    const { admin, budi, sari } = await world()
    const shift = await startShift(budi)
    const response = await call('/api/posjaga/sync', { method: 'POST', cookie: sari.cookie, body: { user_id: budi.userId, ops: [arrive(shift)] } })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'account' })
    expect(await sync(sari, arrive(shift))).toMatchObject([{ ok: false, error: 'Shift tidak ditemukan.' }])
    await done(budi, ...fill(shift), submit(shift))
    expect((await call(`/api/posjaga/reports/${shift}`, { cookie: sari.cookie })).status).toBe(404)
    expect((await call(`/api/posjaga/reports/${shift}`, { cookie: budi.cookie })).status).toBe(200)
    expect((await get<Page<ReportSummary>>(sari.cookie, '/api/posjaga/reports')).total).toBe(0)
    expect((await call('/api/admin/posjaga/reports', { cookie: sari.cookie })).status).toBe(403)
    expect((await call('/api/posjaga/state')).status).toBe(401)
    expect((await call('/api/posjaga/sync', { method: 'POST', cookie: admin, body: { user_id: 1, ops: [] } })).status).toBe(400)
  })

  it('keeps an account that has reports', async () => {
    const { admin, budi } = await world()
    const shift = await startShift(budi)
    await done(budi, ...fill(shift), submit(shift))
    expect((await call(`/api/admin/users/${budi.userId}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    expect((await call(`/api/admin/users/${budi.userId}`, { method: 'PUT', cookie: admin, body: { active: false, display_name: 'Budi Santoso' } })).status).toBe(200)
    expect(await get<Report>(admin, `/api/admin/posjaga/reports/${shift}`)).toMatchObject({ officer: 'Budi Santoso' })
  })
})

describe('guests', () => {
  it('are shared, and refuse an exit that cannot be', async () => {
    const { budi, sari } = await world()
    const [mine, theirs] = [await startShift(budi), await startShift(sari)]
    const visit = arrive(mine)
    await done(budi, visit)
    expect((await stateOf(sari)).guests).toMatchObject([{ name: 'Pak Hasan', officer: 'budi', remaining: 4 }])
    await done(sari, exit(theirs, visit.payload.id, 3))
    expect(await sync(budi, exit(mine, visit.payload.id, 2), exit(mine, visit.payload.id, 1, { exited_at: at(-9000) }))).toMatchObject([
      { error: 'Hanya 1 orang yang masih di dalam.' }, { error: expect.stringMatching(/sebelum waktu datang/) }])
    await done(budi, exit(mine, visit.payload.id, 1))
    expect(await sync(budi, exit(mine, visit.payload.id, 1))).toMatchObject([{ error: expect.stringMatching(/keluar semuanya/) }])
    // Still listed for both: each shift touched it.
    expect((await stateOf(sari)).guests).toMatchObject([{ remaining: 0 }])
  })

  it('shows a report as it was when it was sent', async () => {
    const { admin, budi, sari } = await world()
    const shift = await startShift(budi)
    const visit = arrive(shift, { overnight: true })
    await done(budi, visit, exit(shift, visit.payload.id, 1), ...fill(shift), submit(shift, at(-20)))
    const later = await startShift(sari)
    const stay = (overnight: boolean, changed_at: number) => op('guest.overnight', { id: id(), visit_id: visit.payload.id, shift_id: later, overnight, changed_at })
    await done(sari, exit(later, visit.payload.id, 1, { exited_at: at() }), stay(true, at()), stay(false, at()))
    const report = await get<Report>(admin, `/api/admin/posjaga/reports/${shift}`)
    expect(report.guests).toMatchObject([{ overnight: true, remaining: 3, stays: [], exits: [{ people: 1 }] }])
    const { guests } = await stateOf(sari)
    expect(guests).toMatchObject([{ overnight: false, remaining: 2, stays: [{ overnight: false }] }])
  })

  it('opens every list with 150 visits inside', async () => {
    const { admin, budi } = await world()
    const shift = await startShift(budi)
    for (let batch = 0; batch < 3; batch++) await done(budi, ...Array.from({ length: 50 }, (_, i) => arrive(shift, { name: `Tamu ${batch}-${i}` })))
    expect((await stateOf(budi)).guests).toHaveLength(150)
    const page = await get<Page<Guest>>(admin, '/api/admin/posjaga/guests?size=100')
    expect([page.total, page.items.length]).toEqual([150, 100])
    await done(budi, ...fill(shift), submit(shift))
    expect((await get<Report>(admin, `/api/admin/posjaga/reports/${shift}`)).guests).toHaveLength(150)
  })

  it('let an admin record an exit and overnight stay without a shift', async () => {
    const { admin, budi } = await world()
    const visit = arrive(await startShift(budi))
    await done(budi, visit)
    const path = `/api/admin/posjaga/guests/${visit.payload.id}`
    const post = (what: string, body: object) => call(`${path}/${what}`, { method: 'POST', cookie: admin, body })
    expect((await post('exit', { people: 1, exited_at: at(3600) })).status).toBe(409)
    expect((await post('exit', { people: 9, exited_at: at() })).status).toBe(409)
    expect((await post('exit', { people: 4, exited_at: at() - 5 })).status).toBe(200)
    expect((await post('overnight', { overnight: true })).status).toBe(409)
    expect((await get<Page<Guest>>(admin, '/api/admin/posjaga/guests')).total).toBe(0)
    expect((await get<Page<Guest>>(admin, '/api/admin/posjaga/guests?show=left&q=hasan')).items).toMatchObject([{ remaining: 0, exits: [{ shift_id: null, officer: 'owner' }] }])
    expect((await get<Page<Guest>>(admin, `/api/admin/posjaga/guests?show=all&from=${at(60)}`)).total).toBe(0)
  })
})

describe('incidents', () => {
  it('go on over shifts, and a late update keeps the status', async () => {
    const { admin, budi, sari } = await world()
    const first = await startShift(budi)
    const record = incident(first, { update: { id: id(), status: 'handled', note: 'Dilerai', changed_at: at(-500) } })
    await done(budi, record, ...fill(first), submit(first))
    const second = await startShift(sari)
    expect((await stateOf(sari)).incidents).toMatchObject([{ status: 'handled', officer: 'budi', updates: [{ note: 'Dilerai' }] }])
    const incidentId = record.payload.id
    await done(sari, progress(second, incidentId, 'closed'), progress(second, incidentId, 'handled', 'Terlambat'))
    expect(await incidentOf(admin, incidentId)).toMatchObject({ status: 'closed', shift_name: 'Pagi', updates: [{}, {}, { note: 'Terlambat', officer: 'sari' }] })
    // Closed, but this shift changed it, so its officer still sees it.
    expect((await stateOf(sari)).incidents).toHaveLength(1)
    expect((await stateOf(budi)).incidents).toHaveLength(0)
    const update = await call(`/api/admin/posjaga/incidents/${incidentId}/updates`, { method: 'POST', cookie: admin, body: { status: 'closed' } })
    expect([update.status, await update.json()]).toEqual([409, { error: 'Kejadian sudah selesai.' }])
  })

  it('checks the time against the clock and the shift', async () => {
    const { budi } = await world()
    const shift = await startShift(budi)
    expect(await sync(budi, incident(shift, { occurred_at: at(900) }), incident(shift, { occurred_at: at(-8 * 86400) }))).toMatchObject([
      { error: expect.stringMatching(/masa depan/) }, { error: expect.stringMatching(/terlalu jauh/) }])
  })

  it('fill the admin home and lists', async () => {
    const { admin, budi } = await world()
    const shift = await startShift(budi)
    await done(budi, incident(shift), incident(shift, { place: 'Masjid' }), arrive(shift))
    const overview = await get<Overview>(admin, `/api/admin/posjaga/overview?from=${at(-86400)}`)
    expect(overview).toMatchObject({ inside: 4, today: { reports: 0, visits: 4, incidents: 2 }, onDuty: [{ officer: 'budi', slot_name: 'Pagi' }] })
    const { items } = await get<Page<Incident>>(admin, '/api/admin/posjaga/incidents?q=masjid')
    expect(items).toMatchObject([{ place: 'Masjid' }])
    const note = await call(`/api/admin/posjaga/incidents/${items[0].id}/updates`, { method: 'POST', cookie: admin, body: { status: 'closed', note: 'Beres' } })
    expect(note.status).toBe(200)
    expect((await get<Page<Incident>>(admin, '/api/admin/posjaga/incidents?show=closed')).items).toMatchObject([{ updates: [{ shift_id: null, note: 'Beres', officer: 'owner' }] }])
    expect(await get(admin, '/api/admin/posjaga/options')).toEqual({ officers: [{ id: budi.userId, name: 'budi' }], slots: [{ id: 'pagi', name: 'Pagi' }] })
  })
})

describe('reports list', () => {
  it('filters by officer, slot, and time', async () => {
    const { admin, budi, sari } = await world()
    for (const who of [budi, sari]) {
      const shift = await startShift(who)
      await done(who, ...fill(shift), submit(shift, at(-100)))
    }
    const total = async (query: string) => (await get<Page<ReportSummary>>(admin, `/api/admin/posjaga/reports?${query}`)).total
    expect([await total(''), await total(`officer=${budi.userId}`), await total('slot=malam'), await total(`from=${at(-50)}`), await total(`to=${at(-50)}`), await total('q=sar')]).toEqual([2, 1, 0, 0, 2, 1])
  })
})

it('stores when the server received a report', async () => {
  const { budi } = await world()
  const shift = await startShift(budi)
  await done(budi, ...fill(shift), submit(shift, at(-7200)))
  const row = await database((sql) => sql.exec<{ submitted_at: number; received_at: number }>('SELECT submitted_at, received_at FROM pj_shifts').one())
  expect(row.received_at - row.submitted_at).toBeGreaterThanOrEqual(7200)
})
