import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import type { InvoiceDetail, ReceiptDetail, Registered, StudentCard } from './contract'
import { addMonths } from './periods'
import { api, billed, currentMonth, enrollIn, json, linesOf, newBranch, newProgram, newStaff, newStudent, newTeacher, paid, pay, run, studentBody, teacherSession, withSql, type Api } from './test-support'

type Cash = { category: string; amount: number; voided: number }
const cash = (paymentId: number) => withSql(sql => sql.exec<Cash>("SELECT category, amount, voided_at IS NOT NULL AS voided FROM bimbel_cash WHERE source = 'pembayaran' AND source_id = ? ORDER BY id", paymentId).toArray())
const count = (table: string) => withSql(sql => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)
const invoiceOf = async (a: Api, id: number) => json<InvoiceDetail>(await a.get(`/api/bimbel/invoices/${id}`))
const receiptOf = async (a: Api, id: number) => json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${id}`))

/** A student whose invoices are due on two days next month: [one-time + DP, monthly fee + book]. */
async function twoInvoices() {
  const a = await api()
  const branch = await newBranch(a, 'SBY')
  const next = addMonths((await currentMonth(a)).today.slice(0, 7), 1)
  const program = await newProgram(a, 'Intensif', [
    { name: 'SPP', planType: 'recurring', params: { dueDay: 20 }, amount: 200000 }, { name: 'Buku', planType: 'recurring', params: { dueDay: 20 }, amount: 50000 },
    { name: 'Paket', planType: 'installment', params: { dp: 300000, count: 2, dueDay: 1 }, amount: 900000 }, { name: 'Pendaftaran', planType: 'one_time', amount: 100000 },
  ])
  const student = await newStudent(a, branch)
  await enrollIn(a, student.id, program.id, { startOn: `${next}-01` })
  const [first, second] = [...new Set((await linesOf(student.id)).map(line => line.invoice))] as [number, number]
  return { a, branch, program, student: student.id, first, second, next }
}

describe('paying', () => {
  it('TC-10: a full payment settles the invoice with one receipt and one cash entry; paying again is refused', async () => {
    const { a, student, invoice } = await billed()
    const { today } = await currentMonth(a)
    const receipt = await paid(a, student.id, [[invoice, 250000]], { payerName: '' })
    expect(receipt).toMatchObject({ number: `KW/SBY/${today.slice(0, 4)}/${today.slice(5, 7)}/0001`, amount: 250000 })
    expect(await invoiceOf(a, invoice)).toMatchObject({ status: 'lunas', paid: 250000, owed: 0, payments: [{ number: receipt.number, amount: 250000, recordedBy: 'owner' }] })
    expect(await cash(receipt.id)).toEqual([{ category: 'SPP', amount: 250000, voided: 0 }])
    expect(await receiptOf(a, receipt.id)).toMatchObject({ payerName: 'Ibu Santoso', paidOn: today }) // the parent, when no payer is named
    const again = await pay(a, student.id, [[invoice, 1000]])
    expect(again.status).toBe(409)
    expect(await json(again)).toEqual({ error: 'Tagihan ini sudah lunas.' })
    expect(await count('bimbel_payments')).toBe(1)
  })

  it('TC-11: part payments go up to `lunas`; 0 or more than what is left writes nothing', async () => {
    const { a, student, invoice } = await billed()
    await paid(a, student.id, [[invoice, 100000]])
    expect(await invoiceOf(a, invoice)).toMatchObject({ status: 'sebagian', paid: 100000, owed: 150000 })
    for (const amount of [0, -5, 1.5, 150001]) {
      const refused = await pay(a, student.id, [[invoice, amount]])
      expect(refused.status, String(amount)).toBe(400)
      expect(await json(refused)).toEqual({ error: 'Nominal harus antara Rp 1 dan sisa tagihan.' })
    }
    expect([await count('bimbel_payments'), await count('bimbel_cash')]).toEqual([1, 1])
    await paid(a, student.id, [[invoice, 50000]])
    await paid(a, student.id, [[invoice, 100000]])
    const detail = await invoiceOf(a, invoice)
    expect(detail).toMatchObject({ status: 'lunas', paid: 250000 })
    expect(detail.payments.map(payment => payment.amount)).toEqual([100000, 50000, 100000])
    expect(new Set(detail.payments.map(payment => payment.number)).size).toBe(3)
  })

  it('TC-24: one payment over two invoices and several categories is one receipt; a failing invoice writes nothing', async () => {
    const { a, student, first, second } = await twoInvoices()
    expect((await pay(a, student, [[first, 400000], [second, 250001]])).status).toBe(400)
    expect((await pay(a, student, [[first, 1], [first, 1]])).status).toBe(400)
    expect([await count('bimbel_payments'), await count('bimbel_allocations'), await count('bimbel_cash'), await count('bimbel_receipt_counters')]).toEqual([0, 0, 0, 0])

    // 350,000 on the first: the one-time fee is filled before the DP, although it comes later in the program.
    const receipt = await paid(a, student, [[first, 350000], [second, 250000]])
    expect(receipt).toMatchObject({ amount: 600000 })
    expect(receipt.number).toMatch(/\/0001$/)
    expect((await receiptOf(a, receipt.id)).lines.map(line => [line.description.split(' ')[0], line.amount, line.leftAfter, line.installment])).toEqual([
      ['Pendaftaran', 100000, 0, null], ['Paket,', 250000, 50000, 1], ['SPP', 200000, 0, null], ['Buku', 50000, 0, null],
    ])
    expect((await cash(receipt.id)).map(row => [row.category, row.amount])).toEqual([['Pendaftaran', 100000], ['Paket', 250000], ['SPP', 200000], ['Buku', 50000]])
    expect([(await invoiceOf(a, first)).owed, (await invoiceOf(a, second)).status]).toEqual([50000, 'lunas'])
  })

  it('TC-25: voiding gives each invoice its money back, voids every cash entry, keeps the number; central admin only', async () => {
    const { a, branch, student, first, second } = await twoInvoices()
    const staff = await newStaff(a, 'admin-sby', branch)
    const receipt = await paid(a, student, [[first, 350000], [second, 250000]])
    const drop = (body: unknown, cookie = a.admin, id = receipt.id) => a.post(`/api/bimbel/receipts/${id}/void`, body, cookie)
    expect((await drop({ reason: 'Salah' }, staff)).status).toBe(403)
    expect((await drop({ reason: '' })).status).toBe(400)
    expect((await drop({ reason: 'x' }, a.admin, 999)).status).toBe(404)
    expect((await drop({ reason: 'Salah input' })).status).toBe(200)
    expect(await json(await drop({ reason: 'Lagi' }))).toEqual({ error: 'Kwitansi ini sudah dibatalkan.' })
    for (const [id, owed] of [[first, 400000], [second, 250000]] as const) expect(await invoiceOf(a, id)).toMatchObject({ status: 'belum_bayar', paid: 0, owed, payments: [{ voided: true, voidReason: 'Salah input' }] })
    expect((await cash(receipt.id)).every(row => row.voided === 1)).toBe(true)
    expect(await receiptOf(a, receipt.id)).toMatchObject({ voided: true, voidReason: 'Salah input', amount: 600000 })
    // The money can come in again, under the next number.
    const next = await paid(a, student, [[first, 400000]])
    expect(next.number).toMatch(/\/0002$/)
    expect((await receiptOf(a, next.id)).lines.map(line => line.installment)).toEqual([null, null])
  })

  it('numbers receipts per branch and month of payment', async () => {
    const { a, student, invoice, program } = await billed()
    const other = await newStudent(a, await newBranch(a, 'MLG'), { programId: program.id })
    const theirs = (await linesOf(other.id))[0]!.invoice
    const numbers: string[] = []
    for (const [id, target, paidOn] of [[student.id, invoice, '2026-01-05'], [student.id, invoice, '2026-02-05'], [other.id, theirs, '2026-01-06'], [student.id, invoice, '2026-01-20']] as const) numbers.push((await paid(a, id, [[target, 1000]], { paidOn })).number)
    expect(numbers).toEqual(['KW/SBY/2026/01/0001', 'KW/SBY/2026/02/0001', 'KW/MLG/2026/01/0001', 'KW/SBY/2026/01/0002'])
  })

  it('refuses a voided invoice, another student’s, a future date and a wrong method', async () => {
    const { a, branch, student, invoice, program } = await billed()
    const other = await newStudent(a, branch, { name: 'Ani', programId: program.id })
    const theirs = (await linesOf(other.id))[0]!.invoice
    expect(await json(await pay(a, student.id, [[theirs, 1000]]))).toEqual({ error: 'Tagihan tidak ditemukan.' })
    expect((await pay(a, student.id, [[invoice, 1000]], { paidOn: '2999-01-01' })).status).toBe(400)
    expect((await pay(a, student.id, [[invoice, 1000]], { method: 'kartu' })).status).toBe(400)
    expect((await pay(a, student.id, [])).status).toBe(400)
    await a.post(`/api/bimbel/invoices/${invoice}/void`, { reason: 'Libur' })
    expect(await json(await pay(a, student.id, [[invoice, 1000]]))).toEqual({ error: 'Tagihan dibatalkan.' })
  })
})

describe('paying at registration (TC-19)', () => {
  it('covers the one-time fees and the DP with one receipt, and leaves the monthly fee due that day open', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const { today } = await currentMonth(a)
    const program = await newProgram(a, 'Intensif', [
      { name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'SPP', planType: 'recurring', amount: 200000 }, { name: 'Paket', planType: 'installment', params: { dp: 300000, count: 3, dueDay: 28 }, amount: 900000 },
    ])
    const response = await a.post(`/api/bimbel/students?cabang=${branch}`, studentBody({ programId: program.id, discount: 25000, payNow: true, method: 'transfer' }))
    expect(response.status).toBe(201)
    const { student, receipt, invoices } = await json<Registered>(response)
    expect(receipt).toMatchObject({ amount: 375000 })
    expect(invoices).toBeGreaterThan(0)
    expect(await cash(receipt!.id)).toEqual([{ category: 'Pendaftaran', amount: 75000, voided: 0 }, { category: 'Paket', amount: 300000, voided: 0 }])
    expect(await receiptOf(a, receipt!.id)).toMatchObject({ method: 'transfer', paidOn: today, payerName: 'Ibu Santoso', leftAfter: 200000 })
    const due = (await linesOf(student.id)).filter(line => line.dueOn === today)
    expect(due.map(line => line.key)).toEqual(['once', today.slice(0, 7), 'dp'])
    expect(await invoiceOf(a, due[0]!.invoice)).toMatchObject({ status: 'sebagian', owed: 200000 })
  })

  it('makes no receipt when nothing is due upfront, also when the discount covers it', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const program = await newProgram(a, 'Biasa', [{ name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'SPP', planType: 'recurring', amount: 200000 }])
    const register = async (over: Record<string, unknown>) => json<Registered>(await a.post(`/api/bimbel/students?cabang=${branch}`, studentBody({ programId: program.id, ...over })))
    expect((await register({ payNow: true, discount: 100000 })).receipt).toBeNull()
    expect((await register({ name: 'Ani' })).receipt).toBeNull()
    expect([await count('bimbel_payments'), await count('bimbel_cash')]).toEqual([0, 0])
  })
})

describe('receipts and the private link', () => {
  it('shows each line, which part payment it was and what was left right after it, also later on', async () => {
    const { a, student, first, next } = await twoInvoices()
    const one = await paid(a, student, [[first, 150000]])
    const two = await paid(a, student, [[first, 250000]])
    await run(addMonths(next, 1))
    expect(await receiptOf(a, one.id)).toMatchObject({ studentName: 'Budi Santoso', businessName: 'Lembaga Bimbingan Belajar', recordedBy: 'owner', leftAfter: 250000, lines: [{ description: 'Pendaftaran', amount: 100000, leftAfter: 0, installment: null }, { amount: 50000, leftAfter: 250000, installment: 1 }] })
    expect(await receiptOf(a, two.id)).toMatchObject({ leftAfter: 0, lines: [{ amount: 250000, leftAfter: 0, installment: 2 }] })

    const { token } = await receiptOf(a, one.id)
    const page = await call(`/k/${token}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(page.headers.get('x-robots-tag')).toContain('noindex')
    const html = await page.text()
    for (const text of [one.number, 'Budi Santoso', 'Pendaftaran', 'Paket, DP', 'cicilan ke-1', 'Seratus lima puluh ribu rupiah']) expect(html).toContain(text)
    for (const text of ['6281234567890', token, 'telah dibatalkan', 'owner']) expect(html).not.toContain(text)
    expect((await call('/k/abcdefghijklmnopqrstuv')).status).toBe(404)
    expect((await call('/k/short')).status).toBe(404)
    await a.post(`/api/bimbel/receipts/${one.id}/void`, { reason: 'Rahasia' })
    const voided = await (await call(`/k/${token}`)).text()
    expect(voided).toContain('Kwitansi ini telah dibatalkan.')
    expect(voided).not.toContain('Rahasia')
    // The second receipt is now the only payment left on the DP, but the registration is open again.
    expect(await receiptOf(a, two.id)).toMatchObject({ leftAfter: 150000, lines: [{ leftAfter: 50000, installment: 1 }] })
  })

  it('TC-27, TC-15: keeps payments, receipts and the student card inside the branch, and away from teachers', async () => {
    const { a, branch, student, invoice } = await billed()
    const receipt = await paid(a, student.id, [[invoice, 100000]])
    const outside = await newStaff(a, 'admin-mlg', await newBranch(a, 'MLG'))
    const teacher = await teacherSession(a, (await newTeacher(a, [branch])).id, 'bu-sari')
    for (const [cookie, status] of [[outside, 404], [teacher, 403]] as const) {
      const answers = [
        await a.get(`/api/bimbel/receipts/${receipt.id}`, cookie), await a.post(`/api/bimbel/receipts/${receipt.id}/sent`, {}, cookie), await a.get(`/api/bimbel/students/${student.id}/card`, cookie),
        await pay(a, student.id, [[invoice, 1000]], {}, cookie), await a.get(`/api/bimbel/students/${student.id}/invoices`, cookie), await a.get(`/api/bimbel/invoices/${invoice}`, cookie),
      ]
      expect(answers.map(response => response.status)).toEqual(answers.map(() => status))
    }
    expect((await receiptOf(a, receipt.id)).sentAt).toBeNull()
    expect((await a.post(`/api/bimbel/receipts/${receipt.id}/sent`, {})).status).toBe(200)
    expect((await receiptOf(a, receipt.id)).sentAt).not.toBeNull()

    const card = await json<StudentCard>(await a.get(`/api/bimbel/students/${student.id}/card`))
    expect(card).toMatchObject({ student: { id: student.id }, enrollments: [{ programName: 'Bulanan', status: 'aktif' }], invoices: [{ id: invoice, owed: 150000 }], payments: [{ id: receipt.id, amount: 100000, voided: false }] })
  })
})
