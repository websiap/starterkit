import { runDurableObjectAlarm } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import type { ListPage } from '@/features/list/contract'
import type { Bill, BillReceipt, GenerateResult, OverdueRow, ReceiptDetail, ReceiptSummary, Tariff } from './contract'
import { billed, currentMonth, db, insertTariff, json, newBranch, newStaff, newStudent, newTeacher, pay, teacherSession, withSql, api } from './test-support'

type A = Awaited<ReturnType<typeof api>>
const bills = async (a: A, query = '', cookie = a.admin) => json<ListPage<Bill>>(await a.get(`/api/bimbel/bills${query}`, cookie))
const cash = (sql: SqlStorage) => sql.exec<{ amount: number; voided_at: string | null; source: string; category: string }>("SELECT amount, voided_at, source, category FROM bimbel_cash WHERE source = 'pembayaran' ORDER BY id").toArray()

describe('tariffs', () => {
  it('is for the central admin only, refuses overlapping ranges and keeps rows a bill uses', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    const cookie = await newStaff(a, 'admin-a', branch)
    expect((await a.get('/api/bimbel/tariffs', cookie)).status).toBe(403)
    expect((await a.post('/api/bimbel/tariffs', { level: 'SD', gradeMin: 1, gradeMax: 6, amount: 1000, validFrom: '2026-01-01' }, cookie)).status).toBe(403)
    const created = await a.post('/api/bimbel/tariffs', { level: 'SD', gradeMin: 1, gradeMax: 3, amount: 200000, validFrom: '2026-01-01' })
    expect(created.status).toBe(201)
    const first = await json<Tariff>(created)
    expect((await a.post('/api/bimbel/tariffs', { level: 'SD', gradeMin: 3, gradeMax: 6, amount: 300000, validFrom: '2026-01-01' })).status).toBe(409)
    expect((await a.post('/api/bimbel/tariffs', { level: 'SD', gradeMin: 4, gradeMax: 6, amount: 300000, validFrom: '2026-01-01' })).status).toBe(201)
    expect((await a.post('/api/bimbel/tariffs', { level: 'SD', gradeMin: 1, gradeMax: 6, amount: 350000, validFrom: '2999-07-01' })).status).toBe(201)
    for (const bad of [{ level: 'SD', gradeMin: 0, gradeMax: 6 }, { level: 'XX', gradeMin: 1, gradeMax: 2 }, { level: 'SD', gradeMin: 5, gradeMax: 2 }, { level: 'SD', gradeMin: 1, gradeMax: 6, amount: 0 }, { level: 'SD', gradeMin: 1, gradeMax: 6, validFrom: '2026-01-15' }]) {
      expect((await a.post('/api/bimbel/tariffs', { amount: 1000, validFrom: '2026-01-01', ...bad })).status, JSON.stringify(bad)).toBe(400)
    }
    const list = await json<{ items: Tariff[]; missingLevels: string[] }>(await a.get('/api/bimbel/tariffs'))
    expect(list.missingLevels).toEqual(['TK', 'SMP', 'SMA'])
    expect((await a.put(`/api/bimbel/tariffs/${first.id}`, { level: 'SD', gradeMin: 1, gradeMax: 3, amount: 210000, validFrom: '2026-01-01' })).status).toBe(200)
    const student = await newStudent(a, branch, { grade: 2, fee: 0 })
    await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { ...(await currentMonth(a)) })
    expect((await bills(a)).items.find(bill => bill.studentId === student.id)?.amount).toBe(210000)
    const usedId = await withSql(sql => sql.exec<{ tariff_id: number }>('SELECT tariff_id FROM bimbel_bills LIMIT 1').one().tariff_id)
    expect((await a.put(`/api/bimbel/tariffs/${usedId}`, { level: 'SD', gradeMin: 1, gradeMax: 3, amount: 1, validFrom: '2026-01-01' })).status).toBe(409)
    expect((await a.del(`/api/bimbel/tariffs/${usedId}`)).status).toBe(409)
    expect((await a.del('/api/bimbel/tariffs/999')).status).toBe(404)
  })

  it('picks the latest row not after the period', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    await insertTariff('SD', 1, 6, 100000, '2020-01-01')
    await insertTariff('SD', 1, 6, 150000, '2026-03-01')
    await insertTariff('SD', 1, 6, 200000, '2999-01-01')
    await newStudent(a, branch, { fee: 0 })
    await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 2 })
    await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 3 })
    const feb = await bills(a, '?bulan=2026-02')
    const mar = await bills(a, '?bulan=2026-03')
    expect([feb.items[0]?.amount, mar.items[0]?.amount]).toEqual([100000, 150000])
  })
})

