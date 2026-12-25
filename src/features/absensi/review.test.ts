import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { checkIn, checkOut, getToday, listMyAttendance, monthContext } from '@/features/attendance/server'
import type { AttendanceRecord } from '@/features/attendance/contract'
import type { Failure } from '@/features/common/contract'
import { checkOutWithOvertime, finishOvertime, getTodayOvertime, startOvertime } from '@/features/overtime/server'
import { monthRecap } from '@/features/reports/recap'
import { exportCsv, getDashboard, getReport, listReports } from '@/features/reports/server'
import { isRequested, parseOutside, parseProblem, type Outside, type ProblemInput, type Requested, type ReviewList } from '@/features/review/contract'
import { countReview, createProblem, decideProblem, decideRequest, listDecided, listReview } from '@/features/review/server'
import { call, jpegDataUrl } from './test-helpers'
import { far, near, punch, saveSettings, setupTeam } from './team'

// Punches outside the work area, problem reports, and the page Perlu dicek. Times are Jakarta (UTC+7); 2026-11-12 is a Thursday.

const run = <T>(work: (storage: DurableObjectStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => work(storage)) as Promise<T>
const at = (local: string) => new Date(`2026-11-${local}:00+07:00`)
const duty: Outside = { reason: 'duty', note: 'Kirim barang ke toko' }
const requested = (result: unknown) => { expect(isRequested(result), JSON.stringify(result)).toBe(true); return (result as Requested).requested }
const recorded = (result: unknown) => { expect(result).toHaveProperty('check_in_at'); return result as AttendanceRecord }
const refused = (result: unknown, status: number, message: RegExp) => { expect(result).toMatchObject({ status }); expect((result as Failure).error).toMatch(message) }
const hours = (sql: SqlStorage, start: string, end: string) => sql.exec('UPDATE shifts SET start_time = ?, end_time = ?', start, end)
const approve = (storage: DurableObjectStorage, id: number, closing_id: number | null = null) => decideRequest(storage, 1, id, { status: 'approved', note: '', closing_id }, at('13T10:00'))
const reject = (storage: DurableObjectStorage, id: number, closing_id: number | null = null) => decideRequest(storage, 1, id, { status: 'rejected', note: 'Tidak ada tugas luar hari itu', closing_id }, at('13T10:00'))
const row = (sql: SqlStorage, userId: number) => sql.exec('SELECT date, location_id, check_in_at, check_in_lat, check_in_lng, check_in_photo, late, late_min, check_out_at, check_out_lat, check_out_lng, check_out_photo, early_min, overtime_min, shift_start, shift_end, corrected_at FROM attendance WHERE user_id = ?', userId).toArray()

describe('a punch outside the work area', () => {
  it('is refused without a reason, or when the setting is off, and recorded at once inside the radius', async () => {
    const { admin, aliceId, bobId } = await setupTeam()
    await run(({ sql }) => {
      refused(checkIn(sql, aliceId, far, 'a', at('12T08:00')), 403, /di luar radius/)
      refused(checkIn(sql, aliceId, { ...far, accuracy: 300 }, 'a', at('12T08:00'), undefined, duty), 422, /GPS terlalu lemah/)
      recorded(checkIn(sql, bobId, near, 'b', at('12T08:00'), undefined, duty))
      expect(sql.exec('SELECT 1 FROM punch_requests').toArray()).toHaveLength(0)
    })
    await saveSettings(admin, { allow_outside: false })
    await run(({ sql }) => {
      refused(checkIn(sql, aliceId, far, 'a', at('12T08:00'), undefined, duty), 403, /di luar radius/)
      expect(getToday(sql, aliceId, at('12T08:00')).allow_outside).toBe(false)
    })
  })

  it('counts nowhere while it waits or after it was rejected', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      hours(sql, '08:00', '16:00')
      const untouched = () => {
        expect(row(sql, aliceId)).toEqual([])
        expect(listReports(sql, '').total).toBe(0)
        expect(exportCsv(sql, '').csv.trim().split('\n')).toHaveLength(1)
        expect(listMyAttendance(sql, aliceId, '').total).toBe(0)
        expect(monthRecap(sql, '2026-11', at('12T18:00')).rows.find((entry) => entry.user_id === aliceId)).toMatchObject({ present: 0, late: 0, overtime_min: 0 })
      }
      const opening = requested(checkIn(sql, aliceId, far, 'in', at('12T08:40'), undefined, duty))
      expect(getDashboard(sql, at('12T09:00'))).toMatchObject({ total: 2, present: 0, waiting: 1, absent: 1, review: 1 })
      expect(monthContext(sql, aliceId, '2026-11', at('12T09:00')).waiting).toEqual(['2026-11-12'])
      untouched()
      const closing = requested(checkOut(sql, aliceId, far, 'out', at('12T17:00')))
      untouched()
      reject(storage, opening.id, closing.id)
      untouched()
      expect(getDashboard(sql, at('12T18:00'))).toMatchObject({ waiting: 0, absent: 2, review: 0 })
      // The employee reads why, and may check in again inside the area.
      const today = getToday(sql, aliceId, at('12T18:00'))
      expect(today).toMatchObject({ record: null, waiting: { check_in: null }, submissions: [{ label: 'Check-in di luar area', status: 'rejected', note: 'Tidak ada tugas luar hari itu' }] })
      recorded(checkIn(sql, aliceId, near, 'again', at('12T18:05')))
    })
  })

  it('becomes, once approved, the row an ordinary punch at that time makes', async () => {
    const { aliceId, bobId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      hours(sql, '08:00', '16:00')
      recorded(checkIn(sql, bobId, near, 'in', at('12T08:40')))
      recorded(checkOut(sql, bobId, near, 'out', at('12T17:00')))
      const opening = requested(checkIn(sql, aliceId, far, 'in', at('12T08:40'), undefined, duty))
      const closing = requested(checkOut(sql, aliceId, far, 'out', at('12T17:00')))
      sql.exec("UPDATE shifts SET start_time = '10:00', end_time = '18:00'") // a later change of the shift does not touch it
      expect(approve(storage, opening.id, closing.id)).toEqual({ id: opening.id, status: 'approved' })
      const [ordinary] = row(sql, bobId)
      expect(row(sql, aliceId)).toEqual([{ ...ordinary, check_in_lat: far.latitude, check_in_lng: far.longitude, check_out_lat: far.latitude, check_out_lng: far.longitude }])
      expect(ordinary).toMatchObject({ late: 1, late_min: 40, overtime_min: 60, check_in_at: at('12T08:40').toISOString(), corrected_at: null })
      expect(sql.exec('SELECT photo FROM punch_requests').toArray()).toEqual([{ photo: null }, { photo: null }]) // the photos moved
      const id = sql.exec<{ id: number }>('SELECT id FROM attendance WHERE user_id = ?', aliceId).one().id
      expect(getReport(sql, id)).toMatchObject({ manual: false, check_in_distance_m: 1112, approvals: [{ kind: 'check-in', reason: 'duty', note: duty.note, decided_by: 'owner' }, { kind: 'check-out', reason: null }] })
      expect(listDecided(sql)).toMatchObject([{ status: 'approved', decided_by: 'owner', closing: { kind: 'check-out' } }])
      refused(approve(storage, opening.id, closing.id), 409, /sudah diputuskan/)
    })
  })

  it('lets a check-in approved in time be closed by an ordinary check-out', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      const opening = requested(checkIn(sql, aliceId, far, 'in', at('12T08:00'), undefined, duty))
      refused(checkIn(sql, aliceId, near, 'x', at('12T08:10')), 409, /menunggu persetujuan/)
      approve(storage, opening.id)
      expect(getToday(sql, aliceId, at('12T12:00'))).toMatchObject({ record: { check_out_at: null }, waiting: { check_in: null, check_out: null } })
      expect(recorded(checkOut(sql, aliceId, near, 'out', at('12T16:00'))).check_out_at).toBe(at('12T16:00').toISOString())
    })
  })

  it('never decides a check-out the admin has not seen', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      const opening = requested(checkIn(sql, aliceId, far, 'in', at('12T08:00'), undefined, duty))
      const closing = requested(checkOut(sql, aliceId, far, 'out', at('12T16:00')))
      refused(approve(storage, opening.id), 409, /baru saja mengirim/)
      refused(approve(storage, closing.id), 409, /diputuskan bersama/)
      refused(checkOut(sql, aliceId, near, 'out2', at('12T16:10')), 409, /menunggu persetujuan/)
      expect(row(sql, aliceId)).toEqual([])
      expect(getToday(sql, aliceId, at('12T17:00')).waiting.check_in).toMatchObject({ id: opening.id, closing: { id: closing.id } })
    })
  })

  it('leaves the check-in standing while only the check-out waits, and after that is rejected', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      recorded(checkIn(sql, aliceId, near, 'in', at('12T08:00')))
      const closing = requested(checkOut(sql, aliceId, far, 'out', at('12T16:00'), undefined, { reason: 'gps', note: '' }))
      expect(row(sql, aliceId)).toMatchObject([{ check_out_at: null }])
      expect(getToday(sql, aliceId, at('12T16:01')).waiting.check_out).toMatchObject({ id: closing.id })
      expect(getDashboard(sql, at('12T16:01'))).toMatchObject({ present: 1, still_in: 1, waiting: 0 })
      reject(storage, closing.id)
      expect(row(sql, aliceId)).toMatchObject([{ check_out_at: null }])
      const again = requested(checkOut(sql, aliceId, far, 'out2', at('12T17:00'), undefined, duty))
      approve(storage, again.id)
      expect(row(sql, aliceId)).toMatchObject([{ check_out_at: at('12T17:00').toISOString(), check_out_photo: 'out2' }])
    })
  })

  it('cannot overwrite what an admin corrected in the meantime', async () => {
    const { aliceId, bobId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      const opening = requested(checkIn(sql, aliceId, far, 'in', at('12T08:00'), undefined, duty))
      sql.exec("INSERT INTO attendance (user_id, date, check_in_at, late) VALUES (?, '2026-11-12', ?, 0)", aliceId, at('12T07:55').toISOString())
      refused(approve(storage, opening.id), 409, /sudah punya absensi/)
      expect(sql.exec('SELECT status, photo FROM punch_requests').toArray()).toEqual([{ status: 'pending', photo: 'in' }])
      recorded(checkIn(sql, bobId, near, 'in', at('12T08:00')))
      const closing = requested(checkOut(sql, bobId, far, 'out', at('12T16:00'), undefined, duty))
      sql.exec('UPDATE attendance SET check_out_at = ? WHERE user_id = ?', at('12T15:00').toISOString(), bobId)
      refused(approve(storage, closing.id), 409, /sudah punya waktu pulang/)
    })
  })

  it('follows a night shift: the check-out next morning goes with last night\'s check-in', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      hours(sql, '22:00', '06:00')
      const opening = requested(checkIn(sql, aliceId, far, 'in', at('12T21:55'), undefined, duty))
      expect(getDashboard(sql, at('13T02:00'))).toMatchObject({ waiting: 1 })
      const closing = requested(checkOut(sql, aliceId, near, 'out', at('13T06:10')))
      expect(getToday(sql, aliceId, at('13T06:11'))).toMatchObject({ work_date: '2026-11-13', waiting: { check_in: null } }) // tonight's check-in is free
      approve(storage, opening.id, closing.id)
      expect(row(sql, aliceId)).toMatchObject([{ date: '2026-11-12', late: 0, overtime_min: 10 }])
    })
  })
})

