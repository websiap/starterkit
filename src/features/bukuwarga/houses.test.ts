import { describe, expect, it } from 'vitest'
import type { AuditRow, HouseDetail, HouseRow } from './contract'
import { MONTH, month, withSql, world } from './test-support'

type List = { items: HouseRow[]; total: number }

describe('houses', () => {
  it('TC-02: one bad row saves nothing; the corrected list saves every row with its own code', async () => {
    const w = await world()
    const good = Array.from({ length: 60 }, (_, i) => ({ number: `B-${i + 1}`, rt: '02', headName: `Warga ${i + 1}`, phone: '', status: i ? '' : 'Kosong', billedFrom: '' }))
    const bad = [...good, { ...good[0]!, number: 'b-1' }, { number: '', headName: 'Tanpa nomor', phone: '12', status: 'x', billedFrom: 'Juli' }]
    const { issues } = await w.ok<{ issues: { row: number; field: string; message: string }[] }>('POST', '/houses/import', { records: bad })
    expect(issues.map(issue => `${issue.row}:${issue.field}`)).toEqual(['60:number', '61:number', '61:phone', '61:status', '61:billedFrom'])
    expect((await w.api('POST', '/houses/import', { records: bad, commit: true })).status).toBe(400)
    expect((await w.ok<List>('GET', '/houses')).total).toBe(0)
    expect(await w.ok('POST', '/houses/import', { records: good, commit: true })).toEqual({ created: 60 })
    const { items, total } = await w.ok<List>('GET', '/houses?size=100')
    expect(total).toBe(60)
    expect(new Set(items.map(house => house.code)).size).toBe(60)
    expect(items.every(house => /^[A-HJKMNP-Z2-9]{6}$/.test(house.code!))).toBe(true)
    expect(items.slice(0, 3).map(house => house.number)).toEqual(['B-1', 'B-2', 'B-3'])
    expect(items[0]!.status).toBe('kosong')
  })

  it('TC-03: refuses a number in use and an invalid phone, and stores the phone as 62…', async () => {
    const w = await world()
    expect((await w.house('A-01')).phone).toBe('6281234567890')
    expect(await w.api('POST', '/houses', { number: 'a-01', headName: 'Lain' })).toEqual({ status: 409, data: { error: 'Nomor rumah sudah dipakai.' } })
    expect((await w.api('POST', '/houses', { number: 'A-02', headName: 'Lain', phone: '021-555' })).data.error).toBe('Nomor WhatsApp tidak valid.')
    expect((await w.house('A-02', { phone: '' })).phone).toBe('')
  })

  it('TC-29: only the admin and the bendahara receive a code, also in the history', async () => {
    const w = await world()
    const { id, code } = await w.house('A-01')
    expect(code).toHaveLength(6)
    const replaced = await w.ok<HouseDetail>('POST', `/houses/${id}/code`, {})
    expect(replaced.code).not.toBe(code)
    for (const role of ['bendahara', 'ketua', 'sekretaris'] as const) {
      const { cookie } = await w.officer(role)
      const detail = await w.ok<HouseDetail>('GET', `/houses/${id}`, undefined, cookie), list = await w.ok<List>('GET', '/houses', undefined, cookie)
      const history = await w.ok<{ items: AuditRow[] }>('GET', '/history?size=100', undefined, cookie)
      const sees = role === 'bendahara'
      expect('code' in detail && 'code' in list.items[0]!).toBe(sees)
      expect(history.items.some(row => row.action === 'Kode rumah diganti')).toBe(sees)
      expect(JSON.stringify(history)).not.toContain(replaced.code)
    }
  })

  it('keeps the status of earlier months, archives, restores, and records each (TC-22)', async () => {
    const w = await world()
    const { id } = await w.house('A-01', { billedFrom: month(-3) })
    await w.ok('PUT', `/houses/${id}`, { number: 'A-01', headName: 'Baru', status: 'kosong', residents: [{ name: 'Dewi', relation: 'Istri', phone: '' }] })
    expect(await withSql(sql => sql.exec('SELECT from_month, status FROM bukuwarga_house_statuses ORDER BY from_month').toArray())).toEqual([{ from_month: '2000-01', status: 'dihuni' }, { from_month: MONTH, status: 'kosong' }])
    expect((await w.ok<HouseDetail>('POST', `/houses/${id}/archive`, { archived: true })).archivedAt).not.toBeNull()
    expect((await w.api('PUT', `/houses/${id}`, { number: 'A-01', headName: 'X' })).data.error).toBe('Rumah ini sudah diarsipkan.')
    expect((await w.ok<List>('GET', '/houses')).total).toBe(0)
    expect((await w.ok<List>('GET', '/houses?arsip=ya')).total).toBe(1)
    const back = await w.ok<HouseDetail>('POST', `/houses/${id}/archive`, { archived: false })
    expect(back).toMatchObject({ archivedAt: null, headName: 'Baru', residents: [{ name: 'Dewi' }] })
    const { items } = await w.ok<{ items: AuditRow[] }>('GET', '/history')
    expect(items.map(row => row.action)).toEqual(['Rumah dipulihkan', 'Rumah diarsipkan', 'Status rumah diubah'])
    expect(items[2]).toMatchObject({ subject: 'A-01', before: 'dihuni', by: 'owner' })
  })
})

it('records role changes, and an officer with history can only be disabled', async () => {
  const w = await world()
  const officer = await w.officer('sekretaris')
  const { items } = await w.ok<{ items: AuditRow[] }>('GET', '/history')
  expect(items[0]).toMatchObject({ action: 'Peran diubah', subject: 'sekretaris', before: 'Tanpa peran', after: 'Sekretaris' })
  const { id } = await w.house('A-01')
  await w.ok('POST', `/houses/${id}/archive`, { archived: true }, officer.cookie)
  const { call } = await import('../../../tests/helpers')
  expect((await call(`/api/admin/users/${officer.id}`, { method: 'DELETE', cookie: w.admin })).status).toBe(409)
})
