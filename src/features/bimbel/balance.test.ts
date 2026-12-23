import { afterEach, describe, expect, it, vi } from 'vitest'
import { creditNote, refund, undoEntry, useBalance, voidCreditNote } from './balance'
import { conflict, forbidden, isError, type BalanceEntry, type CashEntry, type InvoiceDetail, type OpenInvoices, type ProgramReport, type ReceiptDetail, type StudentCard } from './contract'
import { generateFor, voidInvoice } from './invoices'
import { pay as payIn, voidReceipt } from './payments'
import { addMonths } from './periods'
import { findRequest, recordRequest, sendBill } from './requests'
import { saveSetting } from './defaults'
import { issueLateFees } from './latefees'
import { rejectTransfer, verifyTransfer } from './transfers'
import { billed, currentMonth, done, enrollIn, json, linesOf, moneyProblems, moneyProblemsIn, newProgram, newStaff, newBranch, newStudent, paid, pay, refused, run, setRules, snapshot, teacherSession, newTeacher, withSql, type Api } from './test-support'

// Balance, credit notes and refunds (SPEC 6.11).

const invoiceOf = async (a: Api, id: number) => json<InvoiceDetail>(await a.get(`/api/bimbel/invoices/${id}`))
const cardOf = async (a: Api, studentId: number) => json<StudentCard>(await a.get(`/api/bimbel/students/${studentId}/card`))
const balanceOf = async (a: Api, studentId: number) => (await json<OpenInvoices>(await a.get(`/api/bimbel/students/${studentId}/invoices`))).balance
const receiptOf = async (a: Api, id: number) => json<ReceiptDetail>(await a.get(`/api/bimbel/receipts/${id}`))
const cashOf = async (a: Api) => (await json<{ items: CashEntry[] }>(await a.get('/api/bimbel/cash?size=100'))).items
const overdueOf = async (a: Api) => (await json<{ items: unknown[] }>(await a.get('/api/bimbel/invoices/overdue'))).items
const setAuto = (on: boolean) => withSql(sql => sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('bimbel.autoApplyBalance', ?, '2026-01-01T00:00:00.000Z')", JSON.stringify(on)))

const note = (a: Api, lineId: number, amount: number, reason = 'Libur', cookie = a.admin) => a.post(`/api/bimbel/invoice-lines/${lineId}/credit-notes`, { amount, reason }, cookie)
const voidNote = (a: Api, id: number, cookie = a.admin) => a.post(`/api/bimbel/credit-notes/${id}/void`, { reason: 'Salah' }, cookie)
const use = (a: Api, studentId: number, invoices: [number, number][], cookie = a.admin) => a.post(`/api/bimbel/students/${studentId}/use-balance`, { invoices: invoices.map(([invoiceId, amount]) => ({ invoiceId, amount })) }, cookie)
const undo = (a: Api, id: number, cookie = a.admin) => a.post(`/api/bimbel/balance/${id}/undo`, { reason: 'Salah siswa' }, cookie)
const payOut = (a: Api, studentId: number, amount: number, over: Record<string, unknown> = {}, cookie = a.admin) => a.post(`/api/bimbel/students/${studentId}/refund`, { amount, ...over }, cookie)
const voidPay = (a: Api, id: number) => a.post(`/api/bimbel/receipts/${id}/void`, { reason: 'Salah catat' })
const deposit = (a: Api, studentId: number, amount: number) => done<{ id: number }>(pay(a, studentId, [], { received: amount, toBalance: true }))

afterEach(async () => { vi.restoreAllMocks(); expect(await moneyProblems()).toEqual([]) })

describe('TC-31: credit notes', () => {
  it('on an unpaid invoice lowers what is owed, up to nothing, and leaves the overdue list', async () => {
    const { a, student, invoice } = await billed()
    await withSql(sql => sql.exec("UPDATE bimbel_invoices SET due_on = '2026-01-31'"))
    expect(await overdueOf(a)).toHaveLength(1)
    const line = (await invoiceOf(a, invoice)).lines[0]!
    expect(line).toMatchObject({ amount: 250000, paid: 0, credited: 0 })

    expect(await done(note(a, line.id, 50000))).toMatchObject({ toBalance: 0 })
    expect(await invoiceOf(a, invoice)).toMatchObject({ total: 250000, paid: 0, owed: 200000, status: 'sebagian', lines: [{ paid: 0, credited: 50000 }], creditNotes: [{ amount: 50000, toBalance: 0, reason: 'Libur', voided: false }] })
    await refused(() => note(a, line.id, 200001), 400, 'Nominal melebihi nilai tagihan ini.')
    await refused(() => note(a, line.id, 0), 400, 'Nominal minimal Rp 1.')
    await refused(() => note(a, line.id, 1, '  '), 400, 'Alasan wajib diisi.')
    await refused(() => note(a, 999, 1), 404, 'Baris tagihan tidak ditemukan.')
    // A credited invoice is not voided: its note is.
    await refused(() => a.post(`/api/bimbel/invoices/${invoice}/void`, { reason: 'Salah' }), 409, 'Tagihan ini punya nota kredit. Batalkan nota kreditnya dulu.')

    const rest = await done<{ id: number }>(note(a, line.id, 200000))
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 0, owed: 0, status: 'lunas' })
    expect(await overdueOf(a)).toEqual([])
    expect((await cardOf(a, student.id)).ledger).toEqual([])
    await refused(() => note(a, line.id, 1), 400, 'Nominal melebihi nilai tagihan ini.')

    await done(voidNote(a, rest.id))
    expect(await invoiceOf(a, invoice)).toMatchObject({ owed: 200000, status: 'sebagian' })
    await refused(() => voidNote(a, rest.id), 409, 'Nota kredit ini sudah dibatalkan.')
    expect(await overdueOf(a)).toHaveLength(1)
  })

  it('on a part-paid invoice takes what is owed first and moves the rest to the balance; old receipts read the same', async () => {
    const { a, student, invoice } = await billed()
    const receipt = await paid(a, student.id, [[invoice, 100000]])
    const before = await receiptOf(a, receipt.id)
    expect(before).toMatchObject({ leftAfter: 150000, saved: 0, lines: [{ leftAfter: 150000, installment: 1 }] })
    const line = (await invoiceOf(a, invoice)).lines[0]!

    const made = await done<{ id: number; toBalance: number }>(note(a, line.id, 180000))
    expect(made.toBalance).toBe(30000)
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 70000, owed: 0, status: 'lunas', lines: [{ paid: 70000, credited: 180000 }] })
    expect(await receiptOf(a, receipt.id)).toEqual(before)
    const card = await cardOf(a, student.id)
    expect(card.ledger).toMatchObject([{ kind: 'nota', delta: 30000, balance: 30000, undoable: false }])
    expect(card.creditNotes).toMatchObject([{ invoiceId: invoice, amount: 180000, toBalance: 30000 }])

    // The receipt under it cannot go first: the same money would come back twice.
    await refused(() => voidPay(a, receipt.id), 409, 'Tagihan ini punya nota kredit yang sudah masuk saldo. Batalkan nota kreditnya dulu.')
    // Its part in the balance is spent: the note stays until that is undone.
    await done(payOut(a, student.id, 10000))
    await refused(() => voidNote(a, made.id), 409, 'Saldo dari nota kredit ini sudah dipakai. Batalkan pemakaian saldonya dulu.')
    await done(undo(a, (await cardOf(a, student.id)).ledger[0]!.id))
    await done(voidNote(a, made.id))
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 100000, owed: 150000, status: 'sebagian', creditNotes: [{ voided: true, voidReason: 'Salah' }] })
    expect(await balanceOf(a, student.id)).toBe(0)
    await done(voidPay(a, receipt.id))
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 0, owed: 250000, status: 'belum_bayar' })
  })

  it('a receipt after a credit note counts it, also when the note is voided later', async () => {
    const { a, student, invoice } = await billed()
    const line = (await invoiceOf(a, invoice)).lines[0]!
    const made = await done<{ id: number }>(note(a, line.id, 50000))
    const receipt = await paid(a, student.id, [[invoice, 200000]])
    expect(await receiptOf(a, receipt.id)).toMatchObject({ leftAfter: 0, lines: [{ leftAfter: 0, installment: null }] })
    const text = await receiptOf(a, receipt.id)
    await done(voidNote(a, made.id))
    expect(await receiptOf(a, receipt.id)).toEqual(text)
    expect(await invoiceOf(a, invoice)).toMatchObject({ paid: 200000, owed: 50000 })
  })

  it('are refused on a voided invoice, and counted apart in the report per program', async () => {
    const { a, student, invoice } = await billed()
    const other = await newStudent(a, student.branchId, { name: 'Sari', programId: (await cardOf(a, student.id)).enrollments[0]!.programId })
    const second = (await linesOf(other.id))[0]!.invoice
    await paid(a, student.id, [[invoice, 200000]])
    await done(note(a, (await invoiceOf(a, invoice)).lines[0]!.id, 100000))
    const report = await json<ProgramReport>(await a.get('/api/bimbel/reports/programs'))
    expect(report.items).toEqual([{ program: 'Bulanan', category: 'SPP', billed: 500000, credited: 100000, paid: 150000 }])
    const line = (await invoiceOf(a, second)).lines[0]!.id
    await done(a.post(`/api/bimbel/invoices/${second}/void`, { reason: 'Salah' }))
    await refused(() => note(a, line, 1), 409, 'Tagihan dibatalkan.')
  })
})