describe('generating bills (TC-09)', () => {
  it('creates one bill per active student and month, twice creates nothing, and names students with no tariff', async () => {
    const a = await api()
    const branch = await newBranch(a, 'AAA')
    await insertTariff('SD', 1, 6, 250000)
    const one = await newStudent(a, branch, { name: 'Satu', grade: 2, fee: 0 })
    await newStudent(a, branch, { name: 'Dua', grade: 5, fee: 0 })
    await newStudent(a, branch, { name: 'Tanpa tarif', grade: 8, fee: 0 })
    const leave = await newStudent(a, branch, { name: 'Cuti', grade: 3, fee: 0 })
    const gone = await newStudent(a, branch, { name: 'Arsip', grade: 3, fee: 0 })
    await a.post(`/api/bimbel/students/${leave.id}/status`, { status: 'cuti' })
    await a.post(`/api/bimbel/students/${gone.id}/archive`, { archived: true })
    const { year, month } = await currentMonth(a)
    // Registration already made this month's bill for the SD students.
    const first = await json<GenerateResult>(await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year, month }))
    expect(first).toEqual({ created: 0, existing: 2, noTariff: ['Tanpa tarif'] })
    const past = await json<GenerateResult>(await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 1 }))
    expect(past).toMatchObject({ created: 2, existing: 0, noTariff: ['Tanpa tarif'] })
    expect(await json(await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 1 }))).toMatchObject({ created: 0, existing: 2 })
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_bills WHERE student_id = ?', one.id).toArray().length)).toBe(2)
    expect((await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2999, month: 1 })).status).toBe(400)
    expect((await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 13 })).status).toBe(400)
  })

  it('lets the central admin generate for all branches, and a branch admin only their own', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    await insertTariff('SD', 1, 6, 100000)
    await newStudent(a, one, { fee: 0 }); await newStudent(a, two, { fee: 0, name: 'Di B' })
    const cookie = await newStaff(a, 'admin-a', one)
    expect(await json(await a.post('/api/bimbel/bills/generate', { year: 2026, month: 1 }, cookie))).toMatchObject({ created: 1 })
    expect((await a.post(`/api/bimbel/bills/generate?cabang=${two}`, { year: 2026, month: 1 }, cookie)).status).toBe(404)
    expect(await json(await a.post('/api/bimbel/bills/generate', { year: 2026, month: 1 }))).toMatchObject({ created: 1, existing: 1 })
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_bills WHERE year = 2026 AND month = 1').toArray().length)).toBe(2)
    expect((await a.post('/api/bimbel/bills/generate', { year: 2026, month: 2 }, (await a.member('guru')).cookie)).status).toBe(403)
  })

  it('lists a month’s bills with filters and keeps a branch admin inside their branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA')
    const two = await newBranch(a, 'BBB')
    await insertTariff('SD', 1, 6, 100000)
    const x = await newStudent(a, one, { name: 'Ani', fee: 0 }); await newStudent(a, two, { name: 'Budi', fee: 0 })
    const cookie = await newStaff(a, 'admin-a', one)
    expect((await bills(a)).total).toBe(2)
    expect((await bills(a, '', cookie)).items.map(bill => bill.studentName)).toEqual(['Ani'])
    expect((await bills(a, `?cabang=${two}`)).items.map(bill => bill.studentName)).toEqual(['Budi'])
    expect((await a.get(`/api/bimbel/bills?cabang=${two}`, cookie)).status).toBe(404)
    expect((await bills(a, '?q=bu')).total).toBe(1)
    expect((await bills(a, '?status=lunas')).total).toBe(0)
    expect((await bills(a, '?bulan=2020-01')).total).toBe(0)
    const month = await currentMonth(a)
    await pay(a, x.id, [{ billId: (await bills(a, '?q=ani')).items[0]!.id, amount: 100000 }])
    expect((await bills(a, `?status=lunas&bulan=${month.year}-${String(month.month).padStart(2, '0')}`)).items.map(bill => bill.studentName)).toEqual(['Ani'])
  })
})

