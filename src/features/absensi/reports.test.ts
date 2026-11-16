import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AttendanceRecord, AttendanceRow, TodayStatus } from '@/features/attendance/contract'
import { REPORT } from '@/features/files/contract'
import type { ListPage } from '@/features/list/contract'
import { JPEG_BYTES, call, jpegDataUrl } from './test-helpers'
import { near, punch, setupTeam } from './team'

const stored = async () => (await env.FILES.list({ prefix: 'report/' })).objects.length
const report = (cookie: string, body: Record<string, unknown>) => call('/api/attendance/report', { method: 'POST', cookie, body })
const checkedIn = async () => {
  const team = await setupTeam()
  const record = await (await punch('check-in', team.alice, { ...near, photo: jpegDataUrl() })).json<AttendanceRecord>()
  return { ...team, id: record.id }
}

describe('work reports (optional)', () => {
  it('stores a start and an end report for the open check-in, and shows them on the record', async () => {
    const { alice } = await checkedIn()
    const start = await report(alice, { kind: 'start', note: 'Mulai bongkar muatan', photo: jpegDataUrl() })
    expect(start.status).toBe(201)
    expect(await start.json<AttendanceRecord>()).toMatchObject({ report_start: 'Mulai bongkar muatan', report_end: null })
    const end = await report(alice, { kind: 'end', photo: jpegDataUrl() }) // the note is optional
    expect(await end.json<AttendanceRecord>()).toMatchObject({ report_start: 'Mulai bongkar muatan', report_end: '' })
    expect(await stored()).toBe(2)
    const today = await (await call('/api/attendance/today', { cookie: alice })).json<TodayStatus>()
    expect(today.record).toMatchObject({ report_start: 'Mulai bongkar muatan', report_end: '' })
    const history = await (await call('/api/attendance', { cookie: alice })).json<ListPage<AttendanceRow>>()
    expect(history.items[0]).toMatchObject({ report_start: 'Mulai bongkar muatan', report_end: '' })
  })

  it('never blocks check-out: it works with no report, one, or both', async () => {
    const { alice } = await checkedIn()
    expect((await punch('check-out', alice, { ...near, photo: jpegDataUrl() })).status).toBe(200)
  })

  it('needs an open check-in, and each kind is sent once', async () => {
    const team = await setupTeam()
    expect((await report(team.alice, { kind: 'start', photo: jpegDataUrl() })).status).toBe(409) // not checked in yet
    await punch('check-in', team.alice, { ...near, photo: jpegDataUrl() })
    expect((await report(team.alice, { kind: 'start', photo: jpegDataUrl() })).status).toBe(201)
    expect((await report(team.alice, { kind: 'start', photo: jpegDataUrl() })).status).toBe(409)
    await punch('check-out', team.alice, { ...near, photo: jpegDataUrl() })
    const late = await report(team.alice, { kind: 'end', photo: jpegDataUrl() })
    expect(late.status).toBe(409)
    expect((await late.json<{ error: string }>()).error).toMatch(/sebelum check-out/)
    expect(await stored()).toBe(1) // refused reports left no file
  })

  it('validates kind, note, and photo', async () => {
    const { alice } = await checkedIn()
    const big = new Uint8Array(REPORT.maxBytes + 1); big.set([0xff, 0xd8, 0xff])
    for (const body of [
      { kind: 'middle', photo: jpegDataUrl() }, { photo: jpegDataUrl() }, { kind: 'start', note: 'x'.repeat(501), photo: jpegDataUrl() }, { kind: 'start', note: 5, photo: jpegDataUrl() },
      { kind: 'start' }, { kind: 'start', photo: 'foto' }, { kind: 'start', photo: jpegDataUrl(big) }, { kind: 'start', photo: `data:image/jpeg;base64,${btoa('<html>')}` },
    ]) expect((await report(alice, body)).status).toBe(400)
    expect(await stored()).toBe(0)
    expect((await report(alice, { kind: 'start', note: 'x'.repeat(500), photo: jpegDataUrl() })).status).toBe(201)
  })

  it('is for employees with a login', async () => {
    const { admin } = await setupTeam()
    expect((await report(admin, { kind: 'start', photo: jpegDataUrl() })).status).toBe(403)
    expect((await call('/api/attendance/report', { method: 'POST', body: { kind: 'start', photo: jpegDataUrl() } })).status).toBe(401)
  })

  it('serves a report photo to the owner and admins only', async () => {
    const { admin, alice, bob, id } = await checkedIn()
    await report(alice, { kind: 'end', note: 'Selesai', photo: jpegDataUrl() })
    const own = await call(`/api/attendance/${id}/report-end`, { cookie: alice })
    expect(own.status).toBe(200)
    expect(new Uint8Array(await own.arrayBuffer())).toEqual(JPEG_BYTES)
    expect((await call(`/api/attendance/${id}/report-end`, { cookie: admin })).status).toBe(200)
    expect((await call(`/api/attendance/${id}/report-end`, { cookie: bob })).status).toBe(404)
    expect((await call(`/api/attendance/${id}/report-start`, { cookie: alice })).status).toBe(404) // never sent
    expect((await call(`/api/attendance/${id}/report-end`)).status).toBe(401)
    expect((await call(`/api/attendance/${id}/report-middle`, { cookie: alice })).status).toBe(400)
  })
})