describe('TC-32: balance', () => {
  it('money above the invoices needs a yes, then lands in the balance with its own cash category and receipt row', async () => {
    const { a, student, invoice } = await billed()
    await refused(() => pay(a, student.id, [[invoice, 250000]], { received: 300000 }), 400, 'Ada kelebihan Rp 50.000. Centang "Simpan kelebihan ke saldo" atau ubah nominalnya.')
    await refused(() => pay(a, student.id, [[invoice, 250000]], { received: 200000, toBalance: true }), 400, 'Uang yang diterima kurang Rp 50.000 dari nominal yang dibagi ke tagihan.')
    await refused(() => pay(a, student.id, []), 400, 'Pilih minimal satu tagihan, atau simpan uangnya ke saldo.')
    await refused(() => pay(a, student.id, [], { received: 50000 }), 400, 'Pilih minimal satu tagihan, atau simpan uangnya ke saldo.')
    await refused(() => pay(a, student.id, [], { received: 0, toBalance: true }), 400, 'Uang yang diterima harus lebih dari Rp 0.')

    const receipt = await done<{ id: number; amount: number }>(pay(a, student.id, [[invoice, 250000]], { received: 300000, toBalance: true }))
    expect(receipt.amount).toBe(300000)
    expect(await receiptOf(a, receipt.id)).toMatchObject({ amount: 300000, saved: 50000, leftAfter: 0, lines: [{ amount: 250000 }] })
    expect((await cashOf(a)).map(row => [row.type, row.category, row.amount])).toEqual(expect.arrayContaining([['masuk', 'SPP', 250000], ['masuk', 'Saldo siswa', 50000]]))
    expect((await cardOf(a, student.id)).ledger).toMatchObject([{ kind: 'lebih', delta: 50000, balance: 50000, note: 'Kelebihan bayar' }])
    const page = await (await a.get(`/k/${(await receiptOf(a, receipt.id)).token}`, '')).text()
    expect(page).toContain('Disimpan sebagai saldo siswa')
    expect(page).toContain('Rp 50.000')

    // Unspent, it goes back with the receipt.
    await done(voidPay(a, receipt.id))
    expect(await balanceOf(a, student.id)).toBe(0)
    expect((await cashOf(a)).every(row => row.voided)).toBe(true)
    expect(await receiptOf(a, receipt.id)).toMatchObject({ voided: true, saved: 50000 })
  })

  it('a new invoice uses it without a cash entry; the receipt that brought it stays until the use is undone', async () => {
    const { a, student, invoice } = await billed()
    const first = await paid(a, student.id, [[invoice, 250000]])
    const receipt = await deposit(a, student.id, 100000)
    expect(await receiptOf(a, receipt.id)).toMatchObject({ lines: [], saved: 100000, leftAfter: 0 })
    const cash = (await cashOf(a)).length
    const next = addMonths((await currentMonth(a)).today.slice(0, 7), 1)
    expect(await run(next)).toMatchObject({ created: 1 })
    expect(await moneyProblems()).toEqual([])
    const second = (await linesOf(student.id)).find(line => line.key === next)!.invoice
    const detail = await invoiceOf(a, second)
    expect(detail).toMatchObject({ paid: 100000, owed: 150000, status: 'sebagian', payments: [], uses: [{ amount: 100000, automatic: true, recordedBy: null, voided: false }] })
    expect(await cashOf(a)).toHaveLength(cash)
    expect(await balanceOf(a, student.id)).toBe(0)

    await refused(() => voidPay(a, receipt.id), 409, 'Kelebihan bayar dari kwitansi ini sudah dipakai. Batalkan pemakaian saldonya dulu.')
    // The rest is paid: the receipt says it was the second part. Then the first part is undone.
    const rest = await paid(a, student.id, [[second, 150000]])
    expect(await receiptOf(a, rest.id)).toMatchObject({ leftAfter: 0, lines: [{ amount: 150000, leftAfter: 0, installment: 2 }] })
    const used = detail.uses[0]!.id
    expect((await cardOf(a, student.id)).ledger[0]).toMatchObject({ id: used, kind: 'pakai', note: `${detail.number} · otomatis`, undoable: true })
    await done(undo(a, used))
    await refused(() => undo(a, used), 409, 'Pemakaian saldo ini sudah dibatalkan.')
    expect(await invoiceOf(a, second)).toMatchObject({ paid: 150000, owed: 100000, uses: [{ voided: true }] })
    // Running the month again bills nothing and uses nothing.
    expect(await run(next)).toMatchObject({ created: 0 })
    expect(await balanceOf(a, student.id)).toBe(100000)
    await done(voidPay(a, receipt.id))
    expect((await receiptOf(a, first.id)).voided).toBe(false)
  })

  it('is used by hand, one row per invoice, never more than there is; undoing is refused while a credit note holds it', async () => {
    const { a, student, invoice } = await billed()
    await setAuto(false)
    const next = addMonths((await currentMonth(a)).today.slice(0, 7), 1)
    await deposit(a, student.id, 300000)
    await run(next)
    const second = (await linesOf(student.id)).find(line => line.key === next)!.invoice
    expect(await invoiceOf(a, second)).toMatchObject({ paid: 0, owed: 250000, uses: [] })
    await refused(() => use(a, student.id, [[invoice, 250000], [second, 50001]]), 409, 'Saldo tidak cukup.')
    await refused(() => use(a, student.id, [[invoice, 250001]]), 400, 'Nominal harus antara Rp 1 dan sisa tagihan.')
    await refused(() => use(a, student.id, []), 400, 'Pilih minimal satu tagihan.')
    expect(await done(use(a, student.id, [[invoice, 250000], [second, 50000]]))).toEqual({ balance: 0 })
    expect((await cardOf(a, student.id)).ledger.map(row => [row.kind, row.delta, row.balance])).toEqual([['pakai', -50000, 0], ['pakai', -250000, 50000], ['lebih', 300000, 300000]])
    await refused(() => use(a, student.id, [[invoice, 1]]), 409, 'Tagihan ini sudah lunas.')

    // A note on the line this balance paid sends part of it back: the use waits for the note.
    const detail = await invoiceOf(a, invoice)
    const made = await done<{ id: number }>(note(a, detail.lines[0]!.id, 40000))
    expect(await balanceOf(a, student.id)).toBe(40000)
    await refused(() => undo(a, detail.uses[0]!.id), 409, 'Tagihan ini punya nota kredit yang sudah masuk saldo. Batalkan nota kreditnya dulu.')
    await done(voidNote(a, made.id))
    await done(undo(a, detail.uses[0]!.id))
    expect(await balanceOf(a, student.id)).toBe(250000)
  })

  it('a refund lowers it and writes cash out; cancelling reverses both', async () => {
    const { a, student } = await billed()
    await deposit(a, student.id, 80000)
    const { today } = await currentMonth(a)
    await refused(() => payOut(a, student.id, 80001), 409, 'Nominal melebihi saldo siswa.')
    await refused(() => payOut(a, student.id, 0), 400, 'Nominal minimal Rp 1.')
    await refused(() => payOut(a, student.id, 1000, { date: '2999-01-01' }), 400, 'Tanggal tidak valid (tidak boleh di masa depan).')
    expect(await done(payOut(a, student.id, 60000, { note: 'Tunai ke ibunya' }))).toEqual({ balance: 20000 })
    const out = (await cashOf(a)).find(row => row.type === 'keluar')!
    expect(out).toMatchObject({ category: 'Pengembalian', amount: 60000, date: today, source: 'pengembalian', editable: false, voided: false, note: `Pengembalian saldo, ${student.name}` })
    const row = (await cardOf(a, student.id)).ledger[0]!
    expect(row).toMatchObject({ kind: 'kembali', delta: -60000, balance: 20000, note: 'Tunai ke ibunya', undoable: true })
    // The money is gone: the deposit cannot be voided.
    await done(undo(a, row.id))
    await refused(() => undo(a, row.id), 409, 'Pengembalian ini sudah dibatalkan.')
    expect((await cashOf(a)).find(entry => entry.id === out.id)!.voided).toBe(true)
    const { ledger } = await cardOf(a, student.id)
    expect(ledger).toMatchObject([{ kind: 'batal', delta: 60000, balance: 80000, undoable: false }, { kind: 'kembali', undoable: false }, { kind: 'lebih', note: 'Setoran' }] satisfies Partial<BalanceEntry>[])
    await refused(() => undo(a, ledger[0]!.id), 404, 'Catatan saldo tidak ditemukan.')
    await refused(() => undo(a, ledger[2]!.id), 404, 'Catatan saldo tidak ditemukan.')
  })

  it('enrolling with a payment today pays what the form showed, and the balance goes to the rest', async () => {
    const { a, student } = await billed()
    await deposit(a, student.id, 60000)
    const program = await newProgram(a, 'Intensif', [{ name: 'Pendaftaran', planType: 'one_time', amount: 100000 }, { name: 'Les', planType: 'recurring', params: { dueDay: 31 }, amount: 200000 }])
    await enrollIn(a, student.id, program.id, { payNow: true })
    const card = await cardOf(a, student.id)
    expect(card.payments.map(payment => payment.amount)).toEqual([60000, 100000])
    const fresh = card.invoices.filter(invoice => invoice.lines.some(line => line.description !== 'SPP' && !line.description.startsWith('SPP')))
    expect(fresh.reduce((sum, invoice) => sum + invoice.paid, 0)).toBe(160000)
    expect(fresh.reduce((sum, invoice) => sum + invoice.owed, 0)).toBe(140000)
  })

  it('a branch admin uses a balance, and gets 403 for the rest; other branches 404, teachers 403', async () => {
    const { a, branch, student, invoice } = await billed()
    const own = await newStaff(a, 'admin-sby', branch)
    const other = await newStaff(a, 'admin-mlg', await newBranch(a, 'MLG'))
    const teacher = await teacherSession(a, (await newTeacher(a, [branch])).id, 'bu-sari')
    await setAuto(false)
    expect((await pay(a, student.id, [], { received: 100000, toBalance: true }, own)).status).toBe(201)
    expect((await use(a, student.id, [[invoice, 30000]], own)).status).toBe(200)
    await done(payOut(a, student.id, 10000))
    const [refundRow, useRow] = (await cardOf(a, student.id)).ledger
    const line = (await invoiceOf(a, invoice)).lines[0]!.id
    const made = await done<{ id: number }>(note(a, line, 1000))
    for (const cookie of [own, other, teacher]) {
      await refused(() => undo(a, useRow!.id, cookie), 403, forbidden.error)
      await refused(() => undo(a, refundRow!.id, cookie), 403, forbidden.error)
      await refused(() => payOut(a, student.id, 1, {}, cookie), 403, forbidden.error)
      await refused(() => note(a, line, 1, 'x', cookie), 403, forbidden.error)
      await refused(() => voidNote(a, made.id, cookie), 403, forbidden.error)
    }
    await refused(() => use(a, student.id, [[invoice, 1]], other), 404, 'Siswa tidak ditemukan.')
    await refused(() => use(a, student.id, [[invoice, 1]], teacher), 403, forbidden.error)
    // An invoice of somebody else is not found, also for the central admin.
    const stranger = await newStudent(a, branch, { name: 'Sari' })
    await deposit(a, stranger.id, 5000)
    await refused(() => use(a, stranger.id, [[invoice, 1]]), 404, 'Tagihan tidak ditemukan.')
  })
})

