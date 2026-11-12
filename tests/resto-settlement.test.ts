import { describe, expect, it } from 'vitest'
import { settleBill } from '@/features/resto/settlement'
import { api, inMain, inStorage, rivalCompany } from './resto-helpers'
import { actions, addItem, audit, base, bill, co, getBill, key, make, setStatus, table, tea, world, type Bill, type World } from './resto-world'

type Receipt = {
  billNumber: string; serviceType: string; serviceMode: string; tableLabel: string | null; customerName: string; createdAt: string; settledAt: string; businessDate: string; cashierName: string
  outlet: { code: string; name: string; address: string; receiptHeader: string; receiptFooter: string; timezone: string }
  lines: { name: string; qty: number; unitPrice: number; modifiers: { name: string; price: number }[]; note: string; lineTotal: number }[]
  total: number; payments: { method: string; amount: number; reference: string | null }[]; cashTendered: number | null; cashChange: number | null
}
type Failure = { error?: string; current?: Record<string, unknown> }

const pay = (method: string, amount: number, reference?: string) => ({ method, amount, ...(reference === undefined ? {} : { reference }) })
const settle = (w: World, billId: number, body: Record<string, unknown>, cookie = w.staff.cashier.cookie, outletId = w.a) =>
  api<{ bill: Bill } & Failure>(`${base(outletId)}/bills/${billId}/settle`, cookie, 'POST', { key: key(), ...body })
const receipt = (w: World, billId: number, cookie = w.staff.cashier.cookie, outletId = w.a) => api<{ receipt: Receipt } & Failure>(`${base(outletId)}/bills/${billId}/receipt`, cookie)
const close = (w: World, billId: number, cookie = w.staff.cashier.cookie, outletId = w.a) => api<{ bill: Bill } & Failure>(`${base(outletId)}/bills/${billId}/close`, cookie, 'POST', {})
const release = (w: World, tableId: number, cookie = w.staff.waiter.cookie, outletId = w.a) => api<{ closed: { id: number; number: string }[]; error?: string; current?: { blockers: string[] } }>(`${base(outletId)}/tables/${tableId}/release`, cookie, 'POST', {})
const move = (w: World, itemId: number, from: string, to: string, cookie = w.boss.cookie) => api(`${base(w.a)}/items/${itemId}/status`, cookie, 'POST', { from, to })
const counts = () => inMain(sql => ({
  settlements: sql.exec('SELECT 1 FROM resto_settlements').toArray().length, payments: sql.exec('SELECT 1 FROM resto_payments').toArray().length,
  receipts: sql.exec('SELECT 1 FROM resto_receipts').toArray().length, paid: sql.exec("SELECT 1 FROM resto_bills WHERE status = 'PAID'").toArray().length,
}))
const NOTHING = { settlements: 0, payments: 0, receipts: 0, paid: 0 }

/** A bill with Es Teh + Boba (11000) and Nasi (15000): 26000 in total. */
async function order(w: World, extra: Record<string, unknown> = {}) {
  const b = await bill(w, extra)
  await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.boba] }))
  await addItem(w, b.id, { productId: w.rice, qty: 1 })
  return b
}

/** Sends the bill to the kitchen and walks every active line to DELIVERED. */
async function serve(w: World, billId: number) {
  await api(`${base(w.a)}/bills/${billId}/submit`, w.boss.cookie, 'POST', {})
  for (const item of (await getBill(w, billId)).items) {
    const path = ['SENT', 'IN_PREP', 'READY', 'DELIVERED']
    for (let i = path.indexOf(item.status); i >= 0 && i < path.length - 1; i++) {
      const result = await move(w, item.id, path[i], path[i + 1])
      if (result.status !== 200) throw new Error(`serve ${item.id} ${path[i]} -> ${path[i + 1]}: ${result.status}`)
    }
  }
}

