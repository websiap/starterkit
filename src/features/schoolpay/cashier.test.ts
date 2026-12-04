import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { call } from '../../../tests/helpers'
import type { AuditRow, CashierStudent, Me, PaymentMethod, PaymentType, Receipt, SavingsEntry, StudentInvoices, StudentSavings } from './contract'
import { school, withSql } from './test-support'

/** SPP 300k/month and Uang Gedung 1M for Rina and Budi (7A), a kasir account, and the method ids. */
async function counter() {
  const s = await school()
  const spp = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'SPP', kind: 'monthly', amount: 300000, sort: 1 }))
  const gedung = await s.json<PaymentType>(s.send('POST', `/api/schoolpay/types?tahun=${s.year.id}`, { name: 'Uang Gedung', kind: 'once', amount: 1000000, sort: 2 }))
  const rina = await s.add('1001', 'Rina')
  const budi = await s.add('1002', 'Budi')
  await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: spp.id })
  await s.send('POST', '/api/schoolpay/invoices/generate', { typeId: gedung.id })
  const kasir = await s.member('kasir1', true)
  const kasir2 = await s.member('kasir2', true)
  const methods = (await s.json<{ items: PaymentMethod[] }>(s.send('GET', '/api/schoolpay/methods'))).items
  const method = (kind: string) => methods.find(m => m.kind === kind)!.id
  const { today } = await s.json<Me>(s.send('GET', '/api/schoolpay/me'))
  const open = (studentId: number, cookie?: string) => s.json<CashierStudent>(s.send('GET', `/api/schoolpay/cashier/${studentId}`, undefined, cookie))
  /** Line ids of a student: SPP by month (7…6) and `gedung`. */
  const lines = async (studentId: number) => {
    const { invoices } = await s.json<StudentInvoices>(s.send('GET', `/api/schoolpay/students/${studentId}/invoices`))
    const sppLines = invoices.find(i => i.typeName === 'SPP')!.lines
    return { month: (m: number) => sppLines.find(l => l.month === m)!, gedung: invoices.find(i => i.typeName === 'Uang Gedung')!.lines[0]!, invoices }
  }
  const pay = (body: unknown, cookie?: string) => s.send('POST', '/api/schoolpay/payments', body, cookie)
  const savings = (studentId: number) => s.json<StudentSavings>(s.send('GET', `/api/schoolpay/students/${studentId}/savings`))
  return { ...s, spp, gedung, rina, budi, kasir, kasir2, method, today, open, lines, pay, savings }
}