it('whatever the order of payments, uses, credit notes, refunds and undoings, no amount is lost and a refusal changes nothing', async () => {
  const { a, student, program } = await billed()
  await enrollIn(a, student.id, (await newProgram(a, 'Paket', [{ name: 'Modul', planType: 'one_time', amount: 90000 }, { name: 'Kelas', planType: 'installment', params: { count: 3, interval: 1, dp: 50000, dueDay: 10 }, amount: 350000 }])).id)
  const other = await newStudent(a, student.branchId, { name: 'Sari', programId: program.id })
  const { today } = await currentMonth(a)
  await setRules(a, { verifyTransfers: true, lateFee: 25000, graceDays: 0 })
  const counts = await withSql((sql) => {
    const admin = sql.exec<{ id: number }>("SELECT id FROM users WHERE role = 'admin'").one().id
    // A fixed sequence (mulberry32), so a failure can be repeated.
    let seed = 20261224
    const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
    vi.spyOn(Math, 'random').mockImplementation(random) // the unique code starts at a random one
    const below = (n: number) => Math.floor(random() * n)
    const oneOf = (table: string, where = '1 = 1') => { const ids = sql.exec<{ id: number }>(`SELECT id FROM bimbel_${table} WHERE ${where} ORDER BY id`).toArray(); return ids[below(ids.length)]?.id ?? 0 }
    const amount = () => (1 + below(30)) * 10000
    const who = () => random() < 0.7 ? student.id : other.id
    const share = (id: number) => { const invoiceId = oneOf('invoices', `student_id = ${id} AND ${random() < 0.9 ? 'owed > 0' : '1 = 1'}`); const { owed } = sql.exec<{ owed: number }>('SELECT coalesce(max(owed), 0) AS owed FROM bimbel_invoices WHERE id = ?', invoiceId).one(); return { invoiceId, amount: random() < 0.8 ? 1 + below(Math.max(1, owed)) : amount() } }
    const reason = { reason: 'Uji' }
    sql.exec("UPDATE settings SET value = '\"2026-01-01\"' WHERE key = 'bimbel.lateFeeSince'")
    let month = today.slice(0, 7), done = 0, refusals = 0
    const steps: (() => unknown)[] = [
      () => { const id = who(), item = share(id); return payIn(sql, admin, id, { method: 'tunai', payerName: '', invoices: [item], received: item.amount + below(3) * 40000, toBalance: random() < 0.8 }) },
      () => payIn(sql, admin, who(), { method: 'tunai', payerName: '', invoices: [], received: amount(), toBalance: true }),
      // With verification on, a transfer waits: by the time somebody decides, its invoices may be paid, credited or voided.
      () => { const id = who(), item = share(id); return payIn(sql, admin, id, { method: 'transfer', payerName: '', invoices: [item], received: item.amount + below(2) * 30000, toBalance: true }) },
      () => verifyTransfer(sql, admin, oneOf('payments', random() < 0.8 ? "status = 'menunggu'" : '1 = 1')),
      () => { if (random() < 0.5) return conflict('-'); return rejectTransfer(sql, admin, oneOf('payments', "status = 'menunggu'"), reason) },
      // Bills sent with a code: found by the amount, received at once or left waiting, whatever happened to the invoices since.
      () => { const id = who(); return sendBill(sql, admin, id, { invoices: [share(id).invoiceId, share(id).invoiceId].slice(0, 1 + below(2)) }) },
      () => { const id = oneOf('transfer_requests', random() < 0.9 ? "status = 'terbuka'" : '1 = 1'); const { payable } = sql.exec<{ payable: number }>('SELECT coalesce(max(payable), 0) AS payable FROM bimbel_transfer_requests WHERE id = ?', id).one(); const hit = findRequest(sql, admin, { amount: payable }); return isError(hit) ? hit : recordRequest(sql, admin, hit.found?.id ?? id, { verify: random() < 0.6 }) },
      () => { if (random() < 0.8) return conflict('-'); saveSetting(sql, admin, 'bimbel.uniqueCodePolicy', random() < 0.5 ? 'saldo' : 'pendapatan'); return { ok: true } },
      // A night with one more late invoice: its fee is paid, credited, waived or voided along by the other steps.
      () => { sql.exec("UPDATE bimbel_invoices SET due_on = '2026-01-31' WHERE id = ?", oneOf('invoices', 'owed > 0')); return issueLateFees(sql) },
      () => { const id = who(); return useBalance(sql, admin, id, { invoices: [share(id)] }) },
      () => creditNote(sql, admin, oneOf('invoice_lines'), { amount: amount(), ...reason }),
      () => voidCreditNote(sql, admin, oneOf('credit_notes'), reason),
      () => refund(sql, admin, who(), { amount: amount() }),
      () => undoEntry(sql, admin, oneOf('balance', "kind IN ('pakai', 'kembali')"), reason),
      () => voidReceipt(sql, admin, oneOf('payments'), reason),
      () => voidInvoice(sql, admin, oneOf('invoices'), { ...reason, again: random() < 0.5 }),
      () => { if (random() < 0.3) month = addMonths(month, 1); return generateFor(sql, null, Number(month.slice(0, 4)), Number(month.slice(5))) },
    ]
    for (let i = 0; i < 600; i++) {
      const before = JSON.stringify(snapshot(sql))
      const at = below(steps.length)
      const result = steps[at]!()
      const problems = moneyProblemsIn(sql)
      if (problems.length) throw new Error(`step ${i} (${at}) ${JSON.stringify(result)}: ${problems.join('; ')}`)
      if (isError(result)) { refusals++; if (JSON.stringify(snapshot(sql)) !== before) throw new Error(`step ${i} (${at}) was refused (${result.error}) and wrote`) } else done++
    }
    return { done, refusals, received: sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_payments WHERE status = 'diterima' AND request_id IS NOT NULL").one().n, fees: sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_invoices WHERE late_of IS NOT NULL').one().n }
  })
  expect(counts.done).toBeGreaterThan(100)
  expect(counts.refusals).toBeGreaterThan(30)
  expect(counts.received).toBeGreaterThan(5)
  expect(counts.fees).toBeGreaterThan(5)
}, 30_000)