describe('settling a bill', () => {
  it('records one settlement with its allocations, receipt, and audit, and marks the bill PAID with the server total (AC-08)', async () => {
    const w = await world()
    const b = await order(w)
    const result = await settle(w, b.id, { payments: [pay('CASH', 16000), pay('QRIS', 10000, 'QR-77')], cashTendered: 20000 })
    expect(result.status).toBe(201)
    const paid = result.body.bill
    expect(paid).toMatchObject({ id: b.id, status: 'PAID', total: 26000, closedAt: null })
    expect(paid.settlement).toMatchObject({ total: 26000, cashTendered: 20000, cashChange: 4000, settledByName: 'cashier', businessDate: b.businessDate })
    expect(paid.settlement!.payments).toEqual([{ method: 'CASH', amount: 16000, reference: null }, { method: 'QRIS', amount: 10000, reference: 'QR-77' }])
    expect(await counts()).toEqual({ settlements: 1, payments: 2, receipts: 1, paid: 1 })
    // Sales are the allocations (26000); the 4000 of change is not revenue.
    expect(await inMain(sql => sql.exec<{ n: number }>('SELECT SUM(amount) AS n FROM resto_payments').one().n)).toBe(26000)
    expect((await audit()).find(r => r.action === 'bill.settle')).toMatchObject({ entity: 'bill', entity_id: String(b.id), outlet_id: w.a, detail: `${b.number}: 26000` })
    expect(await inMain(sql => sql.exec('SELECT actor_user_id AS a FROM resto_payments').toArray().map(r => r.a))).toEqual([w.staff.cashier.id, w.staff.cashier.id])
  })

  it('takes the total from the lines that count, so canceled and voided lines are not charged and a client total is not accepted', async () => {
    const w = await world()
    const b = await order(w)
    await addItem(w, b.id, { productId: w.rice, qty: 2 })
    const extra = (await getBill(w, b.id)).items[2]
    await api(`${base(w.a)}/bills/${b.id}/items/${extra.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    expect((await settle(w, b.id, { payments: [pay('CASH', 56000)] })).status).toBe(409) // 26000 + 30000 would be the old total
    expect((await settle(w, b.id, { payments: [pay('CASH', 26000)], total: 1 })).status).toBe(400) // there is no total field
    const ok = await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    expect(ok.status).toBe(201)
    expect(ok.body.bill.settlement!.total).toBe(26000)
    expect(ok.body.bill.settlement!.cashChange).toBe(0)
    expect(ok.body.bill.settlement!.cashTendered).toBe(26000) // exact cash by default
  })

  it('rejects underpayment, overpayment, and malformed allocations without writing anything', async () => {
    const w = await world()
    const b = await order(w)
    const attempts: [string, Record<string, unknown>, number][] = [
      ['underpayment', { payments: [pay('CASH', 25999)] }, 409],
      ['over-allocation', { payments: [pay('CASH', 20000), pay('QRIS', 6001)] }, 409],
      ['no allocation for a positive total', { payments: [] }, 409],
      ['zero amount', { payments: [pay('CASH', 0), pay('QRIS', 26000)] }, 400],
      ['negative amount', { payments: [pay('CASH', -1000), pay('QRIS', 27000)] }, 400],
      ['fractional amount', { payments: [pay('CASH', 25999.5)] }, 400],
      ['amount as text', { payments: [{ method: 'CASH', amount: '26000' }] }, 400],
      ['amount beyond the cap', { payments: [pay('CASH', 10_000_000_001)] }, 400],
      ['unknown method', { payments: [pay('BITCOIN', 26000)] }, 400],
      ['lowercase method', { payments: [pay('cash', 26000)] }, 400],
      ['missing method', { payments: [{ amount: 26000 }] }, 400],
      ['payments not a list', { payments: pay('CASH', 26000) }, 400],
      ['no payments field', {}, 400],
      ['unknown field on a payment', { payments: [{ ...pay('CASH', 26000), fee: 1 }] }, 400],
      ['reference too long', { payments: [pay('QRIS', 26000, 'x'.repeat(101))] }, 400],
      ['too many allocations', { payments: Array.from({ length: 11 }, () => pay('CASH', 1)) }, 400],
      ['unknown top-level field', { payments: [pay('CASH', 26000)], discount: 1 }, 400],
      ['cash tendered below the cash allocation', { payments: [pay('CASH', 26000)], cashTendered: 25000 }, 400],
      ['cash tendered without a cash allocation', { payments: [pay('QRIS', 26000)], cashTendered: 30000 }, 400],
      ['negative cash tendered', { payments: [pay('CASH', 26000)], cashTendered: -1 }, 400],
      ['fractional cash tendered', { payments: [pay('CASH', 26000)], cashTendered: 26000.5 }, 400],
    ]
    for (const [label, body, expected] of attempts) expect([label, (await settle(w, b.id, body)).status]).toEqual([label, expected])
    expect((await api(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', { payments: [pay('CASH', 26000)] })).status).toBe(400) // no key
    expect((await api(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', { key: 'short', payments: [pay('CASH', 26000)] })).status).toBe(400)
    expect(await counts()).toEqual(NOTHING)
    expect((await getBill(w, b.id)).status).toBe('OPEN')
    const stale = await settle(w, b.id, { payments: [pay('CASH', 20000)] })
    expect(stale.body.current).toMatchObject({ total: 26000 }) // the screen can show the total it should have used
  })

  it('splits one total over several methods and keeps method totals apart from cash change', async () => {
    const w = await world()
    const b = await order(w)
    const result = await settle(w, b.id, { payments: [pay('CASH', 6000), pay('CASH', 4000), pay('DEBIT', 6000), pay('CREDIT', 5000), pay('TRANSFER', 3000, 'TRF-1'), pay('OTHER', 2000, 'voucher')], cashTendered: 50000 })
    expect(result.status).toBe(201)
    expect(result.body.bill.settlement).toMatchObject({ cashTendered: 50000, cashChange: 40000 })
    const byMethod = await inMain(sql => sql.exec<{ method: string; n: number }>('SELECT method, SUM(amount) AS n FROM resto_payments GROUP BY method ORDER BY method').toArray())
    expect(byMethod).toEqual([{ method: 'CASH', n: 10000 }, { method: 'CREDIT', n: 5000 }, { method: 'DEBIT', n: 6000 }, { method: 'OTHER', n: 2000 }, { method: 'TRANSFER', n: 3000 }])
  })

  it('settles a nonempty bill whose total is zero with no allocation and no revenue (AC-11)', async () => {
    const w = await world()
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { price: 0 })
    const b = await bill(w)
    await addItem(w, b.id, { productId: w.rice, qty: 2 })
    expect((await settle(w, b.id, { payments: [pay('CASH', 1)] })).status).toBe(409) // nothing to pay
    const result = await settle(w, b.id, { payments: [] })
    expect(result.status).toBe(201)
    expect(result.body.bill).toMatchObject({ status: 'PAID', total: 0 })
    expect(result.body.bill.settlement).toMatchObject({ total: 0, cashTendered: null, cashChange: null, payments: [] })
    expect(await counts()).toEqual({ settlements: 1, payments: 0, receipts: 1, paid: 1 })
    expect((await receipt(w, b.id)).body.receipt).toMatchObject({ total: 0, payments: [] })
  })

  it('refuses an empty bill, a canceled bill, an unknown bill, and a bill that is already paid', async () => {
    const w = await world()
    const empty = await bill(w)
    expect((await settle(w, empty.id, { payments: [] })).status).toBe(409)
    const lines = await bill(w)
    const item = (await addItem(w, lines.id, tea(w))).body.bill.items[0]
    await api(`${base(w.a)}/bills/${lines.id}/items/${item.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    expect((await settle(w, lines.id, { payments: [] })).status).toBe(409) // every line canceled: still empty
    const canceled = await order(w)
    await api(`${base(w.a)}/bills/${canceled.id}/cancel`, w.staff.cashier.cookie, 'POST', { reason: 'batal' })
    expect((await settle(w, canceled.id, { payments: [pay('CASH', 26000)] })).status).toBe(409)
    expect((await settle(w, 999999, { payments: [pay('CASH', 26000)] })).status).toBe(404)
    const b = await order(w)
    expect((await settle(w, b.id, { payments: [pay('CASH', 26000)] })).status).toBe(201)
    const again = await settle(w, b.id, { payments: [pay('CASH', 26000)] }) // another key: another attempt, not a retry
    expect(again.status).toBe(409)
    expect(again.body.current).toMatchObject({ status: 'PAID' })
    expect(await counts()).toEqual({ settlements: 1, payments: 1, receipts: 1, paid: 1 })
  })

  it('is for cashier-level roles of the outlet only', async () => {
    const w = await world()
    const b = await order(w)
    const body = { payments: [pay('CASH', 26000)] }
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await settle(w, b.id, body, who.cookie)).status).toBe(403)
    expect((await settle(w, b.id, body, w.boss.cookie, w.b)).status).toBe(404)
    expect((await settle(w, b.id, body, w.admin)).status).toBe(404)
    const rival = await rivalCompany(w.admin)
    expect((await settle(w, b.id, body, rival.cookie)).status).toBe(404)
    expect(await counts()).toEqual(NOTHING)
    expect((await settle(w, b.id, body, w.staff.supervisor.cookie)).status).toBe(201)
  })

  it('freezes the bill: no new lines, edits, cancellation, or table change, and ordering again needs a new bill', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const b = await order(w, { tableId: t1.id })
    const first = (await getBill(w, b.id)).items[0]
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    expect((await addItem(w, b.id, { productId: w.rice, qty: 1 })).status).toBe(409)
    expect((await api(`${base(w.a)}/bills/${b.id}/items/${first.id}`, w.staff.cashier.cookie, 'PUT', { qty: 5 })).status).toBe(409)
    expect((await api(`${base(w.a)}/bills/${b.id}/items/${first.id}/cancel`, w.staff.cashier.cookie, 'POST', {})).status).toBe(409)
    expect((await api(`${base(w.a)}/bills/${b.id}`, w.staff.cashier.cookie, 'PUT', { tableId: null })).status).toBe(409)
    expect((await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.cashier.cookie, 'POST', { reason: 'x' })).status).toBe(409)
    const after = await getBill(w, b.id)
    expect(after).toMatchObject({ total: 26000, tableId: t1.id, itemCount: 2 })
    const next = await bill(w, { tableId: t1.id }) // a new bill at the same table is fine
    expect((await addItem(w, next.id, { productId: w.rice, qty: 1 })).status).toBe(201)
  })

  it('stores the outlet-local business date of the settlement', async () => {
    const w = await world()
    await api(co(w, `outlets/${w.a}`), w.boss.cookie, 'PUT', { timezone: 'Asia/Makassar' })
    const b = await order(w)
    const at = new Date('2026-11-12T16:30:00Z') // 00:30 on the 13th in Makassar (UTC+8), 23:30 on the 12th in Jakarta
    const result = await inStorage(storage => settleBill(storage, w.staff.cashier.id, w.a, b.id, { key: key(), payments: [pay('CASH', 26000)] }, at))
    expect(result).toHaveProperty('bill')
    expect(await inMain(sql => sql.exec<{ business_date: string; settled_at: string }>('SELECT business_date, settled_at FROM resto_settlements').one())).toEqual({ business_date: '2026-11-13', settled_at: at.toISOString() })
  })
})

