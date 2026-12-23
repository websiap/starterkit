import { describe, expect, it } from 'vitest'
import { monthName, reportMessage, type CashSummary, type EntryRow, type Report } from './contract'
import { call } from '../../../tests/helpers'
import { excelText } from './app/xlsx-write'
import { MONTH, TODAY, month, withSql, world, type World } from './test-support'

const KEBERSIHAN = 5, DONASI = 3
const entry = (w: World, date: string, amount: number, categoryId = KEBERSIHAN) => w.api<{ id: number }>('POST', '/cash/entries', { date, amount, categoryId, method: 'tunai' })
const opening = (w: World, date: string, amount = 1_000_000) => w.api<{ id: number }>('POST', '/cash/opening', { date, amount, method: 'tunai' })
const report = (w: World, of: string) => w.ok<Report>('GET', `/reports/${of}`)
const close = (w: World, of: string, cookie = w.admin) => w.api<Report>('POST', `/reports/${of}/close`, {}, cookie)

describe('the cash book', () => {
  it('has one opening balance, which starts the book', async () => {
    const w = await world(), start = `${month(-2)}-10`
    expect((await entry(w, `${month(-2)}-05`, 1_000)).status).toBe(201)
    expect((await opening(w, start)).data.error).toBe('Sudah ada catatan sebelum tanggal saldo awal.')
    const first = (await w.ok<{ items: EntryRow[] }>('GET', `/cash/entries?bulan=${month(-2)}`)).items[0]!
    await w.ok('POST', `/cash/entries/${first.id}/void`, { reason: 'Salah' })
    expect((await opening(w, start)).status).toBe(201)
    expect((await opening(w, start)).status).toBe(409)
    expect((await entry(w, `${month(-2)}-09`, 1_000)).data.error).toBe('Tanggal tidak boleh sebelum saldo awal.')
    expect((await w.pay((await w.house('A-01')).id, 1_000, { date: `${month(-2)}-09` })).data.error).toBe('Tanggal tidak boleh sebelum saldo awal.')
    expect((await entry(w, TODAY, 1_200_000)).status).toBe(201)
    expect(await w.ok<CashSummary>('GET', '/cash')).toMatchObject({ balance: -200_000, monthOut: 1_200_000, monthIn: 0, nextClose: month(-2) })
    expect((await entry(w, TODAY, 1_000, 1)).data.error).toBe('Kategori ini diisi oleh aplikasi.')
  })

  it('TC-09: an entry of a payment is voided only through the payment', async () => {
    const w = await world(), house = await w.house('A-01', { billedFrom: MONTH })
    await w.dues('Iuran', MONTH)
    const paid = await w.pay(house.id, 50_000), row = (await w.ok<{ items: EntryRow[] }>('GET', '/cash/entries')).items[0]!
    expect(row).toMatchObject({ fromPayment: true, category: 'Iuran', amount: 50_000 })
    expect(await w.api('POST', `/cash/entries/${row.id}/void`, { reason: 'x' })).toEqual({ status: 409, data: { error: 'Catatan ini berasal dari pembayaran iuran.' } })
    await w.ok('POST', `/payments/${paid.data.id}/void`, { reason: 'x' })
    expect((await w.ok<CashSummary>('GET', '/cash')).balance).toBe(0)
  })

  it('renames and archives categories, and leaves the fixed ones alone', async () => {
    const w = await world()
    const made = await w.ok<{ id: number }>('POST', '/cash/categories', { name: 'Listrik', direction: 'out' })
    expect((await w.api('POST', '/cash/categories', { name: 'listrik', direction: 'out' })).status).toBe(409)
    await w.ok('PUT', `/cash/categories/${made.id}`, { name: 'Listrik pos', archived: true })
    expect((await entry(w, TODAY, 1_000, made.id)).data.error).toBe('Pilih kategori.')
    expect((await w.api('PUT', '/cash/categories/1', { name: 'x' })).status).toBe(409)
  })
})

