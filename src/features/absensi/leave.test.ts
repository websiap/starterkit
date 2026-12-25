import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Position, TodayStatus } from '@/features/attendance/contract'
import { checkIn } from '@/features/attendance/server'
import type { Failure } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'
import type { AdminLeaveRequest, LeaveRequest } from '@/features/leave/contract'
import { ATTACHMENT } from '@/features/files/contract'
import { JPEG_BYTES, call, jpegDataUrl } from './test-helpers'
import { near, setupTeam } from './team'

const request = { type: 'sick', start_date: '2026-11-09', end_date: '2026-11-11', reason: 'Demam' }
const submit = (cookie: string, body: Record<string, unknown> = {}) => call('/api/leave', { method: 'POST', cookie, body: { ...request, ...body } })
const decide = (cookie: string, id: number, status: unknown) => call(`/api/admin/leave/${id}`, { method: 'PUT', cookie, body: { status } })
const leaveFiles = async () => (await env.FILES.list({ prefix: 'leave/' })).objects.length
const at = (time: string, day: string) => new Date(`${day}T${time}:00Z`)

async function filed(cookie: string, body: Record<string, unknown> = {}) {
  const response = await submit(cookie, body)
  expect(response.status).toBe(201)
  return response.json<LeaveRequest>()
}

describe('filing a request', () => {
  it('creates a pending request, with or without an attachment', async () => {
    const { alice } = await setupTeam()
    const plain = await filed(alice)
    expect(plain).toMatchObject({ ...request, status: 'pending', has_attachment: false, decided_at: null })
    expect(plain).not.toHaveProperty('username')
    const withFile = await filed(alice, { type: 'annual', start_date: '2026-12-01', end_date: '2026-12-01', attachment: jpegDataUrl() })
    expect(withFile).toMatchObject({ type: 'annual', has_attachment: true })
    expect(await leaveFiles()).toBe(1)
  })

  it('validates type, dates, length of stay, and reason', async () => {
    const { alice } = await setupTeam()
    for (const body of [
      { type: 'holiday' }, { type: undefined }, { start_date: '2026-02-30' }, { start_date: '2026-13-45' }, { end_date: '2026-00-10' }, { start_date: 'besok' }, { end_date: '2026-11-08' },
      { start_date: '2026-11-01', end_date: '2027-03-01' }, { reason: '   ' }, { reason: 'x'.repeat(1001) }, { reason: 5 },
    ]) expect((await submit(alice, body)).status).toBe(400)
    expect((await submit(alice, { start_date: '2026-11-01', end_date: '2026-01-30' })).status).toBe(400) // ends before it starts
    expect((await submit(alice, { start_date: '2026-09-01', end_date: '2026-11-29' })).status).toBe(201) // exactly 90 days, the longest allowed
  })

  it('accepts only a JPEG image attachment within the size limit', async () => {
    const { alice } = await setupTeam()
    const big = new Uint8Array(ATTACHMENT.maxBytes + 1); big.set([0xff, 0xd8, 0xff])
    const ok = new Uint8Array(ATTACHMENT.maxBytes); ok.set([0xff, 0xd8, 0xff])
    for (const attachment of ['', 'dokumen.pdf', `data:application/pdf;base64,${btoa('%PDF-1.4')}`, `data:image/jpeg;base64,${btoa('<html>')}`, jpegDataUrl(big)]) {
      expect((await submit(alice, { attachment })).status).toBe(400)
    }
    expect(await leaveFiles()).toBe(0)
    expect((await submit(alice, { attachment: jpegDataUrl(ok) })).status).toBe(201) // the largest allowed file still fits the 512 KiB body limit
    expect((await submit(alice, { start_date: '2027-01-01', end_date: '2027-01-01', attachment: null })).status).toBe(201)
  })

  it('refuses overlapping requests, but a rejected one frees the dates', async () => {
    const { admin, alice, bob } = await setupTeam()
    const first = await filed(alice)
    expect((await submit(alice, { start_date: '2026-11-11', end_date: '2026-11-12', attachment: jpegDataUrl() })).status).toBe(409)
    expect(await leaveFiles()).toBe(0) // the refused request left no file
    expect((await submit(alice, { start_date: '2026-11-12', end_date: '2026-11-12' })).status).toBe(201)
    expect((await submit(bob)).status).toBe(201) // another employee, same dates
    await decide(admin, first.id, 'rejected')
    expect((await submit(alice, { start_date: '2026-11-10', end_date: '2026-11-10' })).status).toBe(201)
  })

  it('is for employees only, and needs a login', async () => {
    const { admin } = await setupTeam()
    expect((await submit(admin)).status).toBe(403) // an admin has no employee profile
    expect((await call('/api/leave', { method: 'POST', body: request })).status).toBe(401)
    expect((await call('/api/leave')).status).toBe(401)
  })
})

