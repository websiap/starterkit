import { describe, expect, it } from 'vitest'
import type { Arrears, DailyCash, Dashboard, Me, PaymentMethod, PaymentType, Receipt, SavingsBalances, StudentInvoices } from './contract'
import { school, withSql, world } from './test-support'

/** SPP 300k (generated for Rina 7A, Budi 7A, Sari 7B) and Uang Gedung 1M, a kasir, method ids, and line lookup. */
async function setup() {
  const s = await school()
  const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 300000, sort: 1 }))
  const gedung = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'Uang Gedung', kind: 'once', amount: 1000000, sort: 2 }))
  const rina = await s.add('1001', 'Rina')
  const budi = await s.add('1002', 'Budi')
  const sari = await s.add('1003', 'Sari', s.c7b.id)
  for (const type of [spp, gedung]) await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: type.id })
  const kasir = await s.member('kasir1', true)
  await s.send('POST', '/api/schoolpay/methods', { name: 'Transfer', kind: 'transfer' })
  const methods = (await s.json<{ items: PaymentMethod[] }>(s.send('GET', '/api/schoolpay/methods'))).items
  const method = (kind: string) => methods.find(m => m.kind === kind)!.id
  const { today } = await s.json<Me>(s.send('GET', '/api/schoolpay/me'))
  const line = async (studentId: number, type: string, month: number | null) => {
    const { invoices } = await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${studentId}/invoices`))
    return invoices.find(i => i.typeName === type)!.lines.find(l => l.month === month)!
  }
  const pay = async (studentId: number, methodKind: string, lines: [string, number | null, number][], cookie?: string) =>
    s.json<Receipt>(s.send('POST', '/api/schoolpay/payments', { studentId, methodId: method(methodKind), lines: await Promise.all(lines.map(async ([type, month, amount]) => ({ lineId: (await line(studentId, type, month)).id, amount }))) }, cookie))
  return { ...s, spp, gedung, rina, budi, sari, kasir, method, today, line, pay }
}

describe('reports', () => {
  it('daily cash sums payments and counter savings per cashier and method, leaving out voids and savings payments', async () => {
    const c = await setup()
    await c.pay(c.rina.id, 'cash', [['SPP', 7, 300000]], c.kasir.cookie)
    await c.pay(c.budi.id, 'transfer', [['SPP', 7, 300000], ['Uang Gedung', null, 500000]], c.kasir.cookie)
    const voided = await c.pay(c.sari.id, 'cash', [['SPP', 7, 300000]], c.kasir.cookie)
    await c.send('POST', `/api/schoolpay/payments/${voided.id}/void`, { reason: 'Salah siswa' }, c.kasir.cookie)
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type: 'deposit', amount: 200000, methodId: c.method('cash') }, c.kasir.cookie)
    await c.pay(c.rina.id, 'savings', [['SPP', 8, 150000]])
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type: 'withdrawal', amount: 20000, methodId: c.method('cash') })

    const all = await c.json<DailyCash>(c.send('GET', '/api/schoolpay/reports/daily-cash'))
    expect(all.date).toBe(c.today)
    expect(all.rows.map(r => [r.cashier, r.method, r.kind, r.source, r.count, r.in, r.out])).toEqual([
      ['kasir1', 'Transfer', 'transfer', 'pembayaran', 1, 800000, 0],
      ['kasir1', 'Tunai', 'cash', 'pembayaran', 1, 300000, 0],
      ['kasir1', 'Tunai', 'cash', 'tabungan', 1, 200000, 0],
      ['owner', 'Tunai', 'cash', 'tabungan', 1, 0, 20000],
    ])
    expect([all.in, all.out]).toEqual([1300000, 20000])
    // The printed list: every receipt and counter slip in cash or transfer, the voided one marked; not the payment from savings.
    expect(all.items.map(i => [i.source, i.studentName, i.method, i.amount, i.voided, i.what])).toEqual([
      ['tabungan', 'Rina', 'Tunai', 200000, false, 'Setor tabungan'],
      ['tabungan', 'Rina', 'Tunai', -20000, false, 'Tarik tabungan'],
      ['pembayaran', 'Rina', 'Tunai', 300000, false, 'SPP Jul'],
      ['pembayaran', 'Budi', 'Transfer', 800000, false, 'SPP Jul, Uang Gedung'],
      ['pembayaran', 'Sari', 'Tunai', 300000, true, 'SPP Jul'],
    ])
    expect(all.items.find(i => i.voided)!.voidReason).toBe('Salah siswa')
    const mine = await c.json<DailyCash>(c.send('GET', '/api/schoolpay/reports/daily-cash', undefined, c.kasir.cookie))
    expect(mine.rows.every(r => r.cashier === 'kasir1')).toBe(true)
    expect((await c.json<DailyCash>(c.send('GET', '/api/schoolpay/reports/daily-cash?tanggal=2026-07-01'))).rows).toEqual([])
  })

  it('arrears count what is left up to a month, per class and student, with one-time lines and without cancelled invoices', async () => {
    const c = await setup()
    await c.pay(c.rina.id, 'cash', [['SPP', 7, 300000], ['SPP', 8, 300000], ['SPP', 9, 100000], ['Uang Gedung', null, 1000000]])
    const gedungSari = await c.line(c.sari.id, 'Uang Gedung', null)
    const { invoices } = await c.json<StudentInvoices>(c.send('GET', `/api/schoolpay/students/${c.sari.id}/invoices`))
    await c.send('POST', `/api/schoolpay/invoices/${invoices.find(i => i.lines.some(l => l.id === gedungSari.id))!.id}/cancel`, { reason: 'Pindahan' })

    const report = await c.json<Arrears>(c.send('GET', `/api/schoolpay/reports/arrears?tahun=${c.year.id}&bulan=10`))
    expect(report).toMatchObject({ yearName: '2026/2027', month: 10, monthLabel: 'Oktober 2026' })
    const by = Object.fromEntries(report.students.map(s => [s.name, [s.amount, s.detail]]))
    expect(by).toEqual({
      Budi: [4 * 300000 + 1000000, 'SPP: Jul–Okt; Uang Gedung'],
      Rina: [200000 + 300000, 'SPP: Sep–Okt'],
      Sari: [4 * 300000, 'SPP: Jul–Okt'],
    })
    expect(report.classes.map(k => [k.className, k.students, k.amount])).toEqual([['7A', 2, 2700000], ['7B', 1, 1200000]])
    expect(report.amount).toBe(3900000)
    const only7b = await c.json<Arrears>(c.send('GET', `/api/schoolpay/reports/arrears?tahun=${c.year.id}&bulan=juni&kelas=${c.c7b.id}`))
    expect(only7b.students.map(s => [s.name, s.amount, s.detail])).toEqual([['Sari', 12 * 300000, 'SPP: Jul–Jun']])
    // Per type, for the printed report: months, how many, how much, and a one-time line partly paid.
    expect(report.students.find(s => s.name === 'Budi')!.items).toEqual([
      { typeName: 'SPP', months: 'Jul–Okt', count: 4, amount: 1200000, partial: false },
      { typeName: 'Uang Gedung', months: null, count: 1, amount: 1000000, partial: false },
    ])
    expect(report.students.find(s => s.name === 'Budi')!.guardianPhone).toBe('6281234567890')
  })

  it('savings balances of graduates, leavers and archived students are listed apart, and add up to the dashboard', async () => {
    const c = await setup()
    const dina = await c.add('1004', 'Dina', null)
    const eko = await c.add('1005', 'Eko')
    for (const [student, amount] of [[c.rina, 100000], [c.budi, 50000], [c.sari, 30000], [dina, 20000], [eko, 10000]] as const) {
      await c.send('POST', '/api/schoolpay/savings', { studentId: student.id, type: 'deposit', amount, methodId: c.method('cash') })
    }
    await c.send('POST', `/api/schoolpay/students/${c.sari.id}/status`, { status: 'lulus' })
    await c.send('POST', `/api/schoolpay/students/${c.budi.id}/status`, { status: 'keluar' })
    await c.send('POST', `/api/schoolpay/students/${eko.id}/archive`, { archived: true })
    const balances = await c.json<SavingsBalances>(c.send('GET', '/api/schoolpay/reports/savings'))
    expect(balances.classes.map(k => [k.group, k.className, k.students, k.balance])).toEqual([
      ['kelas', '7A', 1, 100000], ['tanpa', 'Tanpa kelas', 1, 20000], ['lulus', 'Lulus, belum diambil', 1, 30000], ['keluar', 'Keluar, belum diambil', 1, 50000], ['arsip', 'Diarsipkan', 1, 10000],
    ])
    expect(balances.students.map(s => [s.name, s.className, s.lastClass])).toEqual([
      ['Rina', '7A', null], ['Dina', null, null], ['Sari', null, `7B ${c.year.name}`], ['Budi', null, `7A ${c.year.name}`], ['Eko', null, `7A ${c.year.name}`],
    ])
    expect(balances.balance).toBe((await c.json<Dashboard>(c.send('GET', '/api/schoolpay/dashboard'))).savings)
  })

  it('savings balances per class, and the dashboard', async () => {
    const c = await setup()
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type: 'deposit', amount: 200000, methodId: c.method('cash') })
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.sari.id, type: 'deposit', amount: 50000, methodId: c.method('cash') })
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.sari.id, type: 'withdrawal', amount: 50000, methodId: c.method('cash') })
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.budi.id, type: 'deposit', amount: 70000, methodId: c.method('transfer') })
    const balances = await c.json<SavingsBalances>(c.send('GET', '/api/schoolpay/reports/savings'))
    expect(balances.classes.map(k => [k.className, k.students, k.balance])).toEqual([['7A', 2, 270000]])
    expect(balances.balance).toBe(270000)

    await c.pay(c.rina.id, 'cash', [['SPP', 7, 300000]], c.kasir.cookie)
    await c.pay(c.budi.id, 'transfer', [['SPP', 7, 300000]])
    await c.pay(c.budi.id, 'savings', [['SPP', 8, 70000]])
    const board = await c.json<Dashboard>(c.send('GET', '/api/schoolpay/dashboard'))
    expect(board).toMatchObject({ today: c.today, incomeToday: 600000, transactionsToday: 2, incomeMonth: 600000, savings: 200000, pendingRequests: 0 })
    expect(board.arrears).toBeGreaterThan(0)
    expect((await c.json<Dashboard>(c.send('GET', '/api/schoolpay/dashboard', undefined, c.kasir.cookie))).incomeToday).toBe(300000)
    // Cash to hand over: the bendahara's savings counter (200k net) and the kasir's cash payment; transfers and savings payments are not cash.
    expect(board.cashToday).toBe(500000)
    expect((await c.json<Dashboard>(c.send('GET', '/api/schoolpay/dashboard', undefined, c.kasir.cookie))).cashToday).toBe(300000)
  })
})

describe('Beranda work list', () => {
  it('counts overpaid students for the bendahara only, and filters them in the student list', async () => {
    const s = await school()
    const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 100000 }))
    const rina = await s.add('1001', 'Rina')
    await s.add('1002', 'Budi')
    await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: spp.id })
    await withSql(sql => sql.exec(`UPDATE schoolpay_invoice_lines SET paid = tariff + 25000 WHERE month IN (7, 8)
      AND invoice_id = (SELECT id FROM schoolpay_invoices WHERE student_id = ?)`, rina.id))
    const board = await s.json<Dashboard>(s.send('GET', '/api/schoolpay/dashboard'))
    expect(board.overpaid).toEqual({ students: 1, amount: 50000 })
    expect((await s.list('?tagihan=lebih')).items.map(student => student.name)).toEqual(['Rina'])
    const kasir = (await s.member('kasir1', true)).cookie
    expect(await s.json<Dashboard>(s.send('GET', '/api/schoolpay/dashboard', undefined, kasir))).toMatchObject({ overpaid: { students: 0, amount: 0 }, nextYear: null, uninvoiced: 0 })
  })
})

describe('Beranda first-use steps', () => {
  it('start with no academic year', async () => {
    const empty = await world()
    expect((await (await empty.send('GET', '/api/schoolpay/dashboard')).json<Dashboard>()).setup).toEqual({
      year: { id: null, name: '', classes: 0, types: 0, students: 0, uninvoiced: 0, late: false }, transferMethods: 0, cashiers: 0, transactions: 0,
    })
  })

  it('follow the active year until it is set up and a first payment is recorded, for the bendahara only', async () => {
    const s = await school()
    const board = async (cookie?: string) => (await s.json<Dashboard>(s.send('GET', '/api/schoolpay/dashboard', undefined, cookie))).setup
    expect(await board()).toMatchObject({ year: { id: s.year.id, name: '2026/2027', classes: 2, types: 0, students: 0 }, transactions: 0 })
    const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 100000 }))
    const rina = await s.add('1001', 'Rina')
    expect((await board())?.year).toMatchObject({ types: 1, students: 1, uninvoiced: 1 })
    await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: spp.id })
    await s.send('POST', '/api/schoolpay/methods', { name: 'Transfer BSI', kind: 'transfer' })
    const kasir = (await s.member('kasir1', true)).cookie
    expect(await board()).toMatchObject({ year: { uninvoiced: 0 }, transferMethods: 1, cashiers: 1, transactions: 0 })
    expect(await board(kasir)).toBeNull()

    const cash = (await s.json<{ items: PaymentMethod[] }>(s.send('GET', '/api/schoolpay/methods'))).items.find(m => m.kind === 'cash')!
    const { invoices } = await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${rina.id}/invoices`))
    expect((await s.send('POST', '/api/schoolpay/payments', { studentId: rina.id, methodId: cash.id, lines: [{ lineId: invoices[0]!.lines[0]!.id, amount: 100000 }] })).status).toBe(201)
    expect(await board()).toBeNull()
    await s.add('1002', 'Budi')
    expect(await board()).toBeNull()
  })
})
