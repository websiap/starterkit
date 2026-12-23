import { afterEach, describe, expect, it } from 'vitest'
import type { CashEntry, FoundRequest, InvoiceDetail, OpenInvoices, ReceiptDetail, ReceiptSummary, SentBill, Transfer, TransferRequest } from './contract'
import { pickUniqueCode } from './requests'
import { billed, done, enrollIn, json, linesOf, moneyProblems, newBranch, newProgram, newStaff, newStudent, newTeacher, paid, pay, refused, setRules, teacherSession, withSql, type Api } from './test-support'

// Transfer requests with a unique code (SPEC 6.12).

const sendPost = (a: Api, studentId: number, invoices: unknown[], cookie = a.admin) => a.post(`/api/bimbel/students/${studentId}/transfer-request`, { invoices }, cookie)
const send = (a: Api, studentId: number, invoices: number[], cookie = a.admin) => done<SentBill>(sendPost(a, studentId, invoices, cookie))
const find = async (a: Api, amount: number, cookie = a.admin) => (await done<{ found: FoundRequest | null }>(a.post('/api/bimbel/transfers/find', { amount }, cookie))).found
const recordPost = (a: Api, id: number, over: Record<string, unknown> = {}, cookie = a.admin) => a.post(`/api/bimbel/transfers/requests/${id}/record`, { verify: true, ...over }, cookie)
const verify = (a: Api, id: number) => a.post(`/api/bimbel/transfers/${id}/verify`, {})
const reject = (a: Api, id: number) => a.post(`/api/bimbel/transfers/${id}/reject`, { reason: 'Tidak ada di mutasi' })
const requestsOf = async (a: Api, cookie = a.admin) => (await json<{ items: TransferRequest[] }>(await a.get('/api/bimbel/transfers/requests', cookie))).items
const statuses = async (a: Api) => (await requestsOf(a)).map(request => request.status).reverse()
const waiting = async (a: Api) => (await json<{ items: Transfer[] }>(await a.get('/api/bimbel/transfers'))).items
const cashOf = async (a: Api) => (await json<{ items: CashEntry[] }>(await a.get('/api/bimbel/cash?size=100'))).items.map(entry => [entry.category, entry.amount]).sort()
const invoiceOf = async (a: Api, id: number) => json<InvoiceDetail>(await a.get(`/api/bimbel/invoices/${id}`))
const balanceOf = async (a: Api, id: number) => (await json<OpenInvoices>(await a.get(`/api/bimbel/students/${id}/invoices`))).balance
/** A branch with one open invoice of Rp 250.000, verification and codes on. */
async function sending() {
  const world = await billed()
  await setRules(world.a, { verifyTransfers: true })
  return world
}
/** Another student who owes Rp 250.000. */
async function another(a: Api, branch: number, programId: number, name = 'Ani') {
  const student = await newStudent(a, branch, { name, programId })
  return { student, invoice: (await linesOf(student.id))[0]!.invoice }
}
/** Moves a request to the past, so that it lapsed yesterday. */
const lapse = (id: number) => withSql(sql => sql.exec("UPDATE bimbel_transfer_requests SET sent_on = '2026-01-01', expires_on = '2026-01-31' WHERE id = ?", id).toArray())
/** Takes every code for this sum but those in `free`, with requests of `studentId`. */
const takeCodes = (branch: number, studentId: number, amount: number, free: number[] = []) => withSql((sql) => {
  for (let code = 1; code <= 999; code++) if (!free.includes(code)) sql.exec("INSERT OR IGNORE INTO bimbel_transfer_requests (branch_id, student_id, amount, code, payable, sent_on, expires_on) VALUES (?, ?, ?, ?, ?, '2026-12-01', '2099-01-01')", branch, studentId, amount, code, amount + code)
})

afterEach(async () => { expect(await moneyProblems()).toEqual([]) })

it('picks a free code from 1 to the maximum, and none when all are taken', () => {
  const random = () => 0.5
  expect(pickUniqueCode(new Set(), 10, random)).toBe(6)
  expect(pickUniqueCode(new Set([6, 7]), 10, random)).toBe(8)
  expect(pickUniqueCode(new Set([6, 7, 8, 9, 10]), 10, random)).toBe(1)
  expect(pickUniqueCode(new Set([1, 2, 3]), 3, random)).toBeNull()
})