describe('overtime outside the work area', () => {
  const work = { instruction: 'Antar pesanan', detail: '' }
  it('waits like a check-in, start and end decided together', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      refused(startOvertime(sql, aliceId, far, 's', work, at('12T18:00')), 403, /di luar radius/)
      const opening = requested(startOvertime(sql, aliceId, far, 's', work, at('12T18:00'), undefined, duty))
      expect(getTodayOvertime(sql, aliceId, at('12T18:01'))).toMatchObject({ record: null, waiting: { start: { id: opening.id, closing: null } } })
      refused(startOvertime(sql, aliceId, near, 's', work, at('12T18:05')), 409, /menunggu persetujuan/)
      const closing = requested(finishOvertime(sql, aliceId, near, 'e', at('12T20:00')))
      expect(sql.exec('SELECT 1 FROM incidental_work').toArray()).toHaveLength(0)
      approve(storage, opening.id, closing.id)
      expect(sql.exec('SELECT date, instruction, start_at, end_at, start_photo, end_photo FROM incidental_work').toArray()).toEqual([
        { date: '2026-11-12', instruction: 'Antar pesanan', start_at: at('12T18:00').toISOString(), end_at: at('12T20:00').toISOString(), start_photo: 's', end_photo: 'e' }])
    })
  })

  it('is sent together with a check-out, or neither is', async () => {
    const { aliceId, bobId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      for (const id of [aliceId, bobId]) { recorded(checkIn(sql, id, near, 'in', at('12T08:00'))); startOvertime(sql, id, near, 's', work, at('12T16:00')) }
      refused(checkOutWithOvertime(storage, aliceId, far, 'out', 'e', at('12T18:00')), 403, /di luar radius/)
      requested(checkOutWithOvertime(storage, aliceId, far, 'out', 'e', at('12T18:00'), undefined, duty))
      expect(listReview(sql, at('12T18:01')).requests.map((request) => request.kind).sort()).toEqual(['check-out', 'overtime-finish'])
      refused(checkOutWithOvertime(storage, aliceId, far, 'out', 'e', at('12T18:02'), undefined, duty), 409, /Tidak ada lembur/)
      // The check-out already waits: the overtime is not finished alone.
      requested(checkOut(sql, bobId, far, 'out', at('12T18:00'), undefined, duty))
      refused(checkOutWithOvertime(storage, bobId, near, 'out', 'e', at('12T18:05')), 409, /menunggu persetujuan/)
      expect(getTodayOvertime(sql, bobId, at('12T18:06')).record?.end_at).toBeNull()
    })
  })
})