describe('reports and closing', () => {
  it('TC-10: a closing balance is the next opening balance; voided entries do not count; a late payment leaves a closed month alone', async () => {
    const w = await world(), house = await w.house('A-01', { billedFrom: month(-2) })
    await w.dues('Iuran', month(-2))
    await opening(w, `${month(-2)}-01`)
    await entry(w, `${month(-2)}-15`, 200_000)
    await entry(w, `${month(-2)}-16`, 75_000, DONASI)
    const wrong = await entry(w, `${month(-2)}-17`, 999_000)
    await w.ok('POST', `/cash/entries/${wrong.data.id}/void`, { reason: 'Salah ketik' })
    const first = await report(w, month(-2))
    expect(first).toMatchObject({ opening: 1_000_000, income: [{ name: 'Donasi', amount: 75_000 }], expense: [{ name: 'Kebersihan', amount: 200_000 }], closing: 875_000, houses: { paid: 0, charged: 1 } })
    expect((await report(w, month(-1))).opening).toBe(875_000)
    expect((await close(w, month(-2))).status).toBe(201)
    await w.pay(house.id, 50_000)
    expect(await report(w, month(-2))).toMatchObject({ houses: { paid: 0, charged: 1 }, closing: 875_000 })
    expect((await w.owes(house.id)).arrears).toBe(100_000)
    const text = reportMessage(await report(w, MONTH))
    expect(text).toContain(`*Laporan kas ${monthName(MONTH)}*`)
    expect(text).toContain('Iuran bulan ini: 0 dari 1 rumah sudah lunas.')
    expect(text).not.toContain('A-01')
  })

  it('TC-07, TC-11: months close in order and lock every earlier date; only the admin reopens the latest', async () => {
    const w = await world(), house = await w.house('A-01', { billedFrom: month(-3) }), treasurer = await w.officer('bendahara')
    await w.dues('Iuran', month(-3))
    expect((await close(w, month(-1))).data.error).toBe('Belum ada catatan kas.')
    const paid = await w.pay(house.id, 50_000, { date: `${month(-2)}-20` }), kept = await entry(w, `${month(-2)}-21`, 10_000)
    expect((await close(w, MONTH)).data.error).toBe('Bulan berjalan belum bisa ditutup.')
    expect((await close(w, month(-1))).data.error).toBe(`Tutup bulan ${monthName(month(-2))} terlebih dahulu.`)
    expect((await close(w, month(-3))).data.error).toBe(`Buku kas baru dimulai ${monthName(month(-2))}.`)
    expect((await close(w, month(-2), treasurer.cookie)).status).toBe(201)
    const locked = `Bulan ${monthName(month(-2))} sudah ditutup.`
    expect((await close(w, month(-2))).data.error).toBe(locked)
    for (const date of [`${month(-2)}-28`, `${month(-3)}-05`]) {
      expect((await entry(w, date, 1_000)).data.error).toBe(locked)
      expect((await w.pay(house.id, 1_000, { date })).data.error).toBe(locked)
    }
    expect((await w.api('POST', `/payments/${paid.data.id}/void`, { reason: 'x' })).data.error).toBe(locked)
    expect((await w.api('POST', `/cash/entries/${kept.data.id}/void`, { reason: 'x' })).data.error).toBe(locked)
    expect((await w.owes(house.id)).arrears).toBe(150_000)
    expect((await close(w, month(-1))).status).toBe(201)
    expect((await w.api('POST', `/reports/${month(-1)}/reopen`, { reason: 'x' }, treasurer.cookie)).status).toBe(403)
    expect((await w.api('POST', `/reports/${month(-2)}/reopen`, { reason: 'x' })).status).toBe(409)
    expect((await w.api('POST', `/reports/${month(-1)}/reopen`, {})).data.error).toBe('Alasan wajib diisi.')
    await w.ok('POST', `/reports/${month(-1)}/reopen`, { reason: 'Ada nota tertinggal' })
    expect((await entry(w, `${month(-1)}-05`, 1_000)).status).toBe(201)
    const history = await w.ok<{ items: { action: string; before: string; after: string }[] }>('GET', '/history')
    expect(history.items.map(row => row.action).slice(0, 3)).toEqual(['Bulan dibuka lagi', 'Bulan ditutup', 'Bulan ditutup'])
    expect(history.items[0]).toMatchObject({ before: expect.stringContaining('Saldo') as string, after: 'Ada nota tertinggal' })
  })
})

it('prints the report for an officer only, and keeps formulas out of the spreadsheet', async () => {
  const w = await world()
  await opening(w, TODAY)
  const page = await call(`/cetak/laporan/${MONTH}`, { cookie: w.admin })
  expect(page.status).toBe(200)
  expect(await page.text()).toContain('Rp1.000.000')
  expect((await call(`/cetak/laporan/${MONTH}`)).status).toBe(404)
  await withSql(sql => sql.exec('UPDATE users SET must_change_password = 1 WHERE id = ?', w.adminId))
  expect((await call(`/cetak/laporan/${MONTH}`, { cookie: w.admin })).status).toBe(404)
  expect([excelText('=1+1'), excelText('Sapu')]).toEqual(["'=1+1", 'Sapu'])
})