describe('own history', () => {
  it('lists only the caller’s requests, newest first, with filters', async () => {
    const { alice, bob } = await setupTeam()
    await filed(alice, { start_date: '2026-11-01', end_date: '2026-11-01', reason: 'Satu' })
    await filed(alice, { type: 'annual', start_date: '2026-12-01', end_date: '2026-12-02', reason: 'Dua' })
    await filed(bob, { reason: 'Milik bob' })
    const reasons = async (query = '') => (await (await call(`/api/leave${query}`, { cookie: alice })).json<ListPage<LeaveRequest>>()).items.map((r) => r.reason)
    expect(await reasons()).toEqual(['Dua', 'Satu'])
    expect(await reasons('?type=annual')).toEqual(['Dua'])
    expect(await reasons('?status=approved')).toEqual([])
    expect(await reasons('?sort=start_date')).toEqual(['Satu', 'Dua'])
  })
})

describe('withdrawing a request', () => {
  const withdraw = (cookie: string, id: number | string) => call(`/api/leave/${id}`, { method: 'DELETE', cookie })

  it('removes a pending request with its attachment and frees the dates', async () => {
    const { alice } = await setupTeam()
    const leave = await filed(alice, { attachment: jpegDataUrl() })
    expect(await leaveFiles()).toBe(1)
    expect((await withdraw(alice, leave.id)).status).toBe(200)
    expect(await leaveFiles()).toBe(0)
    expect((await (await call('/api/leave', { cookie: alice })).json<ListPage<LeaveRequest>>()).total).toBe(0)
    expect((await withdraw(alice, leave.id)).status).toBe(404)
    expect((await submit(alice)).status).toBe(201)
  })

  it('is only for the owner, and only before the decision', async () => {
    const { admin, alice, bob } = await setupTeam()
    const leave = await filed(alice)
    expect((await withdraw(bob, leave.id)).status).toBe(404)
    expect((await withdraw(admin, leave.id)).status).toBe(404)
    expect((await call(`/api/leave/${leave.id}`, { method: 'DELETE' })).status).toBe(401)
    expect((await withdraw(alice, 'abc')).status).toBe(400)
    await decide(admin, leave.id, 'approved')
    expect((await withdraw(alice, leave.id)).status).toBe(409)
  })
})

describe('admin review', () => {
  it('lists with employee names and filters by status and search', async () => {
    const { admin, alice, bob } = await setupTeam()
    const a = await filed(alice, { reason: 'Demam' })
    await filed(bob, { reason: 'Keluarga' })
    await decide(admin, a.id, 'approved')
    const list = (query = '') => call(`/api/admin/leave${query}`, { cookie: admin }).then((r) => r.json<ListPage<AdminLeaveRequest>>())
    expect((await list()).items.map((r) => r.name).sort()).toEqual(['alice', 'bob'])
    expect((await list('?status=pending')).items.map((r) => r.username)).toEqual(['bob'])
    expect((await list('?status=approved')).items[0]).toMatchObject({ username: 'alice', status: 'approved' })
    expect((await list('?q=ali')).total).toBe(1)
    expect((await list('?sort=name&status=pending,approved')).items.map((r) => r.name)).toEqual(['alice', 'bob'])
  })

  it('approves or rejects a pending request once', async () => {
    const { admin, alice } = await setupTeam()
    const leave = await filed(alice)
    const approved = await decide(admin, leave.id, 'approved')
    expect(approved.status).toBe(200)
    expect(await approved.json<AdminLeaveRequest>()).toMatchObject({ status: 'approved', decided_at: expect.any(String) })
    expect((await decide(admin, leave.id, 'rejected')).status).toBe(409)
    expect((await decide(admin, 999, 'approved')).status).toBe(404)
    for (const status of ['pending', 'maybe', undefined, 1]) expect((await decide(admin, leave.id, status)).status).toBe(400)
    expect((await call('/api/admin/leave/abc', { method: 'PUT', cookie: admin, body: { status: 'approved' } })).status).toBe(400)
  })

  it('takes back an approval, which frees the dates for check-in and a new request', async () => {
    const { admin, alice, aliceId } = await setupTeam()
    const cancel = (cookie: string, id: number | string) => call(`/api/admin/leave/${id}/approval`, { method: 'DELETE', cookie })
    const leave = await filed(alice)
    expect((await cancel(admin, leave.id)).status).toBe(409) // still pending: there is no approval
    await decide(admin, leave.id, 'approved')
    expect((await cancel(alice, leave.id)).status).toBe(403)
    const cancelled = await cancel(admin, leave.id)
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json<AdminLeaveRequest>()).toMatchObject({ id: leave.id, status: 'rejected', decided_at: expect.any(String) })
    expect((await cancel(admin, leave.id)).status).toBe(409)
    expect((await cancel(admin, 999)).status).toBe(404)
    expect((await cancel(admin, 'abc')).status).toBe(400)
    expect(await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => checkIn(state.storage.sql, aliceId, near, 'attendance/test.jpg', at('03:00', '2026-11-09')))).not.toHaveProperty('error')
    expect((await submit(alice)).status).toBe(201)
  })

  it('keeps the admin routes admin-only', async () => {
    const { alice } = await setupTeam()
    const leave = await filed(alice)
    expect((await call('/api/admin/leave', { cookie: alice })).status).toBe(403)
    expect((await decide(alice, leave.id, 'approved')).status).toBe(403)
    expect((await call('/api/admin/leave')).status).toBe(401)
  })
})

