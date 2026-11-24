import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import type { KioskDevice, KioskState } from './contract'
import { describeAgent, normalizeCode } from './kiosk'
import { api, json, newBranch, newStaff, newTeacher, teacherSession, withSql } from './test-support'
import { tokensFor, windowOf } from './token'

type A = Awaited<ReturnType<typeof api>>

/** A screen asking for a code: its cookie and the code it shows. */
async function screen(agent = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/121.0 Safari/537.36') {
  const response = await call('/api/kiosk/pair', { method: 'POST', body: {}, headers: { 'User-Agent': agent } })
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  const body = await json<{ status: string; code: string; expiresAt: string; error?: string }>(response)
  return { response, cookie, body }
}
const state = async (cookie: string) => json<KioskState>(await call('/api/kiosk/state', { cookie }))
const approve = (a: A, body: unknown, cookie = a.admin) => a.post('/api/bimbel/kiosks/approve', body, cookie)

describe('pairing a screen (TC-16)', () => {
  it('goes new → pending → paired, and the token it shows is accepted for that branch only', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    const teacher = await newTeacher(a, [one, two])
    const guru = await teacherSession(a, teacher.id, 'bu-sari')

    expect(await state('')).toEqual({ status: 'new' })
    expect(await state('bimbel_kiosk=' + 'a'.repeat(64))).toEqual({ status: 'new' })
    const { response, cookie, body } = await screen()
    expect(response.status).toBe(200)
    const setCookie = response.headers.get('set-cookie')!
    expect(setCookie).toMatch(/HttpOnly/i); expect(setCookie).toMatch(/Secure/i); expect(setCookie).toMatch(/SameSite=Strict/i); expect(setCookie).toMatch(/Path=\//i); expect(setCookie).toMatch(/Max-Age=34560000/i)
    expect(cookie).toMatch(/^bimbel_kiosk=[a-f0-9]{64}$/)
    expect(body.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
    expect(new Date(body.expiresAt).getTime() - Date.now()).toBeGreaterThan(9 * 60_000)
    expect(await state(cookie)).toMatchObject({ status: 'pending', code: body.code })

    const lookup = await json<{ agent: string }>(await a.get(`/api/bimbel/kiosks/lookup?code=${body.code.slice(0, 4).toLowerCase()}-${body.code.slice(4).toLowerCase()}`))
    expect(lookup.agent).toBe('Chrome 121 · Linux')
    const approved = await approve(a, { code: ` ${body.code.slice(0, 4)}-${body.code.slice(4).toLowerCase()} `, branchId: one, name: 'Meja depan' })
    expect(approved.status).toBe(201)
    expect(await json<KioskDevice>(approved)).toMatchObject({ name: 'Meja depan', branchId: one, branchName: 'Cabang AAA', approvedBy: 'owner', revoked: false })

    const paired = await state(cookie)
    expect(paired).toMatchObject({ status: 'paired', device: 'Meja depan', branch: 'Cabang AAA', today: expect.any(String), counts: { arrived: 0, left: 0 } })
    if (paired.status !== 'paired') throw new Error('not paired')
    expect(paired.token).toMatch(/^[A-Z2-7]{10}$/); expect(paired.code).toMatch(/^\d{6}$/)
    expect(new Date(paired.windowEndsAt).getTime()).toBeGreaterThan(Date.now())
    expect(JSON.stringify(paired)).not.toMatch(/[a-f0-9]{64}/)

    expect((await a.post('/api/bimbel/attendance/scan', { branchId: two, token: paired.token }, guru)).status).toBe(400)
    const scanned = await a.post('/api/bimbel/attendance/scan', { branchId: one, token: paired.token }, guru)
    expect(scanned.status).toBe(200)
    expect(await json(scanned)).toMatchObject({ action: 'check_in', branchName: 'Cabang AAA' })
    expect((await state(cookie) as { counts: { arrived: number } }).counts.arrived).toBe(1)
    // The pending request is gone, and the code cannot be used again.
    expect((await approve(a, { code: body.code, branchId: one, name: 'Lagi' })).status).toBe(404)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_kiosk_pairings').toArray().length)).toBe(0)
  })

  it('refuses a wrong, expired or already used code and pairs nothing', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const { cookie, body } = await screen()
    for (const code of ['ZZZZZZZZ', '', 'abc']) expect((await approve(a, { code, branchId: branch, name: 'X' })).status, code).toBe(404)
    expect((await a.get('/api/bimbel/kiosks/lookup?code=NOPE2345')).status).toBe(404)
    expect((await approve(a, { code: body.code, branchId: branch, name: '' })).status).toBe(400)
    expect((await approve(a, { code: body.code, branchId: 999, name: 'X' })).status).toBe(404)
    expect((await approve(a, { code: body.code, name: 'X' })).status).toBe(400)
    await withSql(sql => sql.exec("UPDATE bimbel_kiosk_pairings SET expires_at = '2000-01-01T00:00:00.000Z'"))
    expect((await approve(a, { code: body.code, branchId: branch, name: 'Meja' })).status).toBe(404)
    expect(await state(cookie)).toEqual({ status: 'new' })
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_kiosks').toArray().length)).toBe(0)
    // An inactive branch is refused too.
    const second = await screen()
    await a.put(`/api/bimbel/branches/${branch}`, { code: 'AAA', name: 'A', active: false })
    expect((await approve(a, { code: second.body.code, branchId: branch, name: 'Meja' })).status).toBe(409)
  })

  it('refuses the 101st pending request, and a call never reuses a secret', async () => {
    await api()
    const cookies = new Set<string>()
    for (let i = 0; i < 100; i++) cookies.add((await screen()).cookie)
    expect(cookies.size).toBe(100)
    const refused = await screen()
    expect(refused.response.status).toBe(429)
    expect(refused.body.error).toBe('Terlalu banyak permintaan pemasangan. Coba lagi beberapa menit lagi.')
    expect(refused.cookie).toBe('')
    await withSql(sql => sql.exec("UPDATE bimbel_kiosk_pairings SET expires_at = '2000-01-01T00:00:00.000Z'"))
    expect((await screen()).response.status).toBe(200)
  })

  it('shows the screen of a deactivated branch as such, and a revoked device gets a new code', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const { cookie, body } = await screen()
    const device = await json<KioskDevice>(await approve(a, { code: body.code, branchId: branch, name: 'Meja' }))
    expect((await state(cookie)).status).toBe('paired')
    await a.put(`/api/bimbel/branches/${branch}`, { code: 'AAA', name: 'A', active: false })
    expect(await state(cookie)).toEqual({ status: 'branch_inactive' })
    await a.put(`/api/bimbel/branches/${branch}`, { code: 'AAA', name: 'A', active: true })
    expect((await a.del(`/api/bimbel/kiosks/${device.id}`)).status).toBe(200)
    expect(await state(cookie)).toEqual({ status: 'new' })
    expect((await a.del(`/api/bimbel/kiosks/${device.id}`)).status).toBe(200) // idempotent
    // Its old cookie never works again; the screen asks for a new code and gets a new secret.
    const again = await screen()
    expect(again.cookie).not.toBe(cookie)
    expect(await state(cookie)).toEqual({ status: 'new' })
    expect(await json<{ items: KioskDevice[] }>(await a.get('/api/bimbel/kiosks'))).toMatchObject({ items: [{ revoked: true }] })
    expect(await withSql(sql => sql.exec<{ action: string }>("SELECT action FROM bimbel_audit WHERE action LIKE 'Kiosk%' ORDER BY id").toArray().map(row => row.action))).toEqual(['Kiosk dipasangkan', 'Kiosk dicabut'])
  })

  it('moves last seen at most once a minute and writes nothing for an unknown hash', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const { cookie, body } = await screen()
    await approve(a, { code: body.code, branchId: branch, name: 'Meja' })
    const seen = () => withSql(sql => sql.exec<{ last_seen_at: string | null }>('SELECT last_seen_at FROM bimbel_kiosks').one().last_seen_at)
    expect(await seen()).toBeNull()
    await state(cookie)
    const first = await seen()
    expect(first).not.toBeNull()
    await state(cookie)
    expect(await seen()).toBe(first)
    await withSql(sql => sql.exec("UPDATE bimbel_kiosks SET last_seen_at = '2000-01-01T00:00:00.000Z'"))
    await state(cookie)
    expect((await seen())! > '2020').toBe(true)
    await state('bimbel_kiosk=' + 'b'.repeat(64))
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_kiosk_pairings').toArray().length)).toBe(0)
  })
})