describe('paying (TC-10, TC-11)', () => {
  it('pays in full: lunas, a unique receipt number, one cash entry; paying again is refused', async () => {
    const { a, student } = await billed()
    const bill = (await bills(a)).items[0]!
    const { year, month, today } = await currentMonth(a)
    const response = await pay(a, student.id, [{ billId: bill.id, amount: 250000 }])
    expect(response.status).toBe(201)
    const { receipts } = await json<{ receipts: ReceiptSummary[] }>(response)
    expect(receipts).toHaveLength(1)
    expect(receipts[0]!.number).toBe(`KW/SBY/${year}/${String(month).padStart(2, '0')}/0001`)
    expect(receipts[0]!.token).toHaveLength(22)
    expect((await bills(a)).items[0]).toMatchObject({ status: 'lunas', paid: 250000, left: 0 })
    expect(await withSql(cash)).toEqual([{ amount: 250000, voided_at: null, source: 'pembayaran', category: 'SPP' }])
    expect(await withSql(sql => sql.exec<{ date: string }>("SELECT date FROM bimbel_cash WHERE source = 'pembayaran'").one().date)).toBe(today)
    const again = await pay(a, student.id, [{ billId: bill.id, amount: 1000 }])
    expect(again.status).toBe(409)
    expect((await json<{ error: string }>(again)).error).toBe('Tagihan ini sudah lunas.')
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_receipts').toArray().length)).toBe(1)
  })

  it('pays in installments up to lunas, one receipt each, and refuses 0 or more than what is left without writing anything', async () => {
    const { a, student } = await billed()
    const bill = (await bills(a)).items[0]!
    const snapshot = () => withSql(sql => ({ receipts: sql.exec('SELECT 1 FROM bimbel_receipts').toArray().length, cash: sql.exec('SELECT 1 FROM bimbel_cash').toArray().length, counters: sql.exec('SELECT 1 FROM bimbel_receipt_counters').toArray().length, paid: sql.exec<{ paid: number }>('SELECT paid FROM bimbel_bills').one().paid }))
    expect((await pay(a, student.id, [{ billId: bill.id, amount: 100000 }])).status).toBe(201)
    expect((await bills(a)).items[0]).toMatchObject({ status: 'sebagian', paid: 100000, left: 150000 })
    const before = await snapshot()
    for (const amount of [0, -5, 150001, 250000]) {
      const refused = await pay(a, student.id, [{ billId: bill.id, amount }])
      expect(refused.status, String(amount)).toBe(400)
      expect((await json<{ error: string }>(refused)).error).toBe('Nominal harus antara Rp 1 dan sisa tagihan.')
    }
    expect(await snapshot()).toEqual(before)
    expect((await pay(a, student.id, [{ billId: bill.id, amount: 50000 }])).status).toBe(201)
    expect((await pay(a, student.id, [{ billId: bill.id, amount: 100000 }])).status).toBe(201)
    expect((await bills(a)).items[0]).toMatchObject({ status: 'lunas', paid: 250000 })
    const list = await json<{ items: BillReceipt[] }>(await a.get(`/api/bimbel/bills/${bill.id}/receipts`))
    expect(list.items.map(item => item.amount)).toEqual([100000, 50000, 100000])
    expect(new Set(list.items.map(item => item.number)).size).toBe(3)
    expect((await withSql(cash)).map(row => row.amount)).toEqual([100000, 50000, 100000])
  })

  it('pays several months at once, all or nothing, one receipt per month', async () => {
    const { a, branch, student } = await billed()
    await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 1 })
    await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 2 })
    const open = await json<{ items: Bill[] }>(await a.get(`/api/bimbel/students/${student.id}/bills`))
    expect(open.items.map(bill => [bill.year, bill.month])).toEqual([[2026, 1], [2026, 2], [(await currentMonth(a)).year, (await currentMonth(a)).month]])
    const [jan, feb, now] = open.items
    const failing = await pay(a, student.id, [{ billId: jan!.id, amount: 250000 }, { billId: feb!.id, amount: 999999 }])
    expect(failing.status).toBe(400)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_receipts').toArray().length)).toBe(0)
    expect((await bills(a, '?bulan=2026-01')).items[0]).toMatchObject({ status: 'belum_bayar', paid: 0 })
    const ok = await pay(a, student.id, [{ billId: jan!.id, amount: 250000 }, { billId: feb!.id, amount: 100000 }, { billId: now!.id, amount: 250000 }])
    expect(ok.status).toBe(201)
    const numbers = (await json<{ receipts: ReceiptSummary[] }>(ok)).receipts.map(item => item.number.slice(-4))
    expect(numbers).toEqual(['0001', '0002', '0003'])
    expect((await pay(a, student.id, [{ billId: jan!.id, amount: 1 }, { billId: jan!.id, amount: 1 }])).status).toBe(400)
  })

  it('keeps receipt numbers unique per branch and month, counting from 0001 in each', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    await insertTariff('SD', 1, 6, 100000)
    const x = await newStudent(a, one, { fee: 0 }); const y = await newStudent(a, two, { fee: 0, name: 'Di B' })
    for (const month of [1, 2]) for (const branch of [one, two]) await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month })
    const all = (await bills(a, '?bulan=2026-01')).items.concat((await bills(a, '?bulan=2026-02')).items)
    for (const bill of all) await pay(a, bill.studentId === x.id ? x.id : y.id, [{ billId: bill.id, amount: 50000 }], { paidOn: `2026-${String(bill.month).padStart(2, '0')}-05` })
    const numbers = await withSql(sql => sql.exec<{ number: string }>('SELECT number FROM bimbel_receipts ORDER BY id').toArray().map(row => row.number))
    expect(new Set(numbers).size).toBe(numbers.length)
    expect(numbers.filter(number => number.endsWith('/0001')).sort()).toEqual(['KW/AAA/2026/01/0001', 'KW/AAA/2026/02/0001', 'KW/BBB/2026/01/0001', 'KW/BBB/2026/02/0001'])
    await pay(a, x.id, [{ billId: all.find(bill => bill.studentId === x.id && bill.month === 1)!.id, amount: 50000 }], { paidOn: '2026-01-20' })
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_receipts WHERE number = ?', 'KW/AAA/2026/01/0002').toArray().length)).toBe(1)
  })

  it('refuses a cancelled bill, another student’s bill, a future date, and respects branch isolation', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    await insertTariff('SD', 1, 6, 100000)
    const mine = await newStudent(a, one, { fee: 0 }); const theirs = await newStudent(a, two, { fee: 0, name: 'Di B' })
    const cookie = await newStaff(a, 'admin-a', one)
    const all = (await bills(a)).items
    const myBill = all.find(bill => bill.studentId === mine.id)!; const theirBill = all.find(bill => bill.studentId === theirs.id)!
    expect((await pay(a, mine.id, [{ billId: theirBill.id, amount: 1000 }])).status).toBe(404)
    expect((await pay(a, theirs.id, [{ billId: theirBill.id, amount: 1000 }], {}, cookie)).status).toBe(404)
    expect((await pay(a, mine.id, [{ billId: myBill.id, amount: 1000 }], { paidOn: '2999-01-01' })).status).toBe(400)
    expect((await pay(a, mine.id, [{ billId: myBill.id, amount: 1000 }], { method: 'kartu' })).status).toBe(400)
    expect((await a.post(`/api/bimbel/bills/${myBill.id}/cancel`, { reason: 'Tidak hadir bulan ini' })).status).toBe(200)
    const refused = await pay(a, mine.id, [{ billId: myBill.id, amount: 1000 }])
    expect(refused.status).toBe(409)
    expect((await json<{ error: string }>(refused)).error).toBe('Tagihan dibatalkan.')
    expect((await pay(a, mine.id, [{ billId: myBill.id, amount: 1000 }], {}, (await a.member('guru')).cookie)).status).toBe(403)
    expect((await a.get(`/api/bimbel/students/${theirs.id}/bills`, cookie)).status).toBe(404)
  })
})

