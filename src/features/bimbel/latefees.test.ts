import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AutoBillingSettings, InvoiceDetail, OpenInvoices, PaymentRules, ReceiptSummary } from './contract'
import { issueLateFees } from './latefees'
import { alarmAt, alarmTime, api, billed, done, json, moneyProblems, newBranch, newProgram, newStaff, newStudent, linesOf, paid, pay, refused, setRules, travel, withSql, type Api } from './test-support'
import { addDays } from './time'

// The late fee (SPEC 6.13), and the one alarm it shares with automatic billing.

afterEach(async () => { vi.useRealTimers(); expect(await moneyProblems()).toEqual([]) })

const goto = (date: string, time = '12:00') => travel(`${date}T${time}`)
/** Everything below happens around this date. */
const START = '2027-03-10'
const setDue = (invoice: number, due: string) => withSql(sql => sql.exec('UPDATE bimbel_invoices SET due_on = ? WHERE id = ?', due, invoice).toArray())
const invoiceOf = async (a: Api, id: number) => json<InvoiceDetail>(await a.get(`/api/bimbel/invoices/${id}`))
const fees = () => withSql(sql => sql.exec<{ id: number; late_of: number; due_on: string; total: number; owed: number; voided: number }>('SELECT id, late_of, due_on, total, owed, voided_at IS NOT NULL AS voided FROM bimbel_invoices WHERE late_of IS NOT NULL ORDER BY id').toArray())
const runNight = () => withSql(issueLateFees)

/** One open invoice of Rp 250.000 due on 20 March, with a fee of Rp 10.000 after 7 days, turned on on 10 March. */
async function late(rules: Partial<PaymentRules> = {}) {
  await goto(START)
  const world = await billed()
  await setDue(world.invoice, '2027-03-20')
  await setRules(world.a, { lateFee: 10000, ...rules })
  return world
}