describe('TC-34: the unique code', () => {
  it('exists before any payment; the amount on the statement finds it; received in one step, the rupiah of the code are income', async () => {
    const { a, student, invoice } = await sending()
    const sent = await send(a, student.id, [invoice])
    expect(sent).toMatchObject({ amount: 250000, reused: false })
    expect(sent.code).toBeGreaterThanOrEqual(1)
    expect(sent.payable).toBe(250000 + sent.code!)
    expect(await withSql(sql => sql.exec('SELECT count(*) AS n FROM bimbel_payments').one().n)).toBe(0)
    expect(await requestsOf(a)).toMatchObject([{ id: sent.id, payable: sent.payable, code: sent.code, status: 'terbuka', invoices: [expect.stringContaining('SPP')] }])

    expect(await find(a, 250000)).toBeNull()
    expect(await find(a, sent.payable)).toMatchObject({ id: sent.id, studentName: student.name, payable: sent.payable, waiting: null })
    await refused(() => a.post('/api/bimbel/transfers/find', { amount: 0 }), 400, 'Nominal minimal Rp 1.')
    await refused(() => recordPost(a, sent.id, { paidOn: '2099-01-01' }), 400, 'Tanggal bayar tidak valid (tidak boleh di masa depan).')

    // Two admins at once: it is received once.
    const answers = await Promise.all([recordPost(a, sent.id, { paidOn: '2026-01-05' }), recordPost(a, sent.id, { paidOn: '2026-01-05' })])
    expect(answers.map(answer => answer.status).sort()).toEqual([201, 409])
    const receipt = await json<ReceiptSummary>(answers.find(answer => answer.status === 201)!)
    await refused(() => recordPost(a, sent.id), 409, 'Permintaan ini sudah diproses.')
    expect(await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${receipt.id}`))).toMatchObject({ number: 'KW/SBY/2026/01/0001', amount: sent.payable, saved: 0, codeIncome: sent.code, payerName: 'Ibu Santoso', method: 'transfer' })
    expect(await withSql(sql => sql.exec('SELECT category, amount FROM bimbel_cash ORDER BY amount').toArray())).toEqual([{ category: 'Pendapatan lain', amount: sent.code }, { category: 'SPP', amount: 250000 }])
    expect(await invoiceOf(a, invoice)).toMatchObject({ status: 'lunas', owed: 0 })
    expect(await balanceOf(a, student.id)).toBe(0)
    expect(await statuses(a)).toEqual(['terpakai'])
    expect(await find(a, sent.payable)).toBeNull()
    const token = await withSql(sql => sql.exec<{ token: string }>('SELECT token FROM bimbel_payments').one().token)
    expect(await (await a.get(`/k/${token}`)).text()).toContain('Kode unik transfer')
    // Voiding the receipt strikes both cash entries.
    await done(a.post(`/api/bimbel/receipts/${receipt.id}/void`, { reason: 'Salah' }))
    expect(await withSql(sql => sql.exec('SELECT count(*) AS n FROM bimbel_cash WHERE voided_at IS NULL').one().n)).toBe(0)
  })

  it('the code goes to the balance when the policy says so', async () => {
    const { a, student, invoice } = await sending()
    await setRules(a, { uniqueCodePolicy: 'saldo' })
    const sent = await send(a, student.id, [invoice])
    const receipt = await done<ReceiptSummary>(recordPost(a, sent.id))
    expect(await balanceOf(a, student.id)).toBe(sent.code)
    expect(await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${receipt.id}`))).toMatchObject({ saved: sent.code, codeIncome: 0 })
    expect(await cashOf(a)).toEqual([['SPP', 250000], ['Saldo siswa', sent.code]].sort())
  })

  it('sent again it keeps its code; other invoices, or a change of what is owed, replace it', async () => {
    const { a, student, invoice, branch } = await sending()
    await enrollIn(a, student.id, (await newProgram(a, 'Modul', [{ name: 'Modul', planType: 'one_time', amount: 90000 }], branch)).id)
    const modul = (await linesOf(student.id)).find(line => line.description === 'Modul')!.invoice
    const first = await send(a, student.id, [invoice])
    expect(await send(a, student.id, [invoice])).toEqual({ ...first, reused: true })
    const both = await send(a, student.id, [modul, invoice])
    expect(both).toMatchObject({ amount: 340000, reused: false })
    expect(await send(a, student.id, [invoice, modul, invoice])).toEqual({ ...both, reused: true })
    expect(await statuses(a)).toEqual(['batal', 'terbuka'])
    expect(await find(a, first.payable)).toBeNull()

    const line = (await invoiceOf(a, invoice)).lines[0]!.id
    const steps: (() => Promise<unknown>)[] = [
      () => paid(a, student.id, [[invoice, 10000]]),
      async () => { const { id } = await done<{ id: number }>(a.post(`/api/bimbel/invoice-lines/${line}/credit-notes`, { amount: 5000, reason: 'Libur' })); await send(a, student.id, [invoice, modul]); return done(a.post(`/api/bimbel/credit-notes/${id}/void`, { reason: 'Salah' })) },
      async () => done(a.post(`/api/bimbel/receipts/${(await invoiceOf(a, invoice)).payments[0]!.id}/void`, { reason: 'Salah' })),
      () => done(a.post(`/api/bimbel/invoices/${modul}/void`, { reason: 'Salah' })),
    ]
    let last = both
    for (const [i, step] of steps.entries()) {
      await step()
      expect(await find(a, last.payable), `step ${i}`).toBeNull()
      expect((await requestsOf(a))[0]!.status, `step ${i}`).toBe('batal')
      if (i < 3) last = await send(a, student.id, [invoice, modul])
    }
    await refused(() => sendPost(a, student.id, [modul]), 409, 'Tagihan dibatalkan.')
  })

  it('two open requests never ask for the same amount, across branches too; the database refuses it as well', async () => {
    const { a, branch, student, invoice, program } = await sending()
    const mlg = await newBranch(a, 'MLG')
    const far = await another(a, mlg, program.id)
    // Only code 500 is free: the first gets it, the second none.
    await takeCodes(mlg, far.student.id, 250000, [500])
    const sent = await send(a, student.id, [invoice])
    expect(sent.code).toBe(500)
    const none = await send(a, far.student.id, [far.invoice])
    expect(none).toMatchObject({ code: null, payable: 250000, reused: false })
    expect((await requestsOf(a))[0]).toMatchObject({ code: null, payable: 250000, status: 'terbuka' })
    expect(await find(a, 250000)).toBeNull()
    await expect(withSql(sql => sql.exec("INSERT INTO bimbel_transfer_requests (branch_id, student_id, amount, code, payable, sent_on, expires_on) VALUES (?, ?, 250000, 500, 250500, '2026-12-01', '2099-01-01')", branch, student.id).toArray())).rejects.toThrow(/UNIQUE/)
    // Once a code is free again, sending that bill again gets it.
    await done(recordPost(a, sent.id))
    expect(await send(a, far.student.id, [far.invoice])).toMatchObject({ code: 500, reused: false })
  })

  it('a lapsed code is given out again and its amount no longer found, unless a transfer for it waits', async () => {
    const { a, branch, student, invoice, program } = await sending()
    const ani = await another(a, branch, program.id)
    await takeCodes(branch, ani.student.id, 250000, [7])
    const first = await send(a, student.id, [invoice])
    await lapse(first.id)
    expect(await statuses(a)).toContain('kedaluwarsa')
    expect(await find(a, first.payable)).toBeNull()
    const second = await send(a, ani.student.id, [ani.invoice])
    expect(second.code).toBe(7)
    // The same bill again: its old request lapsed, so it asks for a new code, and there is none.
    expect(await send(a, student.id, [invoice])).toMatchObject({ code: null, reused: false })

    const held = await done<ReceiptSummary>(recordPost(a, second.id, { verify: false }))
    expect(held.number).toBeNull()
    await lapse(second.id)
    expect(await find(a, second.payable)).toMatchObject({ id: second.id, waiting: { paymentId: held.id, recordedBy: 'owner' } })
    expect(await send(a, student.id, [invoice])).toMatchObject({ code: null })
    await done(verify(a, held.id))
    expect(await send(a, student.id, [invoice])).toMatchObject({ code: 7 })
  })

  it('`Catat dulu` reserves it; rejecting opens it again, also for the search', async () => {
    const { a, student, invoice } = await sending()
    const sent = await send(a, student.id, [invoice])
    const held = await done<ReceiptSummary>(recordPost(a, sent.id, { verify: false }))
    expect(await waiting(a)).toMatchObject([{ id: held.id, amount: sent.payable, code: sent.code, reopens: true, surplus: 0 }])
    expect(await cashOf(a)).toEqual([])
    expect(await statuses(a)).toEqual(['menunggu'])
    await refused(() => recordPost(a, sent.id), 409, 'Permintaan ini sudah diproses.')
    await done(reject(a, held.id))
    expect(await find(a, sent.payable)).toMatchObject({ id: sent.id, waiting: null })
    await done(recordPost(a, sent.id))
    expect(await withSql(sql => sql.exec("SELECT action FROM bimbel_audit WHERE action LIKE 'Tagihan dikirim' OR (action LIKE 'Transfer %' AND action NOT LIKE '%diatur') ORDER BY id").toArray().map(row => row.action))).toEqual(['Tagihan dikirim', 'Transfer dicatat', 'Transfer ditolak', 'Transfer diverifikasi'])
  })

  it('a bill paid another way while its transfer waits: the sum goes to the balance, the code stays income, and nobody else gets the amount', async () => {
    const { a, branch, student, invoice, program } = await sending()
    const ani = await another(a, branch, program.id)
    await takeCodes(branch, ani.student.id, 250000, [7])
    const sent = await send(a, student.id, [invoice])
    const held = await done<ReceiptSummary>(recordPost(a, sent.id, { verify: false }))
    await paid(a, student.id, [[invoice, 250000]])
    expect((await requestsOf(a))[0]!.status).toBe('menunggu')
    expect(await send(a, ani.student.id, [ani.invoice])).toMatchObject({ code: null })
    expect(await find(a, sent.payable)).toMatchObject({ waiting: { paymentId: held.id } })
    expect(await waiting(a)).toMatchObject([{ surplus: 250000, reopens: false }])
    await done(verify(a, held.id))
    expect(await balanceOf(a, student.id)).toBe(250000)
  })

  it('a branch admin sends and finds within the own branch only; a teacher neither', async () => {
    const { a, branch, student, invoice, program } = await sending()
    const mlg = await newBranch(a, 'MLG')
    const far = await another(a, mlg, program.id)
    const [own, theirs] = [await send(a, student.id, [invoice]), await send(a, far.student.id, [far.invoice])]
    const staff = await newStaff(a, 'admin-sby', branch)
    expect(await find(a, own.payable, staff)).toMatchObject({ id: own.id })
    expect(await find(a, theirs.payable, staff)).toBeNull()
    expect(await find(a, theirs.payable)).toMatchObject({ branchName: 'Cabang MLG' })
    expect((await requestsOf(a, staff)).map(request => request.id)).toEqual([own.id])
    await refused(() => recordPost(a, theirs.id, {}, staff), 404, 'Permintaan tidak ditemukan.')
    await refused(() => sendPost(a, far.student.id, [far.invoice], staff), 404, 'Siswa tidak ditemukan.')
    await refused(() => sendPost(a, student.id, [far.invoice], staff), 404, 'Tagihan tidak ditemukan.')
    await done(recordPost(a, own.id, {}, staff))
    const guru = await teacherSession(a, (await newTeacher(a, [branch])).id, 'g-001')
    await refused(() => sendPost(a, student.id, [invoice], guru), 403, 'Anda tidak punya akses ke halaman ini.')
    await refused(() => a.post('/api/bimbel/transfers/find', { amount: theirs.payable }, guru), 403, 'Anda tidak punya akses ke halaman ini.')
    expect((await a.get('/api/bimbel/transfers/requests', guru)).status).toBe(403)
  })

  it('needs verification, codes and an account; and at least one open invoice', async () => {
    const { a, student, invoice } = await billed()
    const rules = { verifyTransfers: true, transferInfo: '', uniqueCode: true, uniqueCodePolicy: 'pendapatan', autoApplyBalance: true, lateFee: 0, graceDays: 7 }
    await refused(() => sendPost(a, student.id, [invoice]), 409, 'Kode unik sedang dimatikan.')
    await refused(() => a.put('/api/bimbel/payment-rules', rules), 400, 'Isi rekening tujuan dulu.')
    await refused(() => a.put('/api/bimbel/payment-rules', { ...rules, transferInfo: 'BCA', uniqueCodePolicy: 'lain' }), 400, 'Pilih ke mana uang dari kode unik masuk.')
    await done(a.put('/api/bimbel/payment-rules', { ...rules, uniqueCode: false }))
    expect(await json(await a.get('/api/bimbel/defaults'))).toMatchObject({ verifyTransfers: true, uniqueCode: false })
    await refused(() => sendPost(a, student.id, [invoice]), 409, 'Kode unik sedang dimatikan.')
    await setRules(a, { uniqueCode: true, transferInfo: 'BCA 123' })
    expect(await json(await a.get('/api/bimbel/defaults'))).toMatchObject({ uniqueCode: true, transferInfo: 'BCA 123' })
    await refused(() => sendPost(a, student.id, []), 400, 'Pilih minimal satu tagihan.')
    await done(pay(a, student.id, [[invoice, 250000]]))
    await refused(() => sendPost(a, student.id, [invoice]), 409, 'Tagihan ini sudah lunas.')
  })
})
