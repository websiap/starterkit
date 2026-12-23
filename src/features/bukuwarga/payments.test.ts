import { describe, expect, it } from 'vitest'
import type { AuditRow, DuesType, Grid, PaymentRow, Receipt } from './contract'
import { addDays } from './contract'
import { home } from './home'
import { arrears } from './ledger'
import { MONTH, TODAY, db, month, withSql, world } from './test-support'

const actions = async (w: Awaited<ReturnType<typeof world>>) => (await w.ok<{ items: AuditRow[] }>('GET', '/history?size=100')).items
/** Every table a payment touches, to prove that a refused one changed nothing. */
const money = () => withSql(sql => JSON.stringify(['payments', 'payment_lines', 'entries', 'cash_months', 'counters'].map(name => sql.exec(`SELECT * FROM bukuwarga_${name}`).toArray())) + JSON.stringify(sql.exec('SELECT paid FROM bukuwarga_houses').toArray()))

describe('kinds of dues', () => {
  it('TC-05: refuses past rates and dues, and a new rate leaves settled months settled', async () => {
    const w = await world(), type = await w.dues(), { id } = await w.house('A-01', { billedFrom: month(-1) })
    await w.pay(id, 50_000)
    expect(await w.api('POST', `/dues/types/${type}/rates`, { from: month(-1), amount: 1, vacantAmount: 0 })).toEqual({ status: 400, data: { error: 'Tarif baru hanya bisa berlaku mulai bulan ini atau sesudahnya.' } })
    expect((await w.api('POST', '/dues/types', { name: 'Lama', kind: 'monthly', startMonth: month(-1), amount: 1, vacantAmount: 0 })).data.error).toBe('Iuran baru hanya bisa dimulai bulan ini atau sesudahnya.')
    await w.pay(id, 50_000)
    expect((await w.owes(id)).arrears).toBe(0)
    await w.ok('POST', `/dues/types/${type}/rates`, { from: MONTH, amount: 75_000, vacantAmount: 0 })
    const dues = await w.owes(id)
    expect(dues.arrears).toBe(0)
    expect(dues.ahead[0]!.items[0]!.left).toBe(75_000)
    expect((await actions(w))[0]).toMatchObject({ action: 'Tarif diubah', before: 'Rp50.000, kosong Rp20.000' })
  })

  it('ends, archives, and deletes only what nobody paid', async () => {
    const w = await world(), type = await w.dues(), { id } = await w.house('A-01')
    expect((await w.api('PUT', `/dues/types/${type}`, { name: 'Iuran', archived: true })).data.error).toContain('Isi bulan akhir dulu.')
    expect((await w.api('PUT', `/dues/types/${type}`, { name: 'Iuran', endMonth: month(-1) })).status).toBe(400)
    await w.pay(id, 50_000)
    expect((await w.api('DELETE', `/dues/types/${type}`)).status).toBe(409)
    expect(await w.ok<DuesType>('PUT', `/dues/types/${type}`, { name: 'Iuran', endMonth: MONTH, archived: true })).toMatchObject({ endMonth: MONTH, archived: true })
    expect((await w.api('PUT', `/dues/types/${type}`, { name: 'Iuran', endMonth: null, archived: true })).status).toBe(400)
    const other = await w.ok<DuesType>('POST', '/dues/types', { name: 'Salah', kind: 'once', dueDate: TODAY, amount: 10, vacantAmount: 0 })
    expect(await w.ok('DELETE', `/dues/types/${other.id}`)).toEqual({ deleted: true })
  })

  it('gives, refuses overlapping, changes, and removes an exemption, each in the history', async () => {
    const w = await world(), type = await w.dues(), { id } = await w.house('A-01', { billedFrom: month(-2) })
    const free = await w.ok('POST', `/houses/${id}/exemptions`, { typeId: type, from: month(-2), to: month(-1), amount: 0, reason: 'Sakit' })
    expect((await w.owes(id)).arrears).toBe(50_000)
    expect((await w.api('POST', `/houses/${id}/exemptions`, { typeId: type, from: month(-1), amount: 0, reason: 'Lagi' })).status).toBe(409)
    expect((await w.api('POST', `/houses/${id}/exemptions`, { typeId: type, from: MONTH, amount: 0, reason: ' ' })).data.error).toBe('Alasan wajib diisi.')
    await w.ok('PUT', `/houses/${id}/exemptions/${free.id as number}`, { typeId: type, from: month(-2), to: null, amount: 10_000, reason: 'Sakit' })
    expect((await w.owes(id)).arrears).toBe(30_000)
    await w.ok('DELETE', `/houses/${id}/exemptions/${free.id as number}`)
    expect((await w.owes(id)).arrears).toBe(150_000)
    expect((await actions(w)).slice(0, 3).map(row => row.action)).toEqual(['Keringanan dihapus', 'Keringanan diubah', 'Keringanan diberikan'])
  })
})

