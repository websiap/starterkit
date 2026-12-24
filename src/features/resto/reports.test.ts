import { describe, expect, it } from 'vitest'
import { settleBill } from '@/features/resto/settlement'
import { localDate } from '@/features/resto/time'
import { api, inStorage, member, rivalCompany } from './test-helpers'
import { addItem, audit, base, bill, co, getBill, key, newBill, tea, world, type World } from './test-world'

type Totals = { billCount: number; sales: number; payments: { method: string; amount: number }[]; paidVoids: { count: number; amount: number } }
type CompanyReport = { from: string; to: string; totals: Totals; outlets: { id: number; code: string; name: string; totals: Totals }[] }
type OutletReport = {
  from: string; to: string; outlet: { id: number; code: string; name: string }; totals: Totals
  bills: { id: number; number: string; businessDate: string; settledAt: string; total: number; customerName: string; closed: boolean; payments: { method: string; amount: number }[] }[]
  paidVoids: { itemId: number; billId: number; billNumber: string; name: string; qty: number; amount: number; reason: string; at: string; actorName: string }[]
}
type AuditPage = { rows: { id: number; at: string; outletId: number | null; outletCode: string | null; actorName: string; entity: string; entityId: string | null; action: string; reason: string | null; detail: string | null }[]; nextBefore: number | null }

const pay = (method: string, amount: number) => ({ method, amount })
const companyReport = (w: World, cookie: string, query: string) => api<CompanyReport & { error?: string }>(`/api/resto/companies/${w.companyId}/reports?${query}`, cookie)
const outletReport = (w: World, cookie: string, query: string, outletId = w.a) => api<OutletReport & { error?: string }>(`${base(outletId)}/reports?${query}`, cookie)
const pairs = (t: Totals) => Object.fromEntries(t.payments.map(p => [p.method, p.amount]))