describe('recording a payment', () => {
  it('pays several lines in one transaction with a numbered receipt and updates what is left', async () => {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    const response = await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(7).id, amount: 300000 }, { lineId: l.month(8).id, amount: 100000 }, { lineId: l.gedung.id, amount: 500000 }] }, c.kasir.cookie)
    expect(response.status).toBe(201)
    const receipt = await response.json<Receipt>()
    expect(receipt).toMatchObject({ number: `TRX/${c.today.slice(0, 4)}/${c.today.slice(5, 7)}/000001`, date: c.today, total: 900000, methodName: 'Tunai', recordedBy: 'kasir1', className: '7A', voided: false, voidable: true, schoolName: 'Nama Sekolah' })
    expect(receipt.token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(receipt.lines.map(line => [line.typeName, line.label, line.amount, line.remaining])).toEqual([['SPP', 'Juli 2026', 300000, 0], ['SPP', 'Agustus 2026', 100000, 200000], ['Uang Gedung', 'Sekali bayar', 500000, 500000]])
    const after = await c.lines(c.rina.id)
    expect([after.month(7).state, after.month(8).state, after.gedung.paid]).toEqual(['lunas', 'sebagian', 500000])
    const open = await c.open(c.rina.id, c.kasir.cookie)
    expect(open.lines.find(line => line.month === 7)).toBeUndefined()
    expect(open.lines.length).toBe(12)
    const second = await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(9).id, amount: 300000 }] })).json<Receipt>()
    expect(second.number.endsWith('000002')).toBe(true)
  })

  it('refuses lines of another student, a cancelled invoice, a settled or over-large amount, and a duplicate line', async () => {
    const c = await counter()
    const rina = await c.lines(c.rina.id)
    const budi = await c.lines(c.budi.id)
    const cash = c.method('cash')
    const fail = async (lines: unknown, status: number, message?: string) => {
      const response = await c.pay({ studentId: c.rina.id, methodId: cash, lines }, c.kasir.cookie)
      expect(response.status).toBe(status)
      if (message) expect((await response.json<{ error: string }>()).error).toContain(message)
    }
    await fail([{ lineId: budi.month(7).id, amount: 1000 }], 400, 'bukan milik siswa ini')
    await fail([{ lineId: rina.month(7).id, amount: 300001 }], 409, 'melebihi sisa')
    await fail([{ lineId: rina.month(7).id, amount: 0 }], 400)
    await fail([{ lineId: rina.month(7).id, amount: 1 }, { lineId: rina.month(7).id, amount: 1 }], 400, 'sekali')
    await fail([{ lineId: rina.month(7).id, amount: -1 }], 409, 'Hanya bendahara')
    await fail([], 400)
    await c.send('POST', `/api/schoolpay/invoices/${budi.invoices[0]!.id}/cancel`, { reason: 'x' })
    const response = await c.pay({ studentId: c.budi.id, methodId: cash, lines: [{ lineId: budi.month(7).id, amount: 1 }] })
    expect(response.status).toBe(409)
    expect((await c.pay({ studentId: c.rina.id, methodId: c.method('offset'), lines: [{ lineId: rina.month(7).id, amount: 1 }] })).status).toBe(400)
  })

  it('lets only the bendahara backdate, never to the future', async () => {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    const body = (date: string) => ({ studentId: c.rina.id, methodId: c.method('cash'), date, lines: [{ lineId: l.month(7).id, amount: 1000 }] })
    expect((await c.pay(body('2026-07-15'), c.kasir.cookie)).status).toBe(400)
    expect((await c.pay(body('2999-01-01'))).status).toBe(400)
    const backdated = await (await c.pay(body('2026-07-15'))).json<Receipt>()
    expect(backdated).toMatchObject({ date: '2026-07-15', number: 'TRX/2026/07/000001' })
  })

  it('follows the number format setting: a new format starts again, going back continues, a used number is skipped', async () => {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    const payOne = async (month: number) => (await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), date: '2026-07-01', lines: [{ lineId: l.month(month).id, amount: 1 }] })).json<Receipt>()).number
    const setFormat = (format: string) => call('/api/admin/settings/schoolpay', { method: 'PUT', cookie: c.admin, body: { changes: { 'schoolpay.paymentNumberFormat': format } } })
    expect(await payOne(7)).toBe('TRX/2026/07/000001')
    expect((await setFormat('KW-{YY}-{NNNN}')).status).toBe(200)
    expect(await payOne(8)).toBe('KW-26-0001')
    await withSql(sql => sql.exec("UPDATE schoolpay_transactions SET number = 'KW-26-0002' WHERE number = 'KW-26-0001'"))
    expect(await payOne(9)).toBe('KW-26-0003')
    await setFormat('TRX/{YYYY}/{MM}/{NNNNNN}')
    expect(await payOne(10)).toBe('TRX/2026/07/000002')
    expect((await setFormat('TANPA-URUT')).status).toBe(422)
  })
})