describe('attachment access', () => {
  it('lets the owner and admins read it, and nobody else', async () => {
    const { admin, alice, bob } = await setupTeam()
    const leave = await filed(alice, { attachment: jpegDataUrl() })
    const own = await call(`/api/leave/${leave.id}/attachment`, { cookie: alice })
    expect(own.status).toBe(200)
    expect(own.headers.get('content-type')).toBe('image/jpeg')
    expect(new Uint8Array(await own.arrayBuffer())).toEqual(JPEG_BYTES)
    expect((await call(`/api/leave/${leave.id}/attachment`, { cookie: admin })).status).toBe(200)
    expect((await call(`/api/leave/${leave.id}/attachment`, { cookie: bob })).status).toBe(404)
    expect((await call(`/api/leave/${leave.id}/attachment`)).status).toBe(401)
    const without = await filed(alice, { start_date: '2027-02-01', end_date: '2027-02-01' })
    expect((await call(`/api/leave/${without.id}/attachment`, { cookie: alice })).status).toBe(404)
    expect((await call('/api/leave/abc/attachment', { cookie: alice })).status).toBe(400)
  })

  it('never exposes object keys', async () => {
    const { admin, alice } = await setupTeam()
    await filed(alice, { attachment: jpegDataUrl() })
    const text = (await (await call('/api/leave', { cookie: alice })).text()) + (await (await call('/api/admin/leave', { cookie: admin })).text())
    expect(text).not.toMatch(/leave\/[0-9a-f-]{36}\.jpg/)
  })
})

describe('approved leave and attendance', () => {
  const run = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
  const photo = 'attendance/test.jpg'
  const position: Position = near

  it('refuses check-in on the days an approved leave covers, and only those', async () => {
    const { admin, alice, aliceId } = await setupTeam()
    const leave = await filed(alice) // 2026-11-09 to 2026-11-11
    // Pending leave does not block anything.
    expect(await run((sql) => checkIn(sql, aliceId, position, photo, at('03:00', '2026-11-09')))).not.toHaveProperty('error')
    await run((sql) => sql.exec('DELETE FROM attendance'))
    await decide(admin, leave.id, 'approved')
    for (const day of ['2026-11-09', '2026-11-10', '2026-11-11']) {
      const result = await run((sql) => checkIn(sql, aliceId, position, photo, at('03:00', day))) as Failure
      expect(result).toMatchObject({ status: 409 })
      expect(result.error).toMatch(/sakit.*sampai 2026-11-11/)
    }
    expect(await run((sql) => checkIn(sql, aliceId, position, photo, at('03:00', '2026-11-08')))).not.toHaveProperty('error')
    expect(await run((sql) => checkIn(sql, aliceId, position, photo, at('03:00', '2026-11-12')))).not.toHaveProperty('error')
  })

  it('shows the leave in today’s status, for the local date', async () => {
    const { admin, alice } = await setupTeam()
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
    const leave = await filed(alice, { type: 'annual', start_date: today, end_date: today })
    const status = async () => (await (await call('/api/attendance/today', { cookie: alice })).json<TodayStatus>()).leave
    expect(await status()).toBeNull()
    await decide(admin, leave.id, 'approved')
    expect(await status()).toEqual({ type: 'annual', end_date: today })
    const blocked = await call('/api/attendance/check-in', { method: 'POST', cookie: alice, body: { ...near, photo: jpegDataUrl() } })
    expect(blocked.status).toBe(409)
    expect(await leaveFiles()).toBe(0)
  })
})