describe('who may pair, list and revoke', () => {
  it('lets a branch admin work only with their own branch’s devices', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    const cookie = await newStaff(a, 'admin-a', one)
    const s1 = await screen(); const s2 = await screen(); const s3 = await screen()
    expect((await approve(a, { code: s1.body.code, name: 'Punya A' }, cookie)).status).toBe(201)
    expect((await approve(a, { code: s2.body.code, branchId: two, name: 'Punya B?' }, cookie)).status).toBe(403)
    expect(await state(s2.cookie)).toMatchObject({ status: 'pending' })
    const other = await json<KioskDevice>(await approve(a, { code: s3.body.code, branchId: two, name: 'Punya B' }))
    expect((await json<{ items: KioskDevice[] }>(await a.get('/api/bimbel/kiosks', cookie))).items.map(item => item.name)).toEqual(['Punya A'])
    expect((await a.get(`/api/bimbel/kiosks?cabang=${two}`, cookie)).status).toBe(404)
    expect((await a.del(`/api/bimbel/kiosks/${other.id}`, cookie)).status).toBe(404)
    expect((await state(s3.cookie)).status).toBe('paired')
    expect((await json<{ items: KioskDevice[] }>(await a.get('/api/bimbel/kiosks'))).items.map(item => item.name).sort()).toEqual(['Punya A', 'Punya B'])
    expect((await a.del(`/api/bimbel/kiosks/${other.id}`)).status).toBe(200)
  })

  it('refuses a teacher and an unlinked member', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    const guru = await teacherSession(a, teacher.id, 'bu-sari')
    const nobody = (await a.member('nobody')).cookie
    const { body } = await screen()
    for (const cookie of [guru, nobody]) {
      expect((await approve(a, { code: body.code, branchId: branch, name: 'X' }, cookie)).status).toBe(403)
      expect((await a.get('/api/bimbel/kiosks', cookie)).status).toBe(403)
      expect((await a.get(`/api/bimbel/kiosks/lookup?code=${body.code}`, cookie)).status).toBe(403)
      expect((await a.del('/api/bimbel/kiosks/1', cookie)).status).toBe(403)
    }
    expect((await call('/api/bimbel/kiosks')).status).toBe(401)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_kiosks').toArray().length)).toBe(0)
  })

  it('never lets the kiosk cookie open another route', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const { cookie, body } = await screen()
    await approve(a, { code: body.code, branchId: branch, name: 'Meja' })
    for (const path of ['/api/bimbel/me', '/api/bimbel/students', '/api/bimbel/kiosks', '/api/auth/me']) {
      const response = await call(path, { cookie })
      expect([401, 200], path).toContain(response.status)
      if (path !== '/api/auth/me') expect(response.status, path).toBe(401)
      else expect(JSON.stringify(await response.json())).not.toContain('"user":{')
    }
  })

  it('never puts qr_secret in an answer and rotating it stops old tokens', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const teacher = await newTeacher(a, [branch])
    const guru = await teacherSession(a, teacher.id, 'bu-sari')
    const { cookie, body } = await screen()
    await approve(a, { code: body.code, branchId: branch, name: 'Meja' })
    const secret = await withSql(sql => sql.exec<{ qr_secret: string }>('SELECT qr_secret FROM bimbel_branches').one().qr_secret)
    const answers = [JSON.stringify(await state(cookie)), await (await a.get('/api/bimbel/kiosks')).text(), await (await a.get('/api/bimbel/branches')).text(), await (await a.get('/api/bimbel/me', guru)).text()]
    for (const answer of answers) expect(answer).not.toContain(secret)
    const old = (await state(cookie)) as { token: string }
    const cabang = await newStaff(a, 'admin-a', branch)
    expect((await a.post(`/api/bimbel/branches/${branch}/qr-secret`, {}, cabang)).status).toBe(403)
    expect((await a.post(`/api/bimbel/branches/${branch}/qr-secret`, {})).status).toBe(200)
    expect((await a.post('/api/bimbel/branches/999/qr-secret', {})).status).toBe(404)
    expect((await a.post('/api/bimbel/attendance/scan', { branchId: branch, token: old.token }, guru)).status).toBe(400)
    const fresh = (await state(cookie)) as { token: string }
    expect(fresh.token).not.toBe(old.token)
    expect((await a.post('/api/bimbel/attendance/scan', { branchId: branch, token: fresh.token }, guru)).status).toBe(200)
    expect(secret).not.toBe(await withSql(sql => sql.exec<{ qr_secret: string }>('SELECT qr_secret FROM bimbel_branches').one().qr_secret))
    expect(tokensFor).toBeTypeOf('function'); expect(windowOf(0, 30)).toBe(0)
  })
})

describe('helpers', () => {
  it('reads a typed code in any case, ignoring dashes and spaces, and describes a browser briefly', () => {
    expect(normalizeCode(' ab-cd 23-4k ')).toBe('ABCD234K')
    expect(describeAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/122.0 Mobile Safari/537.36')).toBe('Chrome 122 · Android')
    expect(describeAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605 Version/17.1 Safari/605')).toBe('Safari 17 · macOS')
    expect(describeAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/121 Edg/121.0')).toBe('Edge 121 · Windows')
    expect(describeAgent('').length).toBeLessThanOrEqual(120)
  })
})
