import { expect, it } from 'vitest'
import { ageing } from './ageing'
import type { ArrearsRow, ProgramReport, StudentBalance, StudentCard, Transfer } from './contract'
import { api, currentMonth, done, enrollIn, json, linesOf, newBranch, newProgram, newStaff, newStudent, paid, pay, setRules, withSql } from './test-support'
import { addDays } from './time'

// The reports of phase B (SPEC 6.17).

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

it('ageing: the day after the due date is the first, and each column ends on its last day', () => {
  const today = '2026-12-24'
  const row = (studentId: number, late: [number, number][]) => ({ studentId, studentName: `S${studentId}`, branchName: 'A', invoices: late.map(([days, owed]) => ({ dueOn: addDays(today, -days), owed })), owed: sum(late.map(([, owed]) => owed)) }) as ArrearsRow
  expect(ageing([row(1, [[1, 1], [30, 2], [31, 4], [60, 8]]), row(2, [[61, 16], [90, 32], [91, 64], [800, 128]])], today)).toEqual([
    { studentId: 2, studentName: 'S2', branchName: 'A', amounts: [0, 0, 48, 192], total: 240 },
    { studentId: 1, studentName: 'S1', branchName: 'A', amounts: [3, 12, 0, 0], total: 15 },
  ])
})