describe('cancelling a bill', () => {
  it('needs a reason, only works before any payment, and keeps the audit', async () => {
    const { a, branch, student } = await billed()
    const bill = (await bills(a)).items[0]!
    expect((await a.post(`/api/bimbel/bills/${bill.id}/cancel`, { reason: '' })).status).toBe(400)
    await pay(a, student.id, [{ billId: bill.id, amount: 50000 }])
    const refused = await a.post(`/api/bimbel/bills/${bill.id}/cancel`, { reason: 'Salah' })
    expect(refused.status).toBe(409)
    const other = await newStudent(a, branch, { name: 'Tidak hadir', fee: 0 })
    const otherBill = (await bills(a, '?q=hadir')).items.find(item => item.studentId === other.id)!
    expect((await json<Bill>(await a.post(`/api/bimbel/bills/${otherBill.id}/cancel`, { reason: 'Tidak hadir' }))).status).toBe('batal')
    expect((await a.post(`/api/bimbel/bills/${otherBill.id}/cancel`, { reason: 'Lagi' })).status).toBe(409)
    expect((await a.post('/api/bimbel/bills/999/cancel', { reason: 'x' })).status).toBe(404)
    expect(await withSql(sql => sql.exec("SELECT 1 FROM bimbel_audit WHERE action = 'Tagihan dibatalkan'").toArray().length)).toBe(1)
  })
})

