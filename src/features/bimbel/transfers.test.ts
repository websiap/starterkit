import { afterEach, describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import type { ArrearsRow, BranchDashboard, CentralDashboard, InvoiceDetail, InvoiceList, Me, OpenInvoices, ReceiptDetail, ReceiptSummary, Registered, StudentCard, Transfer } from './contract'
import { api, billed, currentMonth, done, enrollIn, json, linesOf, moneyProblems, newBranch, newProgram, newStaff, newStudent, newTeacher, paid, pay, refused, setRules, studentBody, teacherSession, withSql, type Api } from './test-support'

// Transfers that wait until they were found on the bank statement (SPEC 6.12).

const TRANSFER = { method: 'transfer' }
const transfersOf = async (a: Api, cookie = a.admin, query = '') => (await json<{ items: Transfer[] }>(await a.get(`/api/bimbel/transfers${query}`, cookie))).items
const verify = (a: Api, id: number, cookie = a.admin) => a.post(`/api/bimbel/transfers/${id}/verify`, {}, cookie)
const reject = (a: Api, id: number, cookie = a.admin, reason = 'Tidak ada di mutasi') => a.post(`/api/bimbel/transfers/${id}/reject`, { reason }, cookie)
const invoiceOf = async (a: Api, id: number) => json<InvoiceDetail>(await a.get(`/api/bimbel/invoices/${id}`))
const cardOf = async (a: Api, id: number) => json<StudentCard>(await a.get(`/api/bimbel/students/${id}/card`))
const openOf = async (a: Api, id: number) => json<OpenInvoices>(await a.get(`/api/bimbel/students/${id}/invoices`))
const cashOf = () => withSql(sql => sql.exec<{ category: string; amount: number; date: string }>('SELECT category, amount, date FROM bimbel_cash ORDER BY id').toArray())
const meOf = async (a: Api, cookie = a.admin) => json<Me>(await a.get('/api/bimbel/me', cookie))
/** A branch with one open invoice of Rp 250.000 and verification on. */
async function verifying() {
  const world = await billed()
  await setRules(world.a, { verifyTransfers: true })
  return world
}

afterEach(async () => { expect(await moneyProblems()).toEqual([]) })

describe('TC-33: verifying transfers', () => {
  it('off: a transfer is received at once and nothing waits', async () => {
    const { a, student, invoice } = await billed()
    expect((await meOf(a)).transfers).toBe(false)
    expect(await done(pay(a, student.id, [[invoice, 250000]], TRANSFER))).toMatchObject({ number: expect.stringMatching(/^KW\/SBY\//), amount: 250000 })
    expect(await invoiceOf(a, invoice)).toMatchObject({ status: 'lunas', waiting: false })
    expect(await transfersOf(a)).toEqual([])
  })

  it('on: it waits without a number, allocation or cash entry; cash never waits; verifying does it all, once', async () => {
    const { a, student, invoice } = await verifying()
    const { today } = await currentMonth(a)
    const sent = await done<ReceiptSummary>(pay(a, student.id, [[invoice, 200000]], { ...TRANSFER, paidOn: '2026-01-05' }))
    expect(sent).toEqual({ id: sent.id, number: null, amount: 200000 })

    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 0, owed: 250000, status: 'belum_bayar', waiting: true, payments: [] })
    expect((await json<InvoiceList>(await a.get('/api/bimbel/invoices'))).items).toMatchObject([{ id: invoice, waiting: true }])
    expect(await openOf(a, student.id)).toMatchObject({ items: [{ owed: 250000, waiting: true }], waiting: [{ payerName: 'Ibu Santoso', amount: 200000 }] })
    expect((await cardOf(a, student.id)).payments).toMatchObject([{ id: sent.id, number: null, status: 'menunggu', amount: 200000 }])
    expect(await cashOf()).toEqual([])
    expect(await transfersOf(a)).toEqual([{ id: sent.id, studentId: student.id, studentName: student.name, grade: 3, branchName: 'Cabang SBY', payerName: 'Ibu Santoso', paidOn: '2026-01-05', amount: 200000, recordedBy: 'owner', invoices: [expect.stringContaining('SPP')], surplus: 0, code: null, reopens: false }])
    // It is no receipt: neither to staff nor behind a link.
    expect((await a.get(`/api/bimbel/receipts/${sent.id}`)).status).toBe(404)
    await refused(() => a.post(`/api/bimbel/receipts/${sent.id}/void`, { reason: 'x' }), 404, 'Kwitansi tidak ditemukan.')
    await refused(() => a.post(`/api/bimbel/receipts/${sent.id}/sent`, {}), 404, 'Kwitansi tidak ditemukan.')
    expect(await withSql(sql => sql.exec('SELECT token, number FROM bimbel_payments WHERE id = ?', sent.id).one())).toEqual({ token: null, number: null })

    // Two admins at once: one receives it, the other is told.
    const answers = await Promise.all([verify(a, sent.id), verify(a, sent.id)])
    expect(answers.map(answer => answer.status).sort()).toEqual([200, 409])
    await refused(() => verify(a, sent.id), 409, 'Transfer ini sudah diproses.')
    await refused(() => reject(a, sent.id), 409, 'Transfer ini sudah diproses.')
    // Number and cash follow the date of the transfer, not of the check.
    expect(await cashOf()).toMatchObject([{ amount: 200000, date: '2026-01-05', category: 'SPP' }])
    expect(await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${sent.id}`))).toMatchObject({ number: 'KW/SBY/2026/01/0001', paidOn: '2026-01-05', amount: 200000, leftAfter: 50000, saved: 0 })
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 200000, owed: 50000, waiting: false })

    expect(await done(pay(a, student.id, [[invoice, 50000]]))).toMatchObject({ number: expect.stringContaining(`/${today.slice(0, 4)}/${today.slice(5, 7)}/`) })
  })

  it('what an invoice no longer needs goes to the balance, also when it was paid in full, credited or voided', async () => {
    const { a, student, invoice, program, branch } = await verifying()
    const waiting = await done<ReceiptSummary>(pay(a, student.id, [[invoice, 200000]], { ...TRANSFER, received: 220000, toBalance: true }))
    await paid(a, student.id, [[invoice, 100000]])
    expect(await transfersOf(a)).toMatchObject([{ amount: 220000, surplus: 50000 }])
    const receipt = await done<ReceiptSummary>(verify(a, waiting.id))
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 250000, owed: 0, status: 'lunas' })
    expect((await cardOf(a, student.id)).ledger).toMatchObject([{ kind: 'lebih', delta: 70000, note: 'Kelebihan bayar' }])
    expect(await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${receipt.id}`))).toMatchObject({ saved: 70000, lines: [{ amount: 150000 }] })
    expect((await cashOf()).map(entry => [entry.category, entry.amount])).toEqual(expect.arrayContaining([['SPP', 150000], ['Saldo siswa', 70000]]))

    const other = await newStudent(a, branch, { name: 'Ani', programId: program.id })
    const theirs = (await linesOf(other.id))[0]!.invoice
    const late = await done<ReceiptSummary>(pay(a, other.id, [[theirs, 250000]], TRANSFER))
    await done(a.post(`/api/bimbel/invoices/${theirs}/void`, { reason: 'Salah' }))
    expect(await transfersOf(a)).toMatchObject([{ surplus: 250000 }])
    await done(verify(a, late.id))
    expect(await invoiceOf(a, theirs)).toMatchObject({ status: 'batal', paid: 0, owed: 0 })
    expect((await openOf(a, other.id)).balance).toBe(250000)
    // Voiding that receipt takes it out of the balance again.
    await done(a.post(`/api/bimbel/receipts/${late.id}/void`, { reason: 'Salah' }))
    expect((await openOf(a, other.id)).balance).toBe(0)
  })

  it('a deposit waits too', async () => {
    const { a, student } = await verifying()
    const { id } = await done<ReceiptSummary>(pay(a, student.id, [], { ...TRANSFER, received: 75000, toBalance: true }))
    expect(await transfersOf(a)).toMatchObject([{ invoices: [], surplus: 0, amount: 75000 }])
    expect((await openOf(a, student.id)).balance).toBe(0)
    await done(verify(a, id))
    expect((await cardOf(a, student.id)).ledger).toMatchObject([{ delta: 75000, note: 'Setoran' }])
  })

  it('rejecting needs a reason, keeps the invoices open and the payment as a record', async () => {
    const { a, student, invoice } = await verifying()
    const { id } = await done<ReceiptSummary>(pay(a, student.id, [[invoice, 250000]], TRANSFER))
    await refused(() => reject(a, id, a.admin, ' '), 400, 'Alasan wajib diisi.')
    await done(reject(a, id))
    await refused(() => verify(a, id), 409, 'Transfer ini sudah diproses.')
    expect(await invoiceOf(a, invoice)).toMatchObject({ owed: 250000, waiting: false })
    expect(await transfersOf(a)).toEqual([])
    expect((await cardOf(a, student.id)).payments).toMatchObject([{ status: 'ditolak', rejectReason: 'Tidak ada di mutasi', number: null }])
    expect(await cashOf()).toEqual([])
    expect(await withSql(sql => sql.exec("SELECT action FROM bimbel_audit WHERE action LIKE 'Transfer %' ORDER BY id").toArray().map(row => row.action))).toEqual(['Transfer dan denda diatur', 'Transfer ditolak'])
  })

  it('a branch admin does both for the own branch, sees no other, and a teacher none', async () => {
    const { a, branch, student, invoice, program } = await verifying()
    const other = await newBranch(a, 'MLG')
    const far = await newStudent(a, other, { name: 'Ani', programId: program.id })
    const [own, own2, theirs] = [await done<ReceiptSummary>(pay(a, student.id, [[invoice, 100000]], TRANSFER)), await done<ReceiptSummary>(pay(a, student.id, [[invoice, 50000]], TRANSFER)), await done<ReceiptSummary>(pay(a, far.id, [[(await linesOf(far.id))[0]!.invoice, 250000]], TRANSFER))]
    const staff = await newStaff(a, 'admin-sby', branch)
    expect((await transfersOf(a, staff)).map(row => row.id)).toEqual([own.id, own2.id])
    expect((await a.get(`/api/bimbel/transfers?cabang=${other}`, staff)).status).toBe(404)
    expect((await transfersOf(a)).map(row => row.id)).toEqual([own.id, own2.id, theirs.id])
    expect((await transfersOf(a, a.admin, `?cabang=${other}`)).map(row => row.id)).toEqual([theirs.id])
    await refused(() => verify(a, theirs.id, staff), 404, 'Transfer tidak ditemukan.')
    await refused(() => reject(a, theirs.id, staff), 404, 'Transfer tidak ditemukan.')
    await refused(() => verify(a, 999, staff), 404, 'Transfer tidak ditemukan.')
    const home = await json<BranchDashboard>(await a.get('/api/bimbel/dashboard', staff))
    expect(home.waiting).toEqual({ count: 2, amount: 150000 })
    expect((await json<CentralDashboard>(await a.get('/api/bimbel/dashboard'))).waiting).toEqual({ count: 3, amount: 400000 })
    await done(verify(a, own.id, staff))
    await done(reject(a, own2.id, staff))
    expect(await withSql(sql => sql.exec("SELECT u.username FROM bimbel_payments p JOIN users u ON u.id = p.verified_by ORDER BY p.id").toArray().map(row => row.username))).toEqual(['admin-sby', 'admin-sby'])

    const guru = await teacherSession(a, (await newTeacher(a, [branch])).id, 'g-001')
    expect((await a.get('/api/bimbel/transfers', guru)).status).toBe(403)
    await refused(() => verify(a, theirs.id, guru), 403, 'Anda tidak punya akses ke halaman ini.')
    expect((await meOf(a, guru)).transfers).toBe(false)
    expect((await call(`/api/bimbel/transfers/${theirs.id}/verify`, { method: 'POST', body: {} })).status).toBe(401)
  })

  it('turned off, a waiting one stays, can be verified, and keeps the menu entry until then', async () => {
    const { a, student, invoice } = await verifying()
    const { id } = await done<ReceiptSummary>(pay(a, student.id, [[invoice, 100000]], TRANSFER))
    expect(await setRules(a, { verifyTransfers: false })).toMatchObject({ verifyTransfers: false, waiting: 1 })
    expect(await done(pay(a, student.id, [[invoice, 50000]], TRANSFER))).toMatchObject({ number: expect.any(String) })
    expect((await meOf(a)).transfers).toBe(true)
    await done(verify(a, id))
    expect((await meOf(a)).transfers).toBe(false)
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 150000, owed: 100000 })
  })

  it('paying at registration by transfer waits too, and fills the one-time fees and the DP when it is verified', async () => {
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    await setRules(a, { verifyTransfers: true })
    const program = await newProgram(a, 'Intensif', [
      { name: 'SPP', planType: 'recurring', amount: 200000 }, { name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'Paket', planType: 'installment', params: { dp: 300000, count: 3, dueDay: 28 }, amount: 900000 },
    ])
    const { student, receipt } = await done<Registered>(a.post(`/api/bimbel/students?cabang=${branch}`, studentBody({ programId: program.id, payNow: true, method: 'transfer' })))
    expect(receipt).toMatchObject({ number: null, amount: 400000 })
    expect((await openOf(a, student.id)).items.some(invoice => invoice.waiting)).toBe(true)
    await done(verify(a, receipt!.id))
    expect((await json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${receipt!.id}`))).lines.map(line => line.amount)).toEqual([100000, 300000])
    // Another program for a student with balance: it does not pay what the waiting transfer was sent for.
    await paid(a, student.id, [], { received: 500000, toBalance: true })
    const more = await newProgram(a, 'Modul', [{ name: 'Modul', planType: 'one_time', amount: 90000 }])
    await enrollIn(a, student.id, more.id, { payNow: true, method: 'transfer' })
    expect((await openOf(a, student.id)).balance).toBe(500000)
    expect(await transfersOf(a)).toMatchObject([{ amount: 90000, surplus: 0 }])
  })
})

describe('the options of `Transfer & denda`', () => {
  it('only the central admin reads and saves them; the starter’s settings API does not know them', async () => {
    const { a, branch } = await billed()
    const staff = await newStaff(a, 'admin-sby', branch)
    expect(await json(await a.get('/api/bimbel/payment-rules'))).toMatchObject({ verifyTransfers: false, transferInfo: '', autoApplyBalance: true })
    expect((await a.get('/api/bimbel/payment-rules', staff)).status).toBe(403)
    expect((await a.put('/api/bimbel/payment-rules', { verifyTransfers: true, transferInfo: '', autoApplyBalance: true }, staff)).status).toBe(403)
    expect((await a.put('/api/bimbel/payment-rules', { verifyTransfers: 'ya', transferInfo: '', autoApplyBalance: true })).status).toBe(400)
    expect(await setRules(a, { transferInfo: ' BCA 123 ', autoApplyBalance: false })).toMatchObject({ transferInfo: 'BCA 123', autoApplyBalance: false, waiting: 0 })
    expect((await a.put('/api/admin/settings/bimbel', { changes: { 'bimbel.verifyTransfers': true } })).status).toBe(422)
  })

  it('the overdue list carries the mark', async () => {
    const { a, student, invoice } = await verifying()
    await withSql(sql => sql.exec("UPDATE bimbel_invoices SET due_on = '2026-01-31'"))
    const { id } = await done<ReceiptSummary>(pay(a, student.id, [[invoice, 100000]], TRANSFER))
    const overdue = async () => (await json<{ items: ArrearsRow[] }>(await a.get('/api/bimbel/invoices/overdue'))).items
    expect(await overdue()).toMatchObject([{ invoices: [{ waiting: true }] }])
    await done(verify(a, id))
    expect(await overdue()).toMatchObject([{ owed: 150000, invoices: [{ waiting: false }] }])
  })
})