/** Outlet B sells Nasi (skip-kitchen, 12000). */
async function publishAtB(w: World) {
  await api(`${base(w.b)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { price: 12000, published: true, skipKitchen: true })
}

/** Creates a bill with the given lines at `outletId` and settles it at `iso` (a fixed instant, so the business date is known). */
async function sale(w: World, outletId: number, lines: Record<string, unknown>[], payments: { method: string; amount: number }[], iso: string, cashTendered?: number) {
  const created = await newBill(w, w.boss.cookie, { serviceMode: 'POSTPAID' }, outletId)
  for (const line of lines) await addItem(w, created.body.bill.id, line, w.boss.cookie, outletId)
  const result = await inStorage(storage => settleBill(storage, w.boss.id, outletId, created.body.bill.id, { key: key(), payments, ...(cashTendered ? { cashTendered } : {}) }, new Date(iso)))
  if ('error' in result) throw new Error(`settle failed: ${JSON.stringify(result)}`)
  return created.body.bill
}
const teaBoba = (w: World) => ({ productId: w.tea, qty: 1, modifierIds: [w.gula, w.boba] }) // 11000
const rice = (w: World, qty = 1) => ({ productId: w.rice, qty })

describe('sales report', () => {
  it('adds up the settled bills of the chosen local dates across outlets, by method, and breaks them down per outlet (AC-13)', async () => {
    const w = await world()
    await publishAtB(w)
    await sale(w, w.a, [teaBoba(w), rice(w)], [pay('CASH', 16000), pay('QRIS', 10000)], '2026-11-10T05:00:00Z', 20000) // 26000, change 4000
    await sale(w, w.a, [rice(w)], [pay('CASH', 15000)], '2026-11-11T05:00:00Z')
    await sale(w, w.b, [rice(w)], [pay('QRIS', 12000)], '2026-11-11T05:00:00Z')
    await bill(w).then(async b => { await addItem(w, b.id, rice(w)) }) // open: not a sale
    const canceled = await bill(w); await addItem(w, canceled.id, rice(w))
    await api(`${base(w.a)}/bills/${canceled.id}/cancel`, w.boss.cookie, 'POST', { reason: 'batal' })

    const all = await companyReport(w, w.boss.cookie, 'from=2026-11-10&to=2026-11-11')
    expect(all.status).toBe(200)
    expect(all.body.totals).toMatchObject({ billCount: 3, sales: 53000, paidVoids: { count: 0, amount: 0 } })
    expect(pairs(all.body.totals)).toEqual({ CASH: 31000, QRIS: 22000 }) // the 4000 of change is not in any method
    expect(all.body.totals.payments.reduce((sum, p) => sum + p.amount, 0)).toBe(all.body.totals.sales)
    expect(all.body.outlets.map(o => [o.code, o.totals.billCount, o.totals.sales])).toEqual([['AAA', 2, 41000], ['BBB', 1, 12000]])
    expect(all.body.outlets.reduce((sum, o) => sum + o.totals.sales, 0)).toBe(all.body.totals.sales)

    const oneDay = await companyReport(w, w.boss.cookie, 'from=2026-11-11&to=2026-11-11')
    expect(oneDay.body.totals).toMatchObject({ billCount: 2, sales: 27000 })
    expect(pairs(oneDay.body.totals)).toEqual({ CASH: 15000, QRIS: 12000 })
    const filtered = await companyReport(w, w.boss.cookie, `from=2026-11-10&to=2026-11-11&outletId=${w.b}`)
    expect(filtered.body.totals).toMatchObject({ billCount: 1, sales: 12000 })
    expect(filtered.body.outlets.map(o => o.code)).toEqual(['BBB'])
    const none = await companyReport(w, w.boss.cookie, 'from=2026-10-01&to=2026-10-31')
    expect(none.body.totals).toEqual({ billCount: 0, sales: 0, payments: [], paidVoids: { count: 0, amount: 0 }, discount: 0, service: 0, tax: 0, rounding: 0, refunds: { count: 0, amount: 0 } })
    expect(none.body.outlets).toHaveLength(2) // every outlet is listed, with zeros
  })

  it('counts a zero-total bill as a settled bill with no sales', async () => {
    const w = await world()
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { price: 0 })
    await sale(w, w.a, [rice(w)], [], '2026-11-10T05:00:00Z')
    const report = await companyReport(w, w.boss.cookie, 'from=2026-11-10&to=2026-11-10')
    expect(report.body.totals).toMatchObject({ billCount: 1, sales: 0, payments: [] })
  })

  it('groups by the outlet-local date of each settlement, not UTC', async () => {
    const w = await world()
    await publishAtB(w)
    await api(co(w, `outlets/${w.b}`), w.boss.cookie, 'PUT', { timezone: 'Asia/Makassar' })
    // 16:30Z is 23:30 on the 12th in Jakarta (UTC+7) and 00:30 on the 13th in Makassar (UTC+8).
    await sale(w, w.a, [rice(w)], [pay('CASH', 15000)], '2026-11-12T16:30:00Z')
    await sale(w, w.b, [rice(w)], [pay('CASH', 12000)], '2026-11-12T16:30:00Z')
    const day12 = await companyReport(w, w.boss.cookie, 'from=2026-11-12&to=2026-11-12')
    expect(day12.body.outlets.map(o => [o.code, o.totals.sales])).toEqual([['AAA', 15000], ['BBB', 0]])
    const day13 = await companyReport(w, w.boss.cookie, 'from=2026-11-13&to=2026-11-13')
    expect(day13.body.outlets.map(o => [o.code, o.totals.sales])).toEqual([['AAA', 0], ['BBB', 12000]])
  })

  it('reports paid voids apart from sales: they do not reduce sales, and voids before settlement are not counted', async () => {
    const w = await world()
    const today = localDate(new Date(), 'Asia/Jakarta')
    const prepaid = await bill(w, { serviceMode: 'PREPAID' })
    await addItem(w, prepaid.id, tea(w, { modifierIds: [w.gula, w.boba] }))
    await addItem(w, prepaid.id, rice(w))
    expect((await api(`${base(w.a)}/bills/${prepaid.id}/settle`, w.staff.cashier.cookie, 'POST', { key: key(), payments: [pay('CASH', 26000)] })).status).toBe(201)
    await api(`${base(w.a)}/bills/${prepaid.id}/submit`, w.boss.cookie, 'POST', {})
    const [teh] = (await getBill(w, prepaid.id)).items
    expect((await api(`${base(w.a)}/items/${teh.id}/status`, w.staff.supervisor.cookie, 'POST', { from: 'SENT', to: 'VOID', reason: 'es habis' })).status).toBe(200)
    const early = await bill(w) // an unpaid void: the amount simply leaves that bill's total
    await addItem(w, early.id, rice(w))
    await api(`${base(w.a)}/bills/${early.id}/submit`, w.boss.cookie, 'POST', {})
    const earlyItem = (await getBill(w, early.id)).items[0]
    await api(`${base(w.a)}/items/${earlyItem.id}/status`, w.boss.cookie, 'POST', { from: 'READY', to: 'VOID', reason: 'salah' })

    const report = await companyReport(w, w.boss.cookie, `from=${today}&to=${today}`)
    expect(report.body.totals).toMatchObject({ billCount: 1, sales: 26000, paidVoids: { count: 1, amount: 11000 } })
    const detail = await outletReport(w, w.staff.supervisor.cookie, `from=${today}&to=${today}`)
    expect(detail.body.paidVoids).toEqual([{ itemId: teh.id, billId: prepaid.id, billNumber: prepaid.number, name: 'Es Teh', qty: 1, amount: 11000, reason: 'es habis', at: expect.any(String), actorName: 'supervisor' }])
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    const earlier = await companyReport(w, w.boss.cookie, `from=${yesterday}&to=${yesterday}`) // the void happened today, even though the padded query window reaches it
    expect(earlier.body.totals).toMatchObject({ billCount: 0, sales: 0, paidVoids: { count: 0, amount: 0 } })
    const other = await companyReport(w, w.boss.cookie, 'from=2020-01-01&to=2020-01-31')
    expect(other.body.totals.paidVoids).toEqual({ count: 0, amount: 0 })
  })

  it('lists the settled bills of one outlet for drill-down, newest first, with their methods', async () => {
    const w = await world()
    await sale(w, w.a, [rice(w)], [pay('CASH', 15000)], '2026-11-10T05:00:00Z')
    const second = await sale(w, w.a, [teaBoba(w)], [pay('QRIS', 5000), pay('DEBIT', 6000)], '2026-11-11T05:00:00Z')
    const report = await outletReport(w, w.staff.supervisor.cookie, 'from=2026-11-10&to=2026-11-11')
    expect(report.status).toBe(200)
    expect(report.body.outlet).toEqual({ id: w.a, code: 'AAA', name: 'Outlet A' })
    expect(report.body.totals).toMatchObject({ billCount: 2, sales: 26000 })
    expect(report.body.bills.map(b => [b.number.slice(-4), b.businessDate, b.total, b.closed])).toEqual([[second.number.slice(-4), '2026-11-11', 11000, false], [expect.any(String), '2026-11-10', 15000, false]])
    expect(report.body.bills[0].payments).toEqual([pay('QRIS', 5000), pay('DEBIT', 6000)])
    expect((await api(`${base(w.a)}/bills/${second.id}/receipt`, w.staff.supervisor.cookie)).status).toBe(200) // and its receipt is one step away
  })
})

describe('who may read reports (AC-13, AC-02)', () => {
  it('gives a supervisor only their own outlet, never another outlet or company-wide totals, and others nothing', async () => {
    const w = await world()
    await publishAtB(w)
    await sale(w, w.a, [rice(w)], [pay('CASH', 15000)], '2026-11-10T05:00:00Z')
    await sale(w, w.b, [rice(w)], [pay('CASH', 12000)], '2026-11-10T05:00:00Z')
    const q = 'from=2026-11-10&to=2026-11-10'
    expect((await outletReport(w, w.staff.supervisor.cookie, q)).body.totals.sales).toBe(15000)
    expect((await outletReport(w, w.staff.supervisor.cookie, q, w.b)).status).toBe(404)
    expect((await companyReport(w, w.staff.supervisor.cookie, q)).status).toBe(403)
    expect((await companyReport(w, w.staff.supervisor.cookie, `${q}&outletId=${w.b}`)).status).toBe(403)
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) {
      expect((await outletReport(w, who.cookie, q)).status).toBe(403)
      expect((await companyReport(w, who.cookie, q)).status).toBe(403)
    }
    expect((await outletReport(w, w.boss.cookie, q, w.b)).body.totals.sales).toBe(12000) // the company admin may read any outlet
    expect((await outletReport(w, w.admin, q)).status).toBe(404)
    expect((await companyReport(w, w.admin, q)).status).toBe(404)
    const rival = await rivalCompany(w.admin)
    expect((await outletReport(w, rival.cookie, q)).status).toBe(404)
    expect((await companyReport(w, rival.cookie, q)).status).toBe(404)
    expect((await companyReport(w, w.boss.cookie, `${q}&outletId=${rival.outletId}`)).status).toBe(404) // an outlet of another company
    expect((await companyReport(w, w.boss.cookie, '')).status).toBe(400)
    const supB = await member(w.admin, 'supB')
    await api(co(w, 'members'), w.boss.cookie, 'POST', { username: 'supB' })
    await api(co(w, `members/${supB.id}/outlets/${w.b}`), w.boss.cookie, 'PUT', { role: 'supervisor' })
    expect((await outletReport(w, supB.cookie, q, w.b)).body.totals.sales).toBe(12000)
    expect((await outletReport(w, supB.cookie, q)).status).toBe(404) // supervisor of B at A
  })

  it('validates the date range', async () => {
    const w = await world()
    for (const bad of ['', 'from=2026-11-10', 'to=2026-11-10', 'from=2026-11-12&to=2026-11-10', 'from=2026-13-01&to=2026-13-02', 'from=2026-02-30&to=2026-03-01', 'from=11-10-2026&to=11-11-2026', 'from=2026-01-01&to=2027-06-01', 'from=2026-11-10&to=2026-11-10&outletId=abc']) {
      expect([bad, (await companyReport(w, w.boss.cookie, bad)).status]).toEqual([bad, 400])
      if (!bad.includes('outletId')) expect([bad, (await outletReport(w, w.boss.cookie, bad)).status]).toEqual([bad, 400])
    }
    expect((await companyReport(w, w.boss.cookie, 'from=2026-01-01&to=2026-12-31')).status).toBe(200) // a year is fine
  })
})

describe('audit views', () => {
  it('shows a supervisor the audit trail of their outlet and a company admin the whole company, with who, what, and why', async () => {
    const w = await world()
    await publishAtB(w)
    const b = await bill(w)
    await addItem(w, b.id, rice(w))
    await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.cashier.cookie, 'POST', { reason: 'batal' })
    const other = await newBill(w, w.boss.cookie, {}, w.b)
    await api(`${base(w.b)}/bills/${other.body.bill.id}/cancel`, w.boss.cookie, 'POST', {})

    const mine = await api<AuditPage>(`${base(w.a)}/audit`, w.staff.supervisor.cookie)
    expect(mine.status).toBe(200)
    expect(mine.body.rows.every(r => r.outletId === w.a)).toBe(true)
    expect(mine.body.rows.map(r => r.action)).toContain('bill.cancel')
    const cancel = mine.body.rows.find(r => r.action === 'bill.cancel')!
    expect(cancel).toMatchObject({ actorName: 'cashier', entity: 'bill', entityId: String(b.id), reason: 'batal', outletCode: 'AAA' })
    expect(mine.body.rows.map(r => r.id)).toEqual([...mine.body.rows.map(r => r.id)].sort((x, y) => y - x)) // newest first
    expect(mine.body.rows.some(r => r.outletId === w.b)).toBe(false)

    const everything = await api<AuditPage>(`/api/resto/companies/${w.companyId}/audit`, w.boss.cookie)
    expect(new Set(everything.body.rows.map(r => r.outletCode))).toEqual(new Set(['AAA', 'BBB', null])) // company-level rows have no outlet
    const onlyB = await api<AuditPage>(`/api/resto/companies/${w.companyId}/audit?outletId=${w.b}`, w.boss.cookie)
    expect(onlyB.body.rows.length).toBeGreaterThan(0)
    expect(onlyB.body.rows.every(r => r.outletId === w.b)).toBe(true)
    expect(JSON.stringify(everything.body)).not.toMatch(/password|token|pepper/i)
    expect((await audit()).length).toBeGreaterThanOrEqual(everything.body.rows.length)
  })

  it('pages with a cursor and limit', async () => {
    const w = await world()
    for (let i = 0; i < 5; i++) { const b = await bill(w); await api(`${base(w.a)}/bills/${b.id}/cancel`, w.boss.cookie, 'POST', {}) }
    const first = await api<AuditPage>(`${base(w.a)}/audit?limit=4`, w.staff.supervisor.cookie)
    expect(first.body.rows).toHaveLength(4)
    expect(first.body.nextBefore).toBe(first.body.rows[3].id)
    const second = await api<AuditPage>(`${base(w.a)}/audit?limit=4&before=${first.body.nextBefore}`, w.staff.supervisor.cookie)
    expect(second.body.rows.every(r => r.id < first.body.nextBefore!)).toBe(true)
    const ids = [...first.body.rows, ...second.body.rows].map(r => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    const last = await api<AuditPage>(`${base(w.a)}/audit?limit=200`, w.staff.supervisor.cookie)
    expect(last.body.nextBefore).toBeNull()
    for (const bad of ['limit=0', 'limit=201', 'limit=x', 'before=0', 'before=x']) expect((await api(`${base(w.a)}/audit?${bad}`, w.staff.supervisor.cookie)).status).toBe(400)
  })

  it('is closed to everyone else and to other outlets and companies', async () => {
    const w = await world()
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) {
      expect((await api(`${base(w.a)}/audit`, who.cookie)).status).toBe(403)
      expect((await api(`/api/resto/companies/${w.companyId}/audit`, who.cookie)).status).toBe(403)
    }
    expect((await api(`/api/resto/companies/${w.companyId}/audit`, w.staff.supervisor.cookie)).status).toBe(403)
    expect((await api(`${base(w.b)}/audit`, w.staff.supervisor.cookie)).status).toBe(404)
    expect((await api(`${base(w.a)}/audit`, w.admin)).status).toBe(404)
    const rival = await rivalCompany(w.admin)
    expect((await api(`${base(w.a)}/audit`, rival.cookie)).status).toBe(404)
    expect((await api(`/api/resto/companies/${w.companyId}/audit`, rival.cookie)).status).toBe(404)
    expect((await api(`/api/resto/companies/${w.companyId}/audit?outletId=${rival.outletId}`, w.boss.cookie)).status).toBe(404)
  })
})

describe('the transaction list of a busy range', () => {
  it('pages through every settled bill, so an export misses none', async () => {
    const w = await world()
    const boss = w.boss.id
    await inStorage(({ sql }) => {
      // 1201 settled bills of QRIS 8000 across two business dates, ids rising with time.
      sql.exec(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 1201)
        INSERT INTO resto_bills (id, outlet_id, company_id, number, business_date, seq, service_type, service_mode, status, created_by, created_at)
        SELECT 100000 + x, ?, ?, 'P-' || x, '2026-11-10', x, 'TAKEAWAY', 'PREPAID', 'PAID', ?, '2026-11-10T01:00:00Z' FROM n`, w.a, w.companyId, boss)
      sql.exec(`INSERT INTO resto_settlements (id, bill_id, outlet_id, company_id, business_date, total, settled_by, settled_at)
        SELECT id, id, outlet_id, company_id, iif(id <= 100600, '2026-11-10', '2026-11-11'), 8000, ?, '2026-11-10T01:00:00Z' FROM resto_bills WHERE id > 100000`, boss)
      sql.exec(`INSERT INTO resto_payments (settlement_id, bill_id, outlet_id, company_id, method, amount, actor_user_id, at)
        SELECT id, bill_id, outlet_id, company_id, 'QRIS', total, settled_by, settled_at FROM resto_settlements WHERE id > 100000`)
    })
    const range = 'from=2026-11-10&to=2026-11-11'
    const first = await api<OutletReport & { nextBefore: number | null }>(`${base(w.a)}/reports?${range}`, w.boss.cookie)
    expect(first.body.totals.billCount).toBe(1201)
    expect(first.body.bills).toHaveLength(500)
    const seen = [...first.body.bills]
    for (let before = first.body.nextBefore; before !== null;) {
      const page = await api<Pick<OutletReport, 'bills'> & { nextBefore: number | null }>(`${base(w.a)}/transactions?${range}&before=${before}`, w.boss.cookie)
      expect(page.status).toBe(200)
      seen.push(...page.body.bills)
      before = page.body.nextBefore
    }
    expect(new Set(seen.map(b => b.number)).size).toBe(1201)
    expect(seen).toHaveLength(1201)
    expect(seen.every(b => b.payments.length === 1 && b.payments[0].amount === 8000)).toBe(true)
    expect((await api(`${base(w.a)}/transactions?${range}&before=abc`, w.boss.cookie)).status).toBe(400)
    expect((await api(`${base(w.a)}/transactions?${range}`, w.staff.cashier.cookie)).status).toBe(403)
  })
})