describe('one-time dues', () => {
  it('keeps an exemption when the due date moves, and can be paid before the due month', async () => {
    const w = await world(), a = await w.house('A-01'), b = await w.house('A-02')
    const type = await w.ok<DuesType>('POST', '/dues/types', { name: 'HUT RI', kind: 'once', dueDate: TODAY, amount: 50_000, vacantAmount: 0 })
    await w.ok('POST', `/houses/${a.id}/exemptions`, { typeId: type.id, amount: 0, reason: 'Janda' })
    await w.ok('PUT', `/dues/types/${type.id}`, { name: 'HUT RI', dueDate: `${month(2)}-17` })
    expect((await w.owes(a.id)).types[0]!.cells[0]!.cell.state).toBe('bebas')
    expect((await w.owes(b.id)).later).toEqual([{ typeId: type.id, month: null, label: 'HUT RI', left: 50_000 }])
    expect((await w.pay(b.id, 50_000)).status).toBe(201)
    expect((await w.owes(b.id)).later).toEqual([])
  })
})

it('only the treasurer and the admin set or drop opening arrears and exemptions', async () => {
  const w = await world(), clerk = await w.officer('sekretaris')
  const made = await w.ok<{ id: number }>('POST', '/houses', { number: 'Z-1', headName: 'X', openingArrears: '500000' }, clerk.cookie)
  expect((await w.owes(made.id)).arrears).toBe(0)
  await w.ok('PUT', `/houses/${made.id}/dues`, { billedFrom: MONTH, opening: 10_000, note: '' })
  expect((await w.api('DELETE', `/houses/${made.id}`, undefined, clerk.cookie)).status).toBe(409)
})