describe('TC-35: the late fee', () => {
  it('ten nights in a row, one of them twice and one late, give one fee per invoice, after the grace', async () => {
    const { invoice } = await late()
    const issued: string[] = []
    for (let day = 0; day < 10; day++) {
      const date = addDays('2027-03-25', day)
      if (day === 6) continue // the alarm did not come that night
      await goto(date, '00:10')
      for (const _ of day === 3 ? [1, 2] : [1]) if (await runNight()) issued.push(date)
    }
    // Due 20 March, 7 days of grace: 27 March is still in time.
    expect(issued).toEqual(['2027-03-28'])
    expect(await fees()).toMatchObject([{ late_of: invoice, due_on: '2027-03-28', total: 10000, owed: 10000, voided: 0 }])
  })

  it('is a separate invoice with its own number, line and category, linked both ways, and gets no fee itself', async () => {
    const { a, invoice, student } = await late({ graceDays: 0 })
    await goto('2027-03-20'); expect(await runNight()).toBe(0)
    await goto('2027-03-21'); expect(await runNight()).toBe(1)
    const [fee] = await fees()
    const original = await invoiceOf(a, invoice)
    expect(await invoiceOf(a, fee!.id)).toMatchObject({ number: 'INV/SBY/2027/000002', status: 'belum_bayar', lateOf: { id: invoice, number: original.number, voided: false }, lateFee: null, lines: [{ description: `Denda keterlambatan ${original.number}`, category: 'Denda', amount: 10000 }] })
    expect(original).toMatchObject({ owed: 250000, lateOf: null, lateFee: { id: fee!.id, voided: false } })
    await goto('2027-03-30'); expect(await runNight()).toBe(0)
    await done(pay(a, student.id, [[fee!.id, 10000]]))
    expect(await withSql(sql => sql.exec('SELECT category, amount FROM bimbel_cash').toArray())).toEqual([{ category: 'Denda', amount: 10000 }])
  })

  it('counts only from the day it was turned on, again after off and on; changing the amount keeps that day', async () => {
    const { a, invoice, branch, program } = await late({ graceDays: 0 })
    const rules = async () => json<PaymentRules & { lateFeeSince: string }>(await a.get('/api/bimbel/payment-rules'))
    expect(await rules()).toMatchObject({ lateFee: 10000, graceDays: 0, lateFeeSince: START })
    await setDue(invoice, '2027-03-09')
    await goto('2027-03-22'); expect(await runNight()).toBe(0)
    await setRules(a, { lateFee: 15000 })
    expect((await rules()).lateFeeSince).toBe(START)
    await setRules(a, { lateFee: 0 })
    expect((await rules()).lateFeeSince).toBe('')
    await setDue(invoice, '2027-03-21')
    expect(await runNight()).toBe(0)
    await setRules(a, { lateFee: 15000 })
    await goto('2027-04-02'); expect(await runNight()).toBe(0)
    const ani = (await linesOf((await newStudent(a, branch, { name: 'Ani', programId: program.id })).id))[0]!.invoice
    await setDue(ani, '2027-04-01')
    expect(await runNight()).toBe(1)
    expect(await fees()).toMatchObject([{ late_of: ani, total: 15000 }])
  })

  it('none on a settled, voided or archived one; none while a transfer for it waits, but the night after it is rejected', async () => {
    const { a, branch, program, student, invoice } = await late({ graceDays: 0, verifyTransfers: true, uniqueCode: false })
    const other = async (name: string) => { const s = await newStudent(a, branch, { name, programId: program.id }); const id = (await linesOf(s.id))[0]!.invoice; await setDue(id, '2027-03-20'); return { s, id } }
    const settled = await other('Lunas'), voided = await other('Batal'), archived = await other('Arsip')
    await paid(a, settled.s.id, [[settled.id, 250000]])
    await done(a.post(`/api/bimbel/invoices/${voided.id}/void`, { reason: 'Salah' }))
    await withSql(sql => sql.exec("UPDATE bimbel_students SET archived_at = '2027-03-11T00:00:00.000Z' WHERE id = ?", archived.s.id).toArray())
    const { id } = await done<ReceiptSummary>(pay(a, student.id, [[invoice, 100000]], { method: 'transfer' }))
    await goto('2027-03-21'); expect(await runNight()).toBe(0)
    await done(a.post(`/api/bimbel/transfers/${id}/reject`, { reason: 'Tidak ada' }))
    await goto('2027-03-22'); expect(await runNight()).toBe(1)
    expect(await fees()).toMatchObject([{ late_of: invoice }])
  })

  it('`Hapus denda` by a branch admin needs a reason and is for good; the database refuses a second one too', async () => {
    const { a, branch, student, invoice } = await late({ graceDays: 0 })
    await goto('2027-03-21'); await runNight()
    const [fee] = await fees()
    const staff = await newStaff(a, 'admin-sby', branch)
    const waive = (reason: string) => a.post(`/api/bimbel/invoices/${fee!.id}/void`, { reason, again: true }, staff)
    await refused(() => waive(''), 400, 'Alasan pembatalan wajib diisi.')
    await done(waive('Sudah kabar'))
    expect(await withSql(sql => sql.exec("SELECT username FROM bimbel_audit WHERE action = 'Denda dihapus'").toArray())).toEqual([{ username: 'admin-sby' }])
    await goto('2027-03-25'); expect(await runNight()).toBe(0)
    expect(await invoiceOf(a, invoice)).toMatchObject({ lateFee: { id: fee!.id, voided: true } })
    await expect(withSql(sql => sql.exec("INSERT INTO bimbel_invoices (number, branch_id, student_id, issued_on, due_on, total, owed, late_of) VALUES ('X', ?, ?, '2027-03-25', '2027-03-25', 1, 1, ?)", branch, student.id, invoice).toArray())).rejects.toThrow(/UNIQUE/)
  })

  it('voiding an invoice voids its unpaid late fee; a paid one stays', async () => {
    const { a, branch, program, student, invoice } = await late({ graceDays: 0 })
    const ani = await newStudent(a, branch, { name: 'Ani', programId: program.id })
    const theirs = (await linesOf(ani.id))[0]!.invoice
    await setDue(theirs, '2027-03-20')
    await goto('2027-03-21'); expect(await runNight()).toBe(2)
    const feeOf = async (of: number) => (await fees()).find(fee => fee.late_of === of)!
    await done(pay(a, ani.id, [[(await feeOf(theirs)).id, 10000]]))
    await done(a.post(`/api/bimbel/invoices/${invoice}/void`, { reason: 'Salah' }))
    await done(a.post(`/api/bimbel/invoices/${theirs}/void`, { reason: 'Salah' }))
    expect(await invoiceOf(a, (await feeOf(invoice)).id)).toMatchObject({ status: 'batal', voidReason: 'Tagihan asalnya dibatalkan' })
    expect(await invoiceOf(a, (await feeOf(theirs)).id)).toMatchObject({ status: 'lunas' })
    expect((await json<OpenInvoices>(await a.get(`/api/bimbel/students/${student.id}/invoices`))).items).toEqual([])
  })

  it('is paid from a balance like any new invoice', async () => {
    const { a, student, invoice } = await late({ graceDays: 0 })
    await setDue(invoice, '2027-03-20')
    await paid(a, student.id, [], { received: 4000, toBalance: true })
    await goto('2027-03-21'); await runNight()
    expect(await fees()).toMatchObject([{ total: 10000, owed: 6000 }])
  })

  it('refuses a fee or a grace out of range', async () => {
    const { a } = await late()
    const now = await json<PaymentRules>(await a.get('/api/bimbel/payment-rules'))
    for (const lateFee of [-1, 1.5, null]) await refused(() => a.put('/api/bimbel/payment-rules', { ...now, lateFee }), 400, 'Besar denda minimal Rp 1.')
    for (const graceDays of [-1, 61, null]) await refused(() => a.put('/api/bimbel/payment-rules', { ...now, graceDays }), 400, 'Masa tenggang 0 sampai 60 hari.')
  })
})