describe('receipts and voids', () => {
  it('serves the public receipt by token without internal ids, and counts prints', async () => {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    const receipt = await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(7).id, amount: 300000 }] })).json<Receipt>()
    const page = await call(`/k/${receipt.token}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('x-robots-tag')).toContain('noindex')
    const html = await page.text()
    expect(html).toContain(receipt.number)
    expect(html).toContain('Tiga ratus ribu rupiah')
    expect(html).not.toContain('kasir')
    expect((await call('/k/AAAAAAAAAAAAAAAAAAAAAA')).status).toBe(404)
    expect(await c.json(c.send('POST', `/api/schoolpay/payments/${receipt.id}/printed`))).toEqual({ printed: 0 })
    expect(await c.json(c.send('POST', `/api/schoolpay/payments/${receipt.id}/printed`))).toEqual({ printed: 1 })
  })

  it('voids with a reason: lines go back, the number stays; a kasir voids only their own of today', async () => {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    const own = await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(7).id, amount: 300000 }] }, c.kasir.cookie)).json<Receipt>()
    expect((await c.send('POST', `/api/schoolpay/payments/${own.id}/void`, { reason: 'Salah' }, c.kasir2.cookie)).status).toBe(409)
    expect((await c.send('POST', `/api/schoolpay/payments/${own.id}/void`, {}, c.kasir.cookie)).status).toBe(400)
    const voided = await c.json<Receipt>(c.send('POST', `/api/schoolpay/payments/${own.id}/void`, { reason: 'Salah siswa' }, c.kasir.cookie))
    expect(voided).toMatchObject({ voided: true, voidReason: 'Salah siswa', voidedBy: 'kasir1', number: own.number, voidable: false })
    expect((await c.lines(c.rina.id)).month(7).paid).toBe(0)
    expect((await c.send('POST', `/api/schoolpay/payments/${own.id}/void`, { reason: 'lagi' })).status).toBe(409)

    const old = await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(8).id, amount: 1000 }] }, c.kasir.cookie)).json<Receipt>()
    await withSql(sql => sql.exec("UPDATE schoolpay_transactions SET date = '2026-07-01' WHERE id = ?", old.id))
    expect((await c.send('POST', `/api/schoolpay/payments/${old.id}/void`, { reason: 'x' }, c.kasir.cookie)).status).toBe(409)
    expect((await c.send('POST', `/api/schoolpay/payments/${old.id}/void`, { reason: 'Koreksi bendahara' })).status).toBe(200)
    const audit = await c.json<ListPage<AuditRow>>(c.send('GET', '/api/schoolpay/audit?action=Transaksi%20dibatalkan'))
    expect(audit.total).toBe(2)
  })

  it('lists transactions with a total of the valid ones; a kasir sees only their own', async () => {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    const a = await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(7).id, amount: 300000 }] }, c.kasir.cookie)).json<Receipt>()
    await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(8).id, amount: 200000 }] }, c.kasir2.cookie)
    await c.send('POST', `/api/schoolpay/payments/${a.id}/void`, { reason: 'x' })
    const all = await c.json<{ total: number; sum: number }>(c.send('GET', '/api/schoolpay/payments'))
    expect(all).toMatchObject({ total: 2, sum: 200000 })
    const mine = await c.json<{ total: number; items: { recordedBy: string }[] }>(c.send('GET', '/api/schoolpay/payments', undefined, c.kasir.cookie))
    expect(mine.items.map(row => row.recordedBy)).toEqual(['kasir1'])
    expect((await c.json<{ total: number }>(c.send('GET', '/api/schoolpay/payments?status=batal'))).total).toBe(1)
  })
})

describe('savings', () => {
  it('records deposits and withdrawals with a running balance and never lets a withdrawal exceed it', async () => {
    const c = await counter()
    const deposit = async (amount: number, type = 'deposit', cookie = c.kasir.cookie) => c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type, amount, methodId: c.method('cash') }, cookie)
    expect((await deposit(100000)).status).toBe(201)
    await deposit(50000)
    const withdrawal = await deposit(30000, 'withdrawal')
    expect(await withdrawal.json()).toMatchObject({ type: 'withdrawal', balance: 120000, number: `TAB/${c.today.slice(0, 4)}/${c.today.slice(5, 7)}/000003` })
    expect((await deposit(120001, 'withdrawal')).status).toBe(409)
    expect((await c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type: 'deposit', amount: 1, methodId: c.method('savings') })).status).toBe(400)
    const ledger = await c.savings(c.rina.id)
    expect(ledger.balance).toBe(120000)
    expect(ledger.entries.map(entry => entry.balance)).toEqual([100000, 150000, 120000])
  })

  it('voids an entry with a reason unless the balance would go negative', async () => {
    const c = await counter()
    const record = async (type: string, amount: number) => c.json<SavingsEntry>(c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type, amount, methodId: c.method('cash') }, c.kasir.cookie))
    const first = await record('deposit', 100000)
    await record('withdrawal', 80000)
    expect((await c.send('POST', `/api/schoolpay/savings/${first.id}/void`, { reason: 'x' }, c.kasir.cookie)).status).toBe(409)
    const second = await record('deposit', 10000)
    expect((await c.send('POST', `/api/schoolpay/savings/${second.id}/void`, { reason: 'x' }, c.kasir2.cookie)).status).toBe(409)
    expect(await c.json(c.send('POST', `/api/schoolpay/savings/${second.id}/void`, { reason: 'Salah ketik' }, c.kasir.cookie))).toMatchObject({ voided: true, balance: null })
    expect((await c.savings(c.rina.id)).balance).toBe(20000)
  })

  it('pays from savings in one write, refuses a short balance, and voids the linked withdrawal with the payment', async () => {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type: 'deposit', amount: 500000, methodId: c.method('cash') })
    const body = (amount: number) => ({ studentId: c.rina.id, methodId: c.method('savings'), lines: [{ lineId: l.gedung.id, amount }] })
    expect((await c.pay(body(500001), c.kasir.cookie)).status).toBe(409)
    const receipt = await (await c.pay(body(400000), c.kasir.cookie)).json<Receipt>()
    expect(receipt).toMatchObject({ methodName: 'Tabungan', total: 400000, savings: { type: 'withdrawal' } })
    const ledger = await c.savings(c.rina.id)
    expect(ledger.balance).toBe(100000)
    const linked = ledger.entries.find(entry => entry.transactionId === receipt.id)!
    expect((await c.send('POST', `/api/schoolpay/savings/${linked.id}/void`, { reason: 'x' })).status).toBe(409)
    await c.send('POST', `/api/schoolpay/payments/${receipt.id}/void`, { reason: 'Salah' }, c.kasir.cookie)
    expect((await c.savings(c.rina.id)).balance).toBe(500000)
    expect((await c.lines(c.rina.id)).gedung.paid).toBe(0)
  })
})

describe('overpaid balances', () => {
  /** Rina paid July and August in full, then SPP for those months was lowered to 250k: 50k overpaid on each. */
  async function overpaid() {
    const c = await counter()
    const l = await c.lines(c.rina.id)
    await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: l.month(7).id, amount: 300000 }, { lineId: l.month(8).id, amount: 300000 }] })
    await c.send('POST', '/api/schoolpay/invoices/tariff', { typeId: c.spp.id, months: [7, 8], tariff: 250000 })
    return { ...c, l: await c.lines(c.rina.id) }
  }

  it('shows the credit as a negative remaining and lets only the bendahara use it, up to the overpaid amount', async () => {
    const c = await overpaid()
    expect(c.l.month(7)).toMatchObject({ state: 'lebih', remaining: -50000 })
    const open = await c.open(c.rina.id)
    expect(open.lines.filter(line => line.remaining < 0).map(line => line.label)).toEqual(['Juli 2026', 'Agustus 2026'])
    const body = (amount: number) => ({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: c.l.month(7).id, amount }, { lineId: c.l.month(9).id, amount: 300000 }] })
    expect((await c.pay(body(-50000), c.kasir.cookie)).status).toBe(409)
    expect((await c.pay(body(-50001))).status).toBe(409)
    expect((await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: c.l.month(10).id, amount: -1 }] })).status).toBe(409)
  })

  it('net above 0: the credit pays part and the guardian pays the rest', async () => {
    const c = await overpaid()
    const receipt = await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: c.l.month(7).id, amount: -50000 }, { lineId: c.l.month(9).id, amount: 300000 }] })).json<Receipt>()
    expect(receipt.total).toBe(250000)
    const after = await c.lines(c.rina.id)
    expect([after.month(7).state, after.month(9).state]).toEqual(['lunas', 'lunas'])
    expect((await c.json<ListPage<AuditRow>>(c.send('GET', '/api/schoolpay/audit?action=Lebih%20bayar%20dipakai'))).items[0]!.detail).toMatchObject({ total: 250000, kredit: 50000 })
  })

  it('net 0: moving the credit needs the Pemindahan method', async () => {
    const c = await overpaid()
    const lines = [{ lineId: c.l.month(7).id, amount: -50000 }, { lineId: c.l.month(8).id, amount: -50000 }, { lineId: c.l.month(9).id, amount: 100000 }]
    expect((await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines })).status).toBe(400)
    const receipt = await (await c.pay({ studentId: c.rina.id, methodId: c.method('offset'), lines })).json<Receipt>()
    expect(receipt).toMatchObject({ total: 0, methodName: 'Pemindahan' })
    expect((await c.lines(c.rina.id)).month(9)).toMatchObject({ paid: 100000, remaining: 200000 })
  })

  it('net below 0: a cash refund, or a deposit to savings that cannot be voided once spent', async () => {
    const c = await overpaid()
    const refund = await (await c.pay({ studentId: c.rina.id, methodId: c.method('cash'), lines: [{ lineId: c.l.month(7).id, amount: -50000 }] })).json<Receipt>()
    expect(refund).toMatchObject({ total: -50000, savings: null })
    const toSavings = await (await c.pay({ studentId: c.rina.id, methodId: c.method('savings'), lines: [{ lineId: c.l.month(8).id, amount: -50000 }] })).json<Receipt>()
    expect(toSavings).toMatchObject({ total: -50000, savings: { type: 'deposit' } })
    expect((await c.savings(c.rina.id)).balance).toBe(50000)
    await c.send('POST', '/api/schoolpay/savings', { studentId: c.rina.id, type: 'withdrawal', amount: 20000, methodId: c.method('cash') })
    expect((await c.send('POST', `/api/schoolpay/payments/${toSavings.id}/void`, { reason: 'x' })).status).toBe(409)
    const lines = await c.lines(c.rina.id)
    expect([lines.month(7).state, lines.month(8).state]).toEqual(['lunas', 'lunas'])
  })
})