describe('payments', () => {
  it('TC-06: fills the opening arrears, then the oldest months, then ahead up to 12 months', async () => {
    const w = await world(), type = await w.dues(), { id } = await w.house('A-01', { billedFrom: month(-1) })
    await w.ok('PUT', `/houses/${id}/dues`, { billedFrom: month(-1), opening: 30_000, note: 'Buku lama' })
    expect((await w.pay(id, 100_000)).status).toBe(201)
    let dues = await w.owes(id)
    expect(dues.arrearsItems).toEqual([{ typeId: type, month: MONTH, label: expect.stringContaining('Iuran bulanan') as string, left: 30_000 }])
    expect((await w.pay(id, 80_000)).data.error).toBe('Rincian tidak sama dengan jumlah pembayaran.')
    expect((await w.pay(id, 30_000 + 12 * 50_000, { aheadTypeId: type })).status).toBe(201)
    dues = await w.owes(id)
    expect([dues.arrears, dues.ahead.length]).toEqual([0, 0])
    expect((await w.pay(id, 50_000, { lines: [{ typeId: type, month: month(13), amount: 50_000 }] })).data.error).toBe('Bayar di muka paling jauh 12 bulan ke depan.')
  })

  it('TC-07: a wrong sum, too much for a month, or a future date changes nothing', async () => {
    const w = await world(), type = await w.dues(), { id } = await w.house('A-01')
    const line = (amount: number) => [{ typeId: type, month: MONTH, amount }], before = await money()
    expect((await w.pay(id, 40_000, { lines: line(30_000) })).data.error).toBe('Rincian tidak sama dengan jumlah pembayaran.')
    expect((await w.pay(id, 60_000, { lines: line(60_000) })).data.error).toMatch(/^Jumlah melebihi sisa tagihan .+ \d{4}\.$/)
    expect((await w.pay(id, 100_000, { lines: [...line(50_000), ...line(50_000)] })).status).toBe(400)
    expect((await w.pay(id, 50_000, { date: addDays(TODAY, 1) })).data.error).toBe('Tanggal tidak boleh di masa depan.')
    expect((await w.pay(id, 50_000, { date: addDays(TODAY, 1), lines: line(-1) })).status).toBe(400)
    expect(await money()).toBe(before)
  })

  it('TC-08: a payment and its cash entry appear and are voided together, and the number stays', async () => {
    const w = await world(); await w.dues(); const { id } = await w.house('A-01')
    const { data: paid } = await w.pay(id, 50_000)
    expect(paid.number).toBe(`BW/${MONTH.slice(0, 4)}/${MONTH.slice(5)}/0001`)
    const entry = () => withSql(sql => sql.exec('SELECT amount, payment_id, voided_at IS NOT NULL AS voided FROM bukuwarga_entries').toArray())
    const total = () => withSql(sql => sql.exec<{ total: number }>('SELECT total FROM bukuwarga_cash_months').one().total)
    expect([await entry(), await total()]).toEqual([[{ amount: 50_000, payment_id: paid.id, voided: 0 }], 50_000])
    expect((await w.api('POST', `/payments/${paid.id}/void`, { reason: '' })).data.error).toBe('Alasan wajib diisi.')
    await w.ok('POST', `/payments/${paid.id}/void`, { reason: 'Salah rumah' })
    expect([await entry(), await total()]).toEqual([[{ amount: 50_000, payment_id: paid.id, voided: 1 }], 0])
    expect((await w.owes(id)).arrears).toBe(50_000)
    expect((await w.api('POST', `/payments/${paid.id}/void`, { reason: 'Lagi' })).status).toBe(409)
    expect(await db().bukuwargaReceipt(paid.token) as Receipt).toMatchObject({ voided: true, voidReason: 'Salah rumah', number: paid.number })
    const { call } = await import('../../../tests/helpers')
    const page = await call(`/kuitansi/${paid.token}`)
    expect([page.status, page.headers.get('x-robots-tag')]).toEqual([200, 'noindex, nofollow'])
    expect(await page.text()).toContain('DIBATALKAN')
    expect((await call('/kuitansi/tidak-ada')).status).toBe(404)
    expect((await w.pay(id, 50_000)).data.number).toMatch(/0002$/)
    expect((await actions(w))[0]).toMatchObject({ action: 'Pembayaran dibatalkan', after: 'Salah rumah' })
  })

  it('TC-26: opening arrears count, enter the cash book when paid, and cannot go below what was paid', async () => {
    const w = await world(), { id } = await w.house('A-01')
    await w.ok('PUT', `/houses/${id}/dues`, { billedFrom: MONTH, opening: 200_000, note: '' })
    expect((await w.owes(id)).arrears).toBe(200_000)
    await w.pay(id, 120_000)
    expect(await w.owes(id)).toMatchObject({ arrears: 80_000, opening: { amount: 200_000, paid: 120_000 } })
    expect(await withSql(sql => sql.exec<{ total: number }>('SELECT total FROM bukuwarga_cash_months').one().total)).toBe(120_000)
    expect((await w.api('PUT', `/houses/${id}/dues`, { billedFrom: MONTH, opening: 100_000 })).data.error).toBe('Tunggakan awal tidak boleh kurang dari yang sudah dibayar.')
    expect((await w.ok('PUT', `/houses/${id}/dues`, { billedFrom: MONTH, opening: 120_000 })).arrears).toBe(0)
    expect(await w.ok('POST', '/houses/import', { commit: true, records: [{ number: 'A-02', headName: 'B', openingArrears: 'Rp 1.250.000' }] })).toEqual({ created: 1 })
    const secretary = await w.officer('sekretaris')
    expect((await w.api('POST', '/houses/import', { records: [{ number: 'A-03', headName: 'C', openingArrears: '5000' }] }, secretary.cookie)).data.issues).toMatchObject([{ field: 'openingArrears' }])
  })

  it('TC-28: a new house owes nothing before billed_from', async () => {
    const w = await world(); await w.dues('Iuran', month(-5))
    expect((await w.owes((await w.house('A-01')).id)).arrears).toBe(50_000)
    expect((await w.owes((await w.house('A-02', { billedFrom: month(2) })).id)).arrears).toBe(0)
    expect((await w.owes((await w.house('A-03', { billedFrom: month(-9) })).id)).arrears).toBe(300_000)
  })

  it('shows the grid with its totals, and the payments of one cell', async () => {
    const w = await world(), type = await w.dues(), a = await w.house('A-01'), b = await w.house('A-02', { billedFrom: month(-1) })
    await w.house('A-03', { billedFrom: month(3) })
    await w.pay(a.id, 50_000); await w.pay(b.id, 70_000)
    const grid = await w.ok<Grid>('GET', `/dues?type=${type}`)
    expect(grid.months).toHaveLength(6)
    expect(grid.rows.map(row => row.cells.at(-1)?.state ?? null)).toEqual(['lunas', 'sebagian', null])
    expect(grid.totals.slice(-2)).toEqual([{ charged: 1, paid: 1 }, { charged: 2, paid: 1 }])
    const list = await w.ok<{ items: PaymentRow[] }>('GET', `/payments?house=${b.id}&type=${type}&month=${MONTH}`)
    expect(list.items).toMatchObject([{ total: 70_000, houseNumber: 'A-02' }])
    expect((await w.ok<{ total: number }>('GET', '/payments')).total).toBe(2)
  })
})