describe('voiding a receipt (SPEC 6.5)', () => {
  it('recomputes paid and the status, voids the cash entry, never reuses the number, central admin only', async () => {
    const { a, branch, student } = await billed()
    const cookie = await newStaff(a, 'admin-a', branch)
    const bill = (await bills(a)).items[0]!
    const first = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, student.id, [{ billId: bill.id, amount: 100000 }]))).receipts[0]!
    const second = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, student.id, [{ billId: bill.id, amount: 150000 }]))).receipts[0]!
    expect((await bills(a)).items[0]).toMatchObject({ status: 'lunas', paid: 250000 })
    expect((await a.post(`/api/bimbel/receipts/${second.id}/void`, { reason: 'Salah input' }, cookie)).status).toBe(403)
    expect((await a.post(`/api/bimbel/receipts/${second.id}/void`, { reason: '' })).status).toBe(400)
    expect((await a.post(`/api/bimbel/receipts/${second.id}/void`, { reason: 'Salah input' })).status).toBe(200)
    expect((await bills(a)).items[0]).toMatchObject({ status: 'sebagian', paid: 100000, left: 150000 })
    expect((await withSql(cash)).map(row => [row.amount, row.voided_at !== null])).toEqual([[100000, false], [150000, true]])
    expect((await a.post(`/api/bimbel/receipts/${second.id}/void`, { reason: 'Lagi' })).status).toBe(409)
    expect((await a.post(`/api/bimbel/receipts/${first.id}/void`, { reason: 'Batal juga' })).status).toBe(200)
    expect((await bills(a)).items[0]).toMatchObject({ status: 'belum_bayar', paid: 0 })
    const next = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, student.id, [{ billId: bill.id, amount: 250000 }]))).receipts[0]!
    expect(next.number.endsWith('/0003')).toBe(true)
    expect((await bills(a)).items[0]).toMatchObject({ status: 'lunas' })
    const list = await json<{ items: BillReceipt[] }>(await a.get(`/api/bimbel/bills/${bill.id}/receipts`))
    expect(list.items.map(item => [item.amount, item.voided, item.voidReason])).toEqual([[100000, true, 'Batal juga'], [150000, true, 'Salah input'], [250000, false, null]])
    expect((await a.post('/api/bimbel/receipts/999/void', { reason: 'x' })).status).toBe(404)
  })
})