it('TC-36: ageing, waiting transfers and balances add up to their rows and stay within the branch; the report per program adds up', async () => {
  const a = await api()
  const { today } = await currentMonth(a), ym = today.slice(0, 7)
  const sby = await newBranch(a, 'SBY'), mlg = await newBranch(a, 'MLG')
  const staff = await newStaff(a, 'admin-sby', sby)
  const program = await newProgram(a, 'Bulanan', [{ name: 'SPP', planType: 'recurring', params: { dueDay: 31 }, amount: 200000 }])
  const extra = await newProgram(a, 'Komputer', [{ name: 'Kursus', planType: 'recurring', params: { dueDay: 31 }, amount: 90000 }])
  const student = async (branch: number, name: string) => { const { id } = await newStudent(a, branch, { name, programId: program.id }); return { id, invoice: (await linesOf(id))[0]!.invoice } }
  const [budi, citra, eka] = [await student(sby, 'Budi'), await student(sby, 'Citra'), await student(sby, 'Eka')]
  const ani = await student(mlg, 'Ani')
  await enrollIn(a, budi.id, extra.id)
  const kursus = (await linesOf(budi.id)).find(line => line.description.startsWith('Kursus'))!

  // Budi paid part and keeps a balance, Eka paid all and gets a credit note back, Ani in the other branch has a balance too.
  await setRules(a, { autoApplyBalance: false })
  await paid(a, budi.id, [[budi.invoice, 50000]])
  await done(pay(a, budi.id, [], { received: 70000, toBalance: true }))
  await paid(a, eka.id, [[eka.invoice, 200000]])
  const line = await withSql(sql => sql.exec<{ id: number }>('SELECT id FROM bimbel_invoice_lines WHERE invoice_id = ?', eka.invoice).one().id)
  await done(a.post(`/api/bimbel/invoice-lines/${line}/credit-notes`, { amount: 30000, reason: 'Libur' }))
  await done(pay(a, ani.id, [], { received: 40000, toBalance: true }))
  await done(a.post(`/api/bimbel/students/${budi.id}/use-balance`, { invoices: [{ invoiceId: kursus.invoice, amount: 20000 }] }))

  // Per program, before anything is moved into the past: billed = credited + paid + left, and what is left is what is owed.
  const report = async (query: string, cookie?: string) => (await json<ProgramReport>(await a.get(`/api/bimbel/reports/programs?bulan=${ym}${query}`, cookie))).items
  const owed = (branch: number | null) => withSql(sql => sql.exec<{ n: number }>('SELECT coalesce(sum(owed), 0) AS n FROM bimbel_invoices WHERE branch_id = coalesce(?, branch_id)', branch).one().n)
  expect(await report('')).toEqual([{ program: 'Bulanan', category: 'SPP', billed: 800000, credited: 30000, paid: 220000 }, { program: 'Komputer', category: 'Kursus', billed: 90000, credited: 0, paid: 20000 }])
  for (const [items, branch] of [[await report(''), null], [await report('', staff), sby], [await report(`&cabang=${mlg}`), mlg]] as const) {
    expect(sum(items.map(row => row.billed - row.credited - row.paid))).toBe(await owed(branch))
  }

  // Balances: from every branch or one, highest first; a student who left or is archived still counts.
  const balances = async (query = '', cookie?: string) => (await json<{ items: StudentBalance[] }>(await a.get(`/api/bimbel/reports/balances${query}`, cookie))).items
  const all = [{ studentId: budi.id, studentName: 'Budi', branchName: 'Cabang SBY', balance: 50000, changedOn: today }, { studentId: ani.id, balance: 40000 }, { studentId: eka.id, balance: 30000 }]
  expect(await balances()).toMatchObject(all)
  await done(a.post(`/api/bimbel/students/${budi.id}/status`, { status: 'keluar' }))
  await done(a.post(`/api/bimbel/students/${eka.id}/archive`, { archived: true }))
  expect(await balances()).toMatchObject(all)
  expect((await balances('', staff)).map(row => row.studentId)).toEqual([budi.id, eka.id])
  expect((await balances(`?cabang=${mlg}`)).map(row => row.studentId)).toEqual([ani.id])
  for (const row of await balances()) expect((await json<StudentCard>(await a.get(`/api/bimbel/students/${row.studentId}/card`))).ledger[0]!.balance).toBe(row.balance)

  // Ageing: the rows of `Tunggakan` by days late, so the totals are equal.
  const overdue = async (cookie?: string) => (await json<{ items: ArrearsRow[] }>(await a.get('/api/bimbel/invoices/overdue', cookie))).items
  await withSql((sql) => { for (const [invoice, days] of [[budi.invoice, 1], [kursus.invoice, 45], [citra.invoice, 75], [ani.invoice, 200]]) sql.exec('UPDATE bimbel_invoices SET due_on = ? WHERE id = ?', addDays(today, -days!), invoice!) })
  expect(ageing(await overdue(), today).map(({ studentId, amounts, total }) => [studentId, amounts, total])).toEqual([[ani.id, [0, 0, 0, 200000], 200000], [citra.id, [0, 0, 200000, 0], 200000], [budi.id, [150000, 70000, 0, 0], 220000]].sort((x, y) => (y[2] as number) - (x[2] as number)))
  const own = ageing(await overdue(staff), today)
  expect(own.map(row => row.studentId)).toEqual([budi.id, citra.id])
  expect([sum(own.map(row => row.total)), sum(own.flatMap(row => row.amounts))]).toEqual([await owed(sby), await owed(sby)])

  // Waiting transfers: the number and the sum on Beranda are those of the list.
  await setRules(a, { verifyTransfers: true, uniqueCode: false })
  for (const [who, amount] of [[citra, 60000], [budi, 10000], [ani, 5000]] as const) await done(pay(a, who.id, [[who.invoice, amount]], { method: 'transfer' }))
  for (const [query, cookie, expected] of [['', undefined, [3, 75000]], ['', staff, [2, 70000]], [`?cabang=${mlg}`, undefined, [1, 5000]]] as const) {
    const { items } = await json<{ items: Transfer[] }>(await a.get(`/api/bimbel/transfers${query}`, cookie))
    expect([items.length, sum(items.map(item => item.amount))]).toEqual(expected)
    const { waiting } = await json<{ waiting: { count: number; amount: number } }>(await a.get(`/api/bimbel/dashboard${query}`, cookie))
    expect([waiting.count, waiting.amount]).toEqual(expected)
  }

  // Another branch's report answers 404, a teacher or a stranger 403.
  expect((await a.get(`/api/bimbel/reports/balances?cabang=${mlg}`, staff)).status).toBe(404)
  expect((await a.get('/api/bimbel/reports/balances', (await a.member('orang')).cookie)).status).toBe(403)
})