describe('Lapor ke admin', () => {
  const report = (over: Partial<ProblemInput> = {}): ProblemInput => ({ problem: 'location', at: null, note: '', message: 'Akses lokasi ditolak.', attempts: 3, first_at: at('12T08:00').toISOString(), last_at: at('12T08:05').toISOString(), device: 'Android · Chrome', ...over })

  it('ties a forgotten check-out to its check-in, once, and is no attendance', async () => {
    const { aliceId } = await setupTeam()
    await run((storage) => {
      const { sql } = storage
      hours(sql, '22:00', '06:00')
      recorded(checkIn(sql, aliceId, near, 'in', at('12T22:00')))
      expect(getToday(sql, aliceId, at('13T17:00')).forgotten).toBeNull() // can still check out
      expect(getToday(sql, aliceId, at('13T19:00')).forgotten).toMatchObject({ date: '2026-11-12' })
      const id = (createProblem(sql, aliceId, report({ problem: 'forgot-out', at: '2026-11-13T06:05', message: '' }), at('13T19:00')) as { id: number }).id
      expect(getToday(sql, aliceId, at('13T19:01'))).toMatchObject({ forgotten: null, submissions: [{ label: 'Laporan: Lupa check-out', status: 'pending' }] })
      refused(createProblem(sql, aliceId, report({ problem: 'forgot-out', at: '2026-11-13T06:10' }), at('13T19:02')), 409, /sudah dikirim/)
      expect(listReview(sql, at('13T19:03')).problems).toMatchObject([{ id, date: '2026-11-12', at: at('13T06:05').toISOString(), attendance: { check_out_at: null } }])
      expect(row(sql, aliceId)).toMatchObject([{ check_out_at: null }])
      expect(decideProblem(sql, 1, id, { status: 'dismissed', note: 'Sudah dibicarakan' }, at('13T20:00'))).toEqual({ id, status: 'dismissed' })
      refused(decideProblem(sql, 1, id, { status: 'resolved', note: '' }, at('13T20:01')), 409, /sudah ditangani/)
      expect(countReview(sql, at('13T20:02'))).toBe(0)
    })
  })

  it('refuses the future, the distant past, strangers, and a flood', async () => {
    const { aliceId } = await setupTeam()
    await run(({ sql }) => {
      refused(createProblem(sql, 1, report(), at('12T08:06')), 403, /karyawan/)
      refused(createProblem(sql, aliceId, report({ problem: 'forgot-in', at: '2026-11-12T09:00' }), at('12T08:06')), 422, /masa depan/)
      refused(createProblem(sql, aliceId, report({ problem: 'forgot-in', at: '2026-09-01T09:00' }), at('12T08:06')), 422, /45 hari/)
      for (const day of ['02', '03', '04', '05', '06']) expect(createProblem(sql, aliceId, report({ problem: 'forgot-in', at: `2026-11-${day}T08:00` }), at('12T08:06'))).toHaveProperty('id')
      refused(createProblem(sql, aliceId, report(), at('12T08:06')), 409, /5 laporan/)
    })
  })

  it('reads only what the forms send', () => {
    expect(parseOutside({ reason: 'duty' })).toEqual({ reason: 'duty', note: '' })
    for (const value of [null, 'duty', {}, { reason: 'x' }, { reason: 'other' }, { reason: 'other', note: '  ' }, { reason: 'gps', note: 'x'.repeat(501) }]) expect(parseOutside(value)).toBeNull()
    expect(parseProblem({ problem: 'location', attempts: 1e9, first_at: 'x' })).toMatchObject({ at: null, attempts: 9999, first_at: null })
    for (const value of [null, {}, { problem: 'x' }, { problem: 'forgot-out' }, { problem: 'forgot-in', at: '08:00' }, { problem: 'other' }, { problem: 'location', device: 'x'.repeat(101) }]) expect(parseProblem(value)).toBeNull()
  })
})