it('TC-30: 500 houses with 36 months of payments are read without the payment tables, and a payment keeps them right', async () => {
  const w = await world(), type = await w.dues('Iuran', month(-35))
  const read = await withSql(sql => {
    const paid = JSON.stringify(Object.fromEntries(Array.from({ length: 35 }, (_, i) => [`${type}:${month(i - 35)}`, [50_000, 50_000]])))
    sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
      INSERT INTO bukuwarga_houses (number, sort_key, head_name, billed_from, code, paid) SELECT 'H-' || i, printf('h-%06d', i), 'Warga ' || i, ?, printf('%06d', i), ? FROM n`, month(-35), paid)
    sql.exec("INSERT INTO bukuwarga_house_statuses SELECT id, '2000-01', 'dihuni' FROM bukuwarga_houses")
    sql.exec(`WITH RECURSIVE m(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM m WHERE i < 34)
      INSERT INTO bukuwarga_payments (number, token, house_id, date, method, total, recorded_by) SELECT h.id || '/' || i, h.id || '-' || i, h.id, '2026-01-01', 'tunai', 50000, ? FROM bukuwarga_houses h, m`, w.adminId)
    for (let i = 0; i < 35; i++) sql.exec("INSERT INTO bukuwarga_payment_lines (payment_id, type_id, month, amount, owed) SELECT id, ?, ?, 50000, 50000 FROM bukuwarga_payments WHERE number LIKE '%/' || ?", type, month(i - 35), String(i))
    return sql.exec<{ n: number }>('SELECT count(*) AS n FROM bukuwarga_payment_lines').one().n
  })
  expect(read).toBe(17_500)
  /** Runs `fn` and tells which tables it read, by watching the statements sent to SQLite. */
  const watched = (fn: (sql: SqlStorage) => unknown) => withWatch(fn)
  const cold = await watched(sql => arrears(sql, TODAY).size)
  expect(cold.result).toBe(500)
  expect(cold.rows).toBeLessThan(2_600)
  expect(cold.statements.some(text => /payment/.test(text))).toBe(false)
  const house = await withSql(sql => sql.exec<{ id: number }>("SELECT id FROM bukuwarga_houses WHERE number = 'H-7'").one().id)
  await w.owes(house)
  expect((await w.pay(house, 50_000)).status).toBe(201)
  const warm = await watched(sql => arrears(sql, TODAY).size)
  expect(warm).toEqual({ result: 499, rows: 0, statements: [] })
  const dashboard = await watched(sql => home(sql, w.adminId))
  expect(dashboard.result).toMatchObject({ dues: { arrears: 499 * 50_000, late: 499 } })
  expect(dashboard.rows).toBeLessThan(100)
  expect((await w.owes(house)).arrears).toBe(0)
})

async function withWatch<T>(fn: (sql: SqlStorage) => T) {
  const { runInDurableObject } = await import('cloudflare:test')
  return runInDurableObject(db(), (_, state) => {
    const sql = state.storage.sql, exec = sql.exec, statements: string[] = [], cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
    sql.exec = ((query: string, ...values: SqlStorageValue[]) => { statements.push(query); const cursor = exec.call(sql, query, ...values); cursors.push(cursor); return cursor }) as typeof sql.exec
    try { const result = fn(sql); return { result, rows: cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0), statements } } finally { sql.exec = exec }
  })
}