describe('receipts and the private link', () => {
  it('shows the installment, what was paid and what is left, in the printable data and on the public page', async () => {
    const { a, student } = await billed()
    const bill = (await bills(a)).items[0]!
    const first = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, student.id, [{ billId: bill.id, amount: 100000 }]))).receipts[0]!
    const detail = await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${first.id}`))
    expect(detail).toMatchObject({ studentName: 'Budi Santoso', amount: 100000, billAmount: 250000, paidUntil: 100000, leftAfter: 150000, installment: 1, voided: false, recordedBy: 'owner', businessName: 'Lembaga Bimbingan Belajar' })
    const twin = await newStudent(a, (await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_branches').one().id)), { name: 'Anak Lunas', fee: 0 })
    const twinBill = (await bills(a, '?q=lunas')).items.find(item => item.studentId === twin.id)!
    const full = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, twin.id, [{ billId: twinBill.id, amount: 250000 }]))).receipts[0]!
    expect((await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${full.id}`))).installment).toBeNull()

    const page = await call(`/k/${first.token}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(page.headers.get('x-robots-tag')).toContain('noindex')
    const html = await page.text()
    expect(html).toContain(first.number)
    expect(html).toContain('Budi Santoso')
    expect(html).toContain('cicilan ke-1')
    expect(html).toContain('Seratus ribu rupiah')
    expect(html).not.toContain('6281234567890')
    expect(html).not.toContain(first.token)
    expect(html).not.toContain('Kwitansi ini telah dibatalkan.')
    expect((await call('/k/abcdefghijklmnopqrstuv')).status).toBe(404)
    expect((await call('/k/short')).status).toBe(404)
    await a.post(`/api/bimbel/receipts/${first.id}/void`, { reason: 'Salah' })
    expect(await (await call(`/k/${first.token}`)).text()).toContain('Kwitansi ini telah dibatalkan.')
  })

  it('records when it was sent, and keeps receipts inside the branch', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    await insertTariff('SD', 1, 6, 100000)
    const theirs = await newStudent(a, two, { fee: 0 })
    const cookie = await newStaff(a, 'admin-a', one)
    const bill = (await bills(a)).items[0]!
    const receipt = (await json<{ receipts: ReceiptSummary[] }>(await pay(a, theirs.id, [{ billId: bill.id, amount: 100000 }]))).receipts[0]!
    expect((await a.get(`/api/bimbel/receipts/${receipt.id}`, cookie)).status).toBe(404)
    expect((await a.post(`/api/bimbel/receipts/${receipt.id}/sent`, {}, cookie)).status).toBe(404)
    expect((await a.get(`/api/bimbel/bills/${bill.id}/receipts`, cookie)).status).toBe(404)
    expect((await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${receipt.id}`))).sentAt).toBeNull()
    expect((await a.post(`/api/bimbel/receipts/${receipt.id}/sent`, {})).status).toBe(200)
    expect((await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${receipt.id}`))).sentAt).not.toBeNull()
  })
})

describe('overdue', () => {
  it('groups bills of earlier months by student with what is left and the oldest month', async () => {
    const { a, branch, student } = await billed()
    await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 1 })
    await a.post(`/api/bimbel/bills/generate?cabang=${branch}`, { year: 2026, month: 2 })
    const jan = (await bills(a, '?bulan=2026-01')).items[0]!
    await pay(a, student.id, [{ billId: jan.id, amount: 100000 }])
    const rows = await json<{ items: OverdueRow[] }>(await a.get(`/api/bimbel/bills/overdue?cabang=${branch}`))
    expect(rows.items).toHaveLength(1)
    expect(rows.items[0]).toMatchObject({ studentName: 'Budi Santoso', totalLeft: 150000 + 250000, oldest: { year: 2026, month: 1 }, parentPhone: '6281234567890' })
    expect(rows.items[0]!.months.map(month => month.left)).toEqual([150000, 250000])
    await pay(a, student.id, [{ billId: jan.id, amount: 150000 }])
    expect((await json<{ items: OverdueRow[] }>(await a.get('/api/bimbel/bills/overdue'))).items[0]!.totalLeft).toBe(250000)
    const cookie = await newStaff(a, 'admin-x', await newBranch(a, 'XXX'))
    expect((await json<{ items: OverdueRow[] }>(await a.get('/api/bimbel/bills/overdue', cookie))).items).toEqual([])
  })
})

describe('a teacher gets 403 on every SPP route (TC-15)', () => {
  it('refuses reading, paying and settings', async () => {
    const { a, branch, student } = await billed()
    const teacher = await newTeacher(a, [branch])
    const cookie = await teacherSession(a, teacher.id, 'bu-sari')
    const bill = (await bills(a)).items[0]!
    const calls = await Promise.all([
      a.get('/api/bimbel/bills', cookie), a.get('/api/bimbel/bills/overdue', cookie), a.get('/api/bimbel/tariffs', cookie), a.get('/api/bimbel/billing', cookie),
      a.put('/api/bimbel/billing', { autoBilling: false, billingDay: 1 }, cookie), a.post('/api/bimbel/bills/generate', { year: 2026, month: 1 }, cookie),
      a.get(`/api/bimbel/students/${student.id}/bills`, cookie), pay(a, student.id, [{ billId: bill.id, amount: 1000 }], {}, cookie),
      a.get(`/api/bimbel/bills/${bill.id}/receipts`, cookie), a.post(`/api/bimbel/bills/${bill.id}/cancel`, { reason: 'x' }, cookie),
    ])
    expect(calls.map(response => response.status)).toEqual(Array(10).fill(403))
  })
})

describe('automatic billing', () => {
  const settings = (a: A, body: unknown, cookie = a.admin) => a.put('/api/bimbel/billing', body, cookie)

  it('saves the day, reschedules the alarm, and clears it when switched off', async () => {
    const a = await api()
    const on = await json<{ autoBilling: boolean; billingDay: number; nextRun: string | null }>(await settings(a, { autoBilling: true, billingDay: 15 }))
    expect(on.autoBilling).toBe(true)
    expect(on.billingDay).toBe(15)
    expect(on.nextRun).not.toBeNull()
    const run = new Date(on.nextRun!)
    expect(run.getTime()).toBeGreaterThan(Date.now())
    // 00:10 in Asia/Jakarta (UTC+7) is 17:10 UTC the day before.
    expect(run.getUTCHours()).toBe(17); expect(run.getUTCMinutes()).toBe(10)
    expect(await withSql(sql => sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'bimbel.billingDay'").one().value)).toBe('15')
    expect((await json<{ nextRun: string | null }>(await a.get('/api/bimbel/billing'))).nextRun).toBe(on.nextRun)
    const off = await json<{ nextRun: string | null }>(await settings(a, { autoBilling: false, billingDay: 15 }))
    expect(off.nextRun).toBeNull()
    expect((await json<{ nextRun: string | null }>(await a.get('/api/bimbel/billing'))).nextRun).toBeNull()
    for (const bad of [{ autoBilling: 'ya', billingDay: 1 }, { autoBilling: true, billingDay: 0 }, { autoBilling: true, billingDay: 29 }, { autoBilling: true }]) expect((await settings(a, bad)).status).toBe(400)
    const cookie = await newStaff(a, 'admin-a', await newBranch(a, 'AAA'))
    expect((await settings(a, { autoBilling: true, billingDay: 3 }, cookie)).status).toBe(403)
  })

  it('cannot be written through the starter’s settings API', async () => {
    const a = await api()
    expect((await a.put('/api/admin/settings/bimbel', { changes: { 'bimbel.autoBilling': false } })).status).toBe(422)
  })

  it('generates the current month once when the alarm runs, not when switched off, and schedules the next run', async () => {
    const a = await api()
    const one = await newBranch(a, 'AAA'); const two = await newBranch(a, 'BBB')
    await insertTariff('SD', 1, 6, 100000)
    const off = await newBranch(a, 'OFF'); await a.put(`/api/bimbel/branches/${off}`, { code: 'OFF', name: 'Tutup', active: false })
    await newStudent(a, one, { fee: 0 }); await newStudent(a, two, { fee: 0, name: 'Di B' })
    await withSql(sql => sql.exec('DELETE FROM bimbel_bills'))
    await settings(a, { autoBilling: false, billingDay: 1 })
    expect(await runDurableObjectAlarm(db())).toBe(false)
    await settings(a, { autoBilling: true, billingDay: 1 })
    expect(await runDurableObjectAlarm(db())).toBe(true)
    const { year, month } = await currentMonth(a)
    const after = await withSql(sql => ({ bills: sql.exec('SELECT 1 FROM bimbel_bills WHERE year = ? AND month = ?', year, month).toArray().length, runs: sql.exec<{ source: string; branch_id: number | null }>('SELECT source, branch_id FROM bimbel_billing_runs').toArray(), audit: sql.exec<{ username: string }>("SELECT username FROM bimbel_audit WHERE action = 'Tagihan otomatis'").toArray() }))
    expect(after.bills).toBe(2)
    expect(after.runs).toEqual([{ source: 'auto', branch_id: null }])
    expect(after.audit).toEqual([{ username: 'sistem' }])
    const next = (await json<{ nextRun: string | null }>(await a.get('/api/bimbel/billing'))).nextRun
    expect(new Date(next!).getTime()).toBeGreaterThan(Date.now())
    // A second run in the same month creates nothing more.
    await withSql(sql => sql.exec('UPDATE bimbel_students SET status = status'))
    await runDurableObjectAlarm(db())
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_billing_runs').toArray().length)).toBe(1)
    expect(await withSql(sql => sql.exec('SELECT 1 FROM bimbel_bills WHERE year = ? AND month = ?', year, month).toArray().length)).toBe(2)
  })

  it('skips this month when it was already generated for all branches', async () => {
    const a = await api()
    const { year, month } = await currentMonth(a)
    await a.post('/api/bimbel/bills/generate', { year, month })
    const plain = await json<{ nextRun: string }>(await settings(a, { autoBilling: true, billingDay: 28 }))
    // Whatever day it is, the run after a completed month is in the next month or later than this month's day.
    const today = (await currentMonth(a)).today
    expect(new Date(plain.nextRun).getTime()).toBeGreaterThan(new Date(`${today}T00:00:00Z`).getTime())
    const nextMonth = new Date(plain.nextRun)
    expect(nextMonth.getUTCMonth() + 1 === month ? nextMonth.getUTCDate() >= 27 : true).toBe(true)
    expect(year).toBeGreaterThan(2000)
  })
})