describe('retried and concurrent settlement (AC-09)', () => {
  it('is idempotent per operation key: the retry returns the original with 200, another request with the key conflicts', async () => {
    const w = await world()
    const b = await order(w)
    const body = { key: 'settle-key-0001', payments: [pay('CASH', 16000), pay('QRIS', 10000)], cashTendered: 20000 }
    const first = await api<{ bill: Bill }>(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', body)
    const retry = await api<{ bill: Bill }>(`${base(w.a)}/bills/${b.id}/settle`, w.staff.supervisor.cookie, 'POST', body)
    expect([first.status, retry.status]).toEqual([201, 200])
    expect(retry.body.bill.settlement).toEqual(first.body.bill.settlement)
    expect(await counts()).toEqual({ settlements: 1, payments: 2, receipts: 1, paid: 1 })
    for (const other of [{ payments: [pay('CASH', 26000)] }, { payments: [pay('CASH', 16000), pay('QRIS', 10000)], cashTendered: 30000 }, { payments: [pay('QRIS', 10000), pay('CASH', 16000)], cashTendered: 20000 }]) {
      expect((await api(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', { key: body.key, ...other })).status).toBe(409)
    }
    const other = await order(w)
    expect((await api(`${base(w.a)}/bills/${other.id}/settle`, w.staff.cashier.cookie, 'POST', { key: body.key, payments: [pay('CASH', 26000)] })).status).toBe(409) // key of another bill
    expect(await counts()).toEqual({ settlements: 1, payments: 2, receipts: 1, paid: 1 })
  })

  it('records one sale and one receipt when two devices settle the same bill together, with or without the same key', async () => {
    const w = await world()
    const same = await order(w)
    const shared = { key: 'settle-shared-01', payments: [pay('CASH', 26000)] }
    const results = await Promise.all([w.staff.cashier, w.staff.supervisor, w.boss].map(who => api(`${base(w.a)}/bills/${same.id}/settle`, who.cookie, 'POST', shared)))
    expect(results.map(r => r.status).sort()).toEqual([200, 200, 201])
    const different = await order(w)
    const racing = await Promise.all([w.staff.cashier, w.staff.supervisor, w.boss].map(who => settle(w, different.id, { payments: [pay('QRIS', 26000)] }, who.cookie)))
    expect(racing.map(r => r.status).sort()).toEqual([201, 409, 409])
    expect(await counts()).toEqual({ settlements: 2, payments: 2, receipts: 2, paid: 2 })
    expect(await inMain(sql => sql.exec<{ n: number }>('SELECT SUM(amount) AS n FROM resto_payments').one().n)).toBe(52000)
  })

  it('leaves no allocation, receipt, or paid state when any part of the transaction fails', async () => {
    const w = await world()
    const b = await order(w)
    await inMain(sql => { sql.exec("CREATE TRIGGER resto_test_fail BEFORE INSERT ON resto_receipts BEGIN SELECT RAISE(ABORT, 'receipt failed'); END") })
    await expect(inStorage(storage => settleBill(storage, w.staff.cashier.id, w.a, b.id, { key: key(), payments: [pay('CASH', 16000), pay('QRIS', 10000)] }))).rejects.toThrow()
    expect(await counts()).toEqual(NOTHING)
    expect(await inMain(sql => sql.exec("SELECT 1 FROM resto_operations WHERE kind = 'bill.settle'").toArray().length)).toBe(0)
    expect(await actions()).not.toContain('bill.settle')
    expect((await getBill(w, b.id)).status).toBe('OPEN')
    await inMain(sql => { sql.exec('DROP TRIGGER resto_test_fail') })
    expect((await settle(w, b.id, { payments: [pay('CASH', 26000)] })).status).toBe(201) // and the bill can still be paid
  })
})

describe('the receipt (AC-12)', () => {
  it('is stored at settlement with the outlet identity, price snapshots, allocations, and cash change', async () => {
    const w = await world()
    await api(`${base(w.a)}/receipt`, w.boss.cookie, 'PUT', { header: 'Cabang Malang\nJl. Merdeka 1', footer: 'Terima kasih' })
    await api(co(w, `outlets/${w.a}`), w.boss.cookie, 'PUT', { address: 'Jl. Merdeka 1' })
    const t1 = await table(w, 'T1')
    const b = await order(w, { tableId: t1.id, customerName: 'Budi' })
    await settle(w, b.id, { payments: [pay('CASH', 16000), pay('QRIS', 10000, 'QR-1')], cashTendered: 20000 })
    const result = await receipt(w, b.id)
    expect(result.status).toBe(200)
    expect(result.body.receipt).toMatchObject({
      billNumber: b.number, serviceType: 'DINE_IN', serviceMode: 'POSTPAID', tableLabel: 'T1', customerName: 'Budi', cashierName: 'cashier', businessDate: b.businessDate,
      outlet: { code: 'AAA', name: 'Outlet A', address: 'Jl. Merdeka 1', receiptHeader: 'Cabang Malang\nJl. Merdeka 1', receiptFooter: 'Terima kasih', timezone: 'Asia/Jakarta' },
      total: 26000, cashTendered: 20000, cashChange: 4000,
      payments: [{ method: 'CASH', amount: 16000, reference: null }, { method: 'QRIS', amount: 10000, reference: 'QR-1' }],
    })
    expect(result.body.receipt.lines).toEqual([
      { name: 'Es Teh', qty: 1, unitPrice: 8000, modifiers: [{ name: 'Gula', price: 0 }, { name: 'Boba', price: 3000 }], note: '', lineTotal: 11000 },
      { name: 'Nasi', qty: 1, unitPrice: 15000, modifiers: [], note: '', lineTotal: 15000 },
    ])
  })

  it('is the same on every reprint, whatever changes later, and a reprint adds no revenue', async () => {
    const w = await world()
    const b = await order(w)
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    const original = (await receipt(w, b.id)).body.receipt
    await api(`${base(w.a)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { price: 99000 })
    await api(`${base(w.a)}/modifiers/${w.boba}`, w.boss.cookie, 'PUT', { price: 9000 })
    await api(co(w, `products/${w.tea}`), w.boss.cookie, 'PUT', { name: 'Teh Baru' })
    await api(`${base(w.a)}/receipt`, w.boss.cookie, 'PUT', { header: 'Header baru', footer: 'Footer baru' })
    await api(co(w, `outlets/${w.a}`), w.boss.cookie, 'PUT', { name: 'Nama Baru' })
    await setStatus('resto_bills', b.id, 'PAID')
    const before = await counts()
    for (const who of [w.staff.cashier, w.staff.supervisor, w.boss, w.staff.cashier]) expect((await receipt(w, b.id, who.cookie)).body.receipt).toEqual(original)
    expect(await counts()).toEqual(before)
    expect(original.outlet.name).toBe('Outlet A')
    expect(original.lines[0].name).toBe('Es Teh')
  })

  it('exists only for a settled bill of this outlet, for cashier-level roles', async () => {
    const w = await world()
    const open = await order(w)
    expect((await receipt(w, open.id)).status).toBe(404)
    const b = await order(w)
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await receipt(w, b.id, who.cookie)).status).toBe(403)
    expect((await receipt(w, b.id, w.boss.cookie, w.b)).status).toBe(404)
    expect((await receipt(w, b.id, w.admin)).status).toBe(404)
    const rival = await rivalCompany(w.admin)
    expect((await receipt(w, b.id, rival.cookie)).status).toBe(404)
    expect((await receipt(w, 999999)).status).toBe(404)
  })

  it('lets the payment succeed on its own: the receipt is committed with it, so a failed print needs only a reprint', async () => {
    const w = await world()
    const b = await order(w)
    expect((await settle(w, b.id, { payments: [pay('CASH', 26000)] })).status).toBe(201)
    expect((await receipt(w, b.id)).status).toBe(200) // nothing about printing happened on the server
    expect((await counts()).payments).toBe(1)
  })
})

describe('paid voids keep the sale (AC-16)', () => {
  it('lets a supervisor void a sent prepaid line after settlement without touching the total, payments, or receipt, and the bill can then close', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const b = await order(w, { serviceMode: 'PREPAID', tableId: t1.id })
    expect((await api(`${base(w.a)}/bills/${b.id}/submit`, w.staff.cashier.cookie, 'POST', {})).status).toBe(409) // not settled yet
    await settle(w, b.id, { payments: [pay('CASH', 16000), pay('QRIS', 10000)] })
    const receiptBefore = (await receipt(w, b.id)).body.receipt
    const settlementBefore = (await getBill(w, b.id)).settlement
    expect((await api(`${base(w.a)}/bills/${b.id}/submit`, w.staff.cashier.cookie, 'POST', {})).status).toBe(200)
    const [teh, nasi] = (await getBill(w, b.id)).items
    expect(teh.status).toBe('SENT')
    expect((await api(`${base(w.a)}/items/${teh.id}/status`, w.staff.cashier.cookie, 'POST', { from: 'SENT', to: 'VOID', reason: 'es habis' })).status).toBe(403)
    expect((await api(`${base(w.a)}/items/${teh.id}/status`, w.staff.supervisor.cookie, 'POST', { from: 'SENT', to: 'VOID', reason: 'es habis' })).status).toBe(200)
    const after = await getBill(w, b.id)
    expect(after).toMatchObject({ status: 'PAID', total: 26000 }) // the settled total, not the 15000 the remaining lines add up to
    expect(after.settlement).toEqual(settlementBefore)
    expect((await receipt(w, b.id)).body.receipt).toEqual(receiptBefore)
    expect(await counts()).toEqual({ settlements: 1, payments: 2, receipts: 1, paid: 1 })
    expect(await actions()).toContain('item.void_paid')
    expect(await inMain(sql => sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_item_events WHERE to_status = 'VOID' AND settled = 1").one().n)).toBe(1)
    // The table stays taken until the bill is closed; the remaining line is delivered, then it closes.
    expect((await close(w, b.id)).status).toBe(409)
    await move(w, nasi.id, 'READY', 'DELIVERED')
    expect((await close(w, b.id)).status).toBe(200)
    expect((await getBill(w, b.id)).total).toBe(26000)
  })
})

describe('closing a bill', () => {
  it('needs a settled bill with every counted line delivered, records actor and time, and never delivers anything itself', async () => {
    const w = await world()
    const b = await order(w)
    expect((await close(w, b.id)).status).toBe(409) // not settled
    await serve(w, b.id)
    expect((await close(w, b.id)).body.current).toMatchObject({ status: 'OPEN' })
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    const result = await close(w, b.id, w.staff.supervisor.cookie)
    expect(result.status).toBe(200)
    expect(result.body.bill).toMatchObject({ status: 'PAID', total: 26000 })
    expect(result.body.bill.closedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(await inMain(sql => sql.exec<{ closed_by: number }>('SELECT closed_by FROM resto_bills WHERE id = ?', b.id).one().closed_by)).toBe(w.staff.supervisor.id)
    expect((await audit()).find(r => r.action === 'bill.close')).toMatchObject({ entity: 'bill', entity_id: String(b.id), outlet_id: w.a })
    expect((await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)).body.bills).toEqual([])
  })

  it('refuses while a counted line is not delivered, and ignores canceled and voided lines', async () => {
    const w = await world()
    const b = await order(w)
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    const result = await close(w, b.id)
    expect(result.status).toBe(409)
    expect(result.body.current).toMatchObject({ status: 'PAID', undelivered: 2 })
    expect((await getBill(w, b.id)).closedAt).toBeNull()
    await api(`${base(w.a)}/bills/${b.id}/submit`, w.boss.cookie, 'POST', {})
    const [teh, nasi] = (await getBill(w, b.id)).items
    await move(w, nasi.id, 'READY', 'DELIVERED')
    expect((await close(w, b.id)).status).toBe(409) // the tea is still in the kitchen
    expect((await api(`${base(w.a)}/items/${teh.id}/status`, w.staff.supervisor.cookie, 'POST', { from: 'SENT', to: 'VOID', reason: 'habis' })).status).toBe(200)
    expect((await close(w, b.id)).status).toBe(200)
  })

  it('applies once: a retry or a second device gets a 409 with the current state', async () => {
    const w = await world()
    const b = await order(w)
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    await serve(w, b.id)
    const results = await Promise.all([close(w, b.id), close(w, b.id, w.staff.supervisor.cookie), close(w, b.id, w.boss.cookie)])
    expect(results.map(r => r.status).sort()).toEqual([200, 409, 409])
    expect(results.find(r => r.status === 409)!.body.current).toMatchObject({ status: 'PAID', closed: true })
    expect((await audit()).filter(r => r.action === 'bill.close')).toHaveLength(1)
  })

  it('is for cashier-level roles, the waiter only through table release, and stays inside the outlet', async () => {
    const w = await world()
    const b = await order(w)
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    await serve(w, b.id)
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await close(w, b.id, who.cookie)).status).toBe(403)
    expect((await close(w, b.id, w.boss.cookie, w.b)).status).toBe(404)
    expect((await close(w, b.id, w.admin)).status).toBe(404)
    expect((await close(w, 999999)).status).toBe(404)
    expect((await api(`${base(w.a)}/bills/${b.id}/close`, w.staff.cashier.cookie, 'POST', { extra: 1 })).status).toBe(400)
    expect((await getBill(w, b.id)).closedAt).toBeNull()
  })

  it('closes a takeaway bill without a table once it is settled and delivered', async () => {
    const w = await world()
    const b = await order(w, { serviceType: 'TAKEAWAY', serviceMode: 'PREPAID' })
    await settle(w, b.id, { payments: [pay('QRIS', 26000)] })
    expect((await close(w, b.id)).status).toBe(409) // settling delivers nothing
    await serve(w, b.id)
    expect((await close(w, b.id)).status).toBe(200)
  })
})

describe('releasing a table (AC-06)', () => {
  it('fails atomically while any bill at the table is unpaid or undelivered, and says what remains', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const done = await order(w, { tableId: t1.id })
    const other = await order(w, { tableId: t1.id })
    await settle(w, done.id, { payments: [pay('CASH', 26000)] })
    await serve(w, done.id)
    const refused = await release(w, t1.id)
    expect(refused.status).toBe(409)
    expect(refused.body.current!.blockers).toEqual([`${other.number}: belum dibayar`])
    await settle(w, other.id, { payments: [pay('CASH', 26000)] })
    await api(`${base(w.a)}/bills/${other.id}/submit`, w.boss.cookie, 'POST', {})
    const second = await release(w, t1.id)
    expect(second.status).toBe(409)
    expect(second.body.current!.blockers).toEqual([`${other.number}: 2 item belum diantar`]) // the rice is ready but not carried, the tea is still being made
    expect((await getBill(w, done.id)).closedAt).toBeNull() // nothing was closed, not even the bill that was ready
    expect((await getBill(w, other.id)).closedAt).toBeNull()
    expect(await actions()).not.toContain('table.release')
  })

  it('lets a waiter close every eligible bill at once, recording the waiter, and frees the table', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const a = await order(w, { tableId: t1.id })
    const b = await order(w, { tableId: t1.id, serviceMode: 'PREPAID' })
    const elsewhere = await order(w, {})
    await settle(w, a.id, { payments: [pay('CASH', 26000)] })
    await settle(w, b.id, { payments: [pay('QRIS', 26000)] })
    await serve(w, a.id)
    await serve(w, b.id)
    const result = await release(w, t1.id)
    expect(result.status).toBe(200)
    expect(result.body.closed.map(x => x.number).sort()).toEqual([a.number, b.number].sort())
    for (const id of [a.id, b.id]) {
      expect((await getBill(w, id)).closedAt).not.toBeNull()
      expect(await inMain(sql => sql.exec<{ closed_by: number }>('SELECT closed_by FROM resto_bills WHERE id = ?', id).one().closed_by)).toBe(w.staff.waiter.id)
    }
    expect((await getBill(w, elsewhere.id)).closedAt).toBeNull() // another table is untouched
    const log = (await audit()).filter(r => r.action === 'table.release')
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ entity: 'table', entity_id: String(t1.id), outlet_id: w.a })
    expect((await audit()).filter(r => r.action === 'bill.close')).toHaveLength(2)
    const board = await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)
    expect(board.body.bills.filter(x => x.tableId === t1.id)).toEqual([])
    expect((await release(w, t1.id)).status).toBe(409) // already free
  })

  it('keeps a prepaid table occupied through preparation and delivery, and several bills share it until all are closed', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const prepaid = await order(w, { tableId: t1.id, serviceMode: 'PREPAID' })
    const second = await bill(w, { tableId: t1.id })
    await settle(w, prepaid.id, { payments: [pay('CASH', 26000)] })
    const occupied = async () => (await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)).body.bills.filter(x => x.tableId === t1.id).map(x => x.id).sort()
    expect(await occupied()).toEqual([prepaid.id, second.id].sort())
    await serve(w, prepaid.id)
    await close(w, prepaid.id)
    expect(await occupied()).toEqual([second.id]) // one bill closed, the table is still taken
    expect((await release(w, t1.id)).status).toBe(409) // the second bill is empty and unpaid
    await api(`${base(w.a)}/bills/${second.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    expect(await occupied()).toEqual([])
  })

  it('is for waiters and cashier-level roles of the outlet; the table must belong to it', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const tb = await table(w, 'TB', w.b)
    const b = await order(w, { tableId: t1.id })
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    await serve(w, b.id)
    expect((await release(w, t1.id, w.staff.kitchen.cookie)).status).toBe(403)
    expect((await release(w, tb.id)).status).toBe(404) // a table of outlet B, asked at outlet A
    expect((await release(w, t1.id, w.boss.cookie, w.b)).status).toBe(404)
    expect((await release(w, 999999)).status).toBe(404)
    expect((await release(w, t1.id, w.admin)).status).toBe(404)
    expect((await getBill(w, b.id)).closedAt).toBeNull()
    expect((await release(w, t1.id, w.staff.cashier.cookie)).status).toBe(200)
  })

  it('lists the occupied tables with what blocks each, for waiters and cashier-level roles', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    await table(w, 'T2')
    const b = await order(w, { tableId: t1.id, customerName: 'Budi' })
    const list = () => api<{ tables: { id: number; label: string; canRelease: boolean; blockers: string[]; bills: { id: number; number: string; status: string; customerName: string }[] }[] }>(`${base(w.a)}/tables/occupied`, w.staff.waiter.cookie)
    const first = await list()
    expect(first.status).toBe(200)
    expect(first.body.tables).toEqual([{ id: t1.id, label: 'T1', area: '', canRelease: false, blockers: [`${b.number}: belum dibayar`], bills: [{ id: b.id, number: b.number, status: 'OPEN', serviceType: 'DINE_IN', customerName: 'Budi' }] }])
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    await serve(w, b.id)
    expect((await list()).body.tables[0]).toMatchObject({ canRelease: true, blockers: [] })
    expect((await api(`${base(w.a)}/tables/occupied`, w.staff.kitchen.cookie)).status).toBe(403)
    expect((await api(`${base(w.b)}/tables/occupied`, w.staff.waiter.cookie)).status).toBe(404)
    expect(JSON.stringify(first.body)).not.toMatch(/price|total/i)
  })
})

describe('the whole postpaid dine-in run (AC-05)', () => {
  it('goes order, kitchen, ready, delivery, settlement, closure with each action once, by the right actor, freeing the table only at closure', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const b = await order(w, { tableId: t1.id })
    const other = await bill(w, { tableId: t1.id })
    await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [w.bar] })
    await api(`${base(w.a)}/bills/${b.id}/submit`, w.staff.cashier.cookie, 'POST', {})
    const [teh, nasi] = (await getBill(w, b.id)).items
    await api(`${base(w.a)}/items/${teh.id}/status`, w.staff.kitchen.cookie, 'POST', { from: 'SENT', to: 'IN_PREP' })
    await api(`${base(w.a)}/items/${teh.id}/status`, w.staff.kitchen.cookie, 'POST', { from: 'IN_PREP', to: 'READY' })
    await api(`${base(w.a)}/items/${teh.id}/status`, w.staff.waiter.cookie, 'POST', { from: 'READY', to: 'DELIVERED' })
    await api(`${base(w.a)}/items/${nasi.id}/status`, w.staff.waiter.cookie, 'POST', { from: 'READY', to: 'DELIVERED' })
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    await close(w, b.id)
    const log = await inMain(sql => sql.exec<{ item_id: number; to_status: string; actor_user_id: number }>('SELECT item_id, to_status, actor_user_id FROM resto_item_events ORDER BY id').toArray())
    expect(log.filter(e => e.item_id === teh.id).map(e => [e.to_status, e.actor_user_id])).toEqual([['SENT', w.staff.cashier.id], ['IN_PREP', w.staff.kitchen.id], ['READY', w.staff.kitchen.id], ['DELIVERED', w.staff.waiter.id]])
    expect((await actions()).filter(a => a === 'bill.settle' || a === 'bill.close')).toEqual(['bill.settle', 'bill.close'])
    const board = (await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)).body.bills
    expect(board.map(x => x.id)).toEqual([other.id]) // the table is still taken by the other bill
    await api(`${base(w.a)}/bills/${other.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    expect((await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)).body.bills).toEqual([])
  })
})

describe('integrity in the database', () => {
  it('keeps settlements, payments, and receipts append-only, one settlement per bill, and amounts positive', async () => {
    const w = await world()
    const b = await order(w)
    await settle(w, b.id, { payments: [pay('CASH', 26000)] })
    const other = await order(w)
    await inMain(sql => {
      for (const table of ['resto_settlements', 'resto_payments', 'resto_receipts']) {
        expect(() => sql.exec(`UPDATE ${table} SET id = id + 100`)).toThrow()
        expect(() => sql.exec(`DELETE FROM ${table}`)).toThrow()
      }
      const settlement = sql.exec<{ id: number }>('SELECT id FROM resto_settlements').one().id
      expect(() => sql.exec("INSERT INTO resto_settlements (bill_id, outlet_id, company_id, business_date, total, settled_by, settled_at) SELECT bill_id, outlet_id, company_id, business_date, total, settled_by, settled_at FROM resto_settlements")).toThrow() // one per bill
      const row = (method: string, amount: number) => sql.exec('INSERT INTO resto_payments (settlement_id, bill_id, outlet_id, company_id, method, amount, actor_user_id, at) SELECT id, bill_id, outlet_id, company_id, ?, ?, settled_by, settled_at FROM resto_settlements WHERE id = ?', method, amount, settlement)
      expect(() => row('CASH', 0)).toThrow()
      expect(() => row('CASH', -5)).toThrow()
      expect(() => row('CASH', 1.5)).toThrow()
      expect(() => row('GOLD', 5)).toThrow()
      expect(sql.exec('SELECT 1 FROM resto_payments').toArray()).toHaveLength(1)
    })
    // A settlement cannot point at a bill of another outlet, nor a payment at another settlement's outlet.
    await expect(inMain(sql => { sql.exec("INSERT INTO resto_settlements (bill_id, outlet_id, company_id, business_date, total, settled_by, settled_at) VALUES (?, ?, ?, '2026-11-12', 1, 1, 'x')", other.id, w.b, w.companyId) })).rejects.toThrow()
  })
})