describe('the page Perlu dicek', () => {
  it('lists overtime an employee can no longer finish', async () => {
    const { aliceId } = await setupTeam()
    await run(({ sql }) => {
      startOvertime(sql, aliceId, near, 's', { instruction: 'x', detail: '' }, at('12T18:00'))
      expect(countReview(sql, at('13T13:00'))).toBe(0)
      expect(listReview(sql, at('13T15:00')).overtime).toMatchObject([{ user_id: aliceId, end_at: null }])
      expect(countReview(sql, at('13T15:00'))).toBe(1)
      expect(countReview(sql, new Date(at('13T15:00').getTime() + 60 * 86_400_000))).toBe(0)
    })
  })

  it('works over HTTP, for admins only, and keeps the photo with whoever may see it', async () => {
    const { admin, alice, bob } = await setupTeam()
    const send = (body: object) => punch('check-in', alice, { ...far, photo: jpegDataUrl(), ...body })
    expect((await send({})).status).toBe(403)
    expect((await send({ outside: { reason: 'other' } })).status).toBe(400)
    expect((await env.FILES.list()).objects).toHaveLength(0)
    const sent = await send({ outside: duty })
    expect(sent.status).toBe(201)
    const { requested: { id } } = await sent.json<Requested>()
    for (const [cookie, status] of [[alice, 200], [admin, 200], [bob, 404]] as const) expect((await call(`/api/requests/${id}/photo`, { cookie })).status).toBe(status)

    for (const path of ['/api/admin/review', '/api/admin/review/count']) expect((await call(path, { cookie: alice })).status).toBe(403)
    const decide = (cookie: string, body: object) => call(`/api/admin/review/requests/${id}`, { method: 'PUT', cookie, body })
    expect((await decide(alice, { status: 'approved' })).status).toBe(403)
    expect((await decide(admin, { status: 'rejected' })).status).toBe(400) // needs a reason
    expect(await (await call('/api/admin/review/count', { cookie: admin })).json()).toEqual({ count: 1 })
    const list = await (await call('/api/admin/review', { cookie: admin })).text()
    expect(list).not.toContain('attendance/') // no R2 key leaves the server
    expect((JSON.parse(list) as ReviewList).requests).toMatchObject([{ id, name: 'alice', distance_m: 1112, location_name: 'Kantor', reason: 'duty', photo: true, closing: null }])
    expect((await decide(admin, { status: 'approved', closing_id: null })).status).toBe(200)

    expect((await call(`/api/requests/${id}/photo`, { cookie: admin })).status).toBe(404) // it belongs to the attendance now
    const { record } = await (await call('/api/attendance/today', { cookie: alice })).json<{ record: AttendanceRecord }>()
    expect((await call(`/api/attendance/${record.id}/in`, { cookie: alice })).status).toBe(200)

    expect((await call('/api/problems', { method: 'POST', cookie: bob, body: { problem: 'camera', device: 'iPhone · Safari' } })).status).toBe(201)
    const { problems } = await (await call('/api/admin/review', { cookie: admin })).json<ReviewList>()
    expect((await call(`/api/admin/review/problems/${problems[0]!.id}`, { method: 'PUT', cookie: admin, body: { status: 'dismissed' } })).status).toBe(400)
    expect((await call(`/api/admin/review/problems/${problems[0]!.id}`, { method: 'PUT', cookie: admin, body: { status: 'resolved' } })).status).toBe(200)
    expect(await (await call('/api/admin/review/count', { cookie: admin })).json()).toEqual({ count: 0 })
  })

  it('deletes requests, reports, and photos with the account, also decided ones', async () => {
    const { admin, alice, aliceId } = await setupTeam()
    const { requested: { id } } = await (await punch('check-in', alice, { ...far, photo: jpegDataUrl(), outside: duty })).json<Requested>()
    await punch('check-out', alice, { ...far, photo: jpegDataUrl() })
    await call('/api/problems', { method: 'POST', cookie: alice, body: { problem: 'camera' } })
    expect((await env.FILES.list()).objects).toHaveLength(2)
    expect((await call(`/api/admin/users/${aliceId}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await env.FILES.list()).objects).toHaveLength(0)
    await run(({ sql }) => {
      expect(sql.exec('SELECT 1 FROM punch_requests WHERE id = ?', id).toArray()).toHaveLength(0)
      expect(sql.exec('SELECT 1 FROM problem_reports').toArray()).toHaveLength(0)
    })
  })
})
