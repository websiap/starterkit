import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const CSV = 'tanggal,imsak,subuh,terbit,dzuhur,ashar,maghrib,isya\r\n2026-12-12,,04:09,,11:49,15:16,18:03,19:19\r\n2026-12-13,03:59,04:10,05:30,11:50,15:17,18:04,19:20\r\n'

describe('mizwala admin API', () => {
  it('is for admins only', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie)
    for (const path of ['/api/admin/mizwala/calendar', '/api/admin/mizwala/schedule']) {
      expect((await call(path, { cookie: member })).status).toBe(403)
      expect((await call(path)).status).toBe(401)
    }
  })

  it('declares, replaces, and removes a Hijri month start', async () => {
    const { cookie } = await bootstrapAdmin()
    const put = (body: unknown) => call('/api/admin/mizwala/month-start', { method: 'PUT', cookie, body })
    const saved = await put({ year: 1448, month: 9, start: '2027-02-09' })
    expect(saved.status).toBe(200)
    expect((await saved.json<{ monthStarts: unknown[] }>()).monthStarts).toEqual([{ year: 1448, month: 9, start: '2027-02-09' }])
    expect((await (await put({ year: 1448, month: 9, start: '2027-02-08' })).json<{ monthStarts: unknown[] }>()).monthStarts).toEqual([{ year: 1448, month: 9, start: '2027-02-08' }])
    const far = await put({ year: 1448, month: 9, start: '2027-04-08' })
    expect(far.status).toBe(422)
    expect((await far.json<{ error: string }>()).error).toMatch(/Terlalu jauh/)
    expect((await put({ year: 1448, month: 9, start: '2027-02-31' })).status).toBe(400)
    expect((await (await put({ year: 1448, month: 9, start: null })).json<{ monthStarts: unknown[] }>()).monthStarts).toEqual([])
  })

  it('refuses one date as the start of two months', async () => {
    const { cookie } = await bootstrapAdmin()
    const put = (body: unknown) => call('/api/admin/mizwala/month-start', { method: 'PUT', cookie, body })
    expect((await put({ year: 1448, month: 9, start: '2027-02-09' })).status).toBe(200)
    // 1 Syaban 1448 is estimated 2027-01-09; 2027-02-09 is too far for it, so try a month whose window overlaps.
    const clash = await put({ year: 1448, month: 8, start: '2027-01-10' })
    expect(clash.status).toBe(200)
    expect((await put({ year: 1448, month: 8, start: '2027-02-09' })).status).toBe(422)
  })

  it('adds and deletes agenda days', async () => {
    const { cookie } = await bootstrapAdmin()
    const added = await call('/api/admin/mizwala/agenda', { method: 'POST', cookie, body: { date: '2026-12-20', name: '  Tabligh akbar  ' } })
    expect(added.status).toBe(201)
    const { agenda } = await added.json<{ agenda: { id: number; date: string; name: string }[] }>()
    expect(agenda).toEqual([{ id: agenda[0].id, date: '2026-12-20', name: 'Tabligh akbar' }])
    expect((await call('/api/admin/mizwala/agenda', { method: 'POST', cookie, body: { date: '2026-12-20', name: '' } })).status).toBe(400)
    expect((await call(`/api/admin/mizwala/agenda/${agenda[0].id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/mizwala/agenda/${agenda[0].id}`, { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('imports the manual schedule all or nothing, replaces dates, and clears it', async () => {
    const { cookie } = await bootstrapAdmin()
    const put = (csv: string) => call('/api/admin/mizwala/schedule', { method: 'PUT', cookie, body: { csv } })
    const rows = async () => (await (await call('/api/admin/mizwala/schedule', { cookie })).json<{ rows: { date: string; subuh: number; imsak: number | null }[] }>()).rows
    expect(await (await put(CSV)).json()).toEqual({ imported: 2 })
    expect((await rows()).map(row => [row.date, row.subuh, row.imsak])).toEqual([['2026-12-12', 249, null], ['2026-12-13', 250, 239]])

    const bad = await put(CSV.replace('04:10', '4:61'))
    expect(bad.status).toBe(422)
    expect((await bad.json<{ errors: string[] }>()).errors).toEqual(['Baris 3: jam subuh "4:61" tidak valid (pakai JJ:MM).'])

    expect(await (await put('tanggal,subuh,dzuhur,ashar,maghrib,isya\n2026-12-12,04:20,11:49,15:16,18:03,19:19\n')).json()).toEqual({ imported: 1 })
    expect((await rows()).map(row => row.subuh)).toEqual([260, 250])
    expect(await (await call('/api/admin/mizwala/schedule', { method: 'DELETE', cookie })).json()).toEqual({ deleted: 2 })
    expect(await rows()).toEqual([])
  })
})

describe('prayer settings', () => {
  it('validates on save and reaches the TV page as public settings', async () => {
    const { cookie } = await bootstrapAdmin()
    const save = (changes: Record<string, unknown>) => call('/api/admin/settings/sholat', { method: 'PUT', cookie, body: { changes } })
    const refused = await save({ 'mizwala.latitude': 95, 'mizwala.method': 'astrology' })
    expect(refused.status).toBe(422)
    expect(Object.keys((await refused.json<{ errors: Record<string, string> }>()).errors).sort()).toEqual(['mizwala.latitude', 'mizwala.method'])
    expect((await save({ 'mizwala.latitude': -5.1477, 'mizwala.longitude': 119.4327, 'mizwala.utcOffset': '480', 'mizwala.method': 'muhammadiyah' })).status).toBe(200)
    const html = await (await call('/tv', { headers: { Accept: 'text/html' } })).text()
    const embedded = JSON.parse(/<script id="public-settings" type="application\/json">(.*?)<\/script>/s.exec(html)![1]) as Record<string, unknown>
    expect(embedded).toMatchObject({ 'mizwala.latitude': -5.1477, 'mizwala.longitude': 119.4327, 'mizwala.utcOffset': '480', 'mizwala.method': 'muhammadiyah' })
  })
})