describe('the one alarm', () => {
  const billing = (a: Api, autoBilling: boolean, billingDay: number) => a.put('/api/bimbel/billing', { autoBilling, billingDay })
  const nextBilling = async (a: Api) => { const { nextRun } = await json<AutoBillingSettings>(await a.get('/api/bimbel/billing')); return nextRun && new Date(new Date(nextRun).getTime() + 7 * 3_600_000).toISOString().slice(0, 16) }
  const runs = () => withSql(sql => sql.exec<{ month: string }>("SELECT year || '-' || month AS month FROM bimbel_billing_runs WHERE source = 'auto' ORDER BY id").toArray().map(run => run.month))
  /** A student who joined today; months from now on are billed by the run only. */
  async function world() {
    await goto(START)
    const a = await api()
    const branch = await newBranch(a, 'SBY')
    const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 5 }, amount: 250000 }])
    const student = await newStudent(a, branch, { programId: program.id })
    return { a, student }
  }

  it('serves both: each night the late fee, the invoices only on their day', async () => {
    const { a, student } = await world()
    await billing(a, true, 15)
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-03-15T00:10', '2027-03-15T00:10'])
    // Turning the late fee on wakes it tonight and leaves the billing day alone.
    await setRules(a, { lateFee: 10000, graceDays: 0 })
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-03-11T00:10', '2027-03-15T00:10'])
    await alarmAt('2027-03-11T00:10')
    expect(await runs()).toEqual([])
    // The invoice of 10 March was due at once and is fined the day after.
    expect((await fees()).map(fee => fee.due_on)).toEqual(['2027-03-11'])
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-03-12T00:10', '2027-03-15T00:10'])
    await alarmAt('2027-03-15T00:10')
    expect(await runs()).toEqual(['2027-3'])
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-03-16T00:10', '2027-04-15T00:10'])
    // Days late: both still run, each once.
    await alarmAt('2027-04-18T09:00')
    await alarmAt('2027-04-18T09:00')
    expect(await runs()).toEqual(['2027-3', '2027-4'])
    expect((await linesOf(student.id)).filter(line => line.description.startsWith('SPP')).length).toBe(2)
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-04-19T00:10', '2027-05-15T00:10'])
  })

  it('turning one off or on, or moving the billing day, keeps the next run of the other', async () => {
    const { a } = await world()
    await billing(a, true, 15)
    await setRules(a, { lateFee: 10000 })
    await billing(a, false, 15)
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-03-11T00:10', null])
    await billing(a, true, 20)
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-03-11T00:10', '2027-03-20T00:10'])
    await setRules(a, { lateFee: 0 })
    expect([await alarmTime(), await nextBilling(a)]).toEqual(['2027-03-20T00:10', '2027-03-20T00:10'])
    await billing(a, false, 20)
    expect(await alarmTime()).toBeNull()
    await setRules(a, { lateFee: 5000 })
    expect(await alarmTime()).toBe('2027-03-11T00:10')
    await setRules(a, { lateFee: 0 })
    expect(await alarmTime()).toBeNull()
  })

  it('a billing run that is due but has not come yet survives saving the late fee, and is not brought forward by it', async () => {
    const { a } = await world()
    await billing(a, true, 15)
    await goto('2027-03-15', '08:00') // the alarm is late
    await setRules(a, { lateFee: 10000 })
    expect(await nextBilling(a)).toBe('2027-03-15T00:10')
    await alarmAt('2027-03-15T08:01')
    expect(await runs()).toEqual(['2027-3'])
    // Turned on after its day: the first run is next month's, whatever wakes the alarm before.
    await withSql(sql => sql.exec('DELETE FROM bimbel_billing_runs').toArray())
    await billing(a, true, 10)
    await alarmAt('2027-03-16T00:10')
    expect(await runs()).toEqual([])
    expect(await nextBilling(a)).toBe('2027-04-10T00:10')
  })
})
