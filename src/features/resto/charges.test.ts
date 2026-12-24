import { describe, expect, it } from 'vitest'
import { computeCharges, overLimit } from '@/features/resto/charges'
import { api } from './test-helpers'
import { addItem, audit, base, bill, getBill, key, tea, world, type World } from './test-world'

const OFF = { serviceBps: 0, taxBps: 0, rounding: 0 as const }
const RATES = { serviceBps: 500, taxBps: 1000, rounding: 100 as const }

describe('computing the total', () => {
  it('is the subtotal when nothing is set', () => {
    expect(computeCharges(26000, 'DINE_IN', OFF, null)).toEqual({ subtotal: 26000, discount: 0, service: 0, tax: 0, rounding: 0, total: 26000 })
  })

  it('takes the discount first, then service (dine-in only), then tax on both, then rounds', () => {
    // 26000 - 10% = 23400; service 5% = 1170; tax 10% of 24570 = 2457; 27027 rounds to 27000.
    expect(computeCharges(26000, 'DINE_IN', RATES, { kind: 'PERCENT', value: 10 })).toEqual({ subtotal: 26000, discount: 2600, service: 1170, tax: 2457, rounding: -27, total: 27000 })
    expect(computeCharges(26000, 'TAKEAWAY', RATES, { kind: 'PERCENT', value: 10 })).toEqual({ subtotal: 26000, discount: 2600, service: 0, tax: 2340, rounding: -40, total: 25700 })
  })

  it('never discounts past the subtotal, rounds halves up, and never rounds money away to nothing', () => {
    expect(computeCharges(5000, 'DINE_IN', RATES, { kind: 'AMOUNT', value: 9000 })).toEqual({ subtotal: 5000, discount: 5000, service: 0, tax: 0, rounding: 0, total: 0 })
    expect(computeCharges(10250, 'TAKEAWAY', { ...OFF, rounding: 500 }, null)).toMatchObject({ rounding: 250, total: 10500 })
    expect(computeCharges(200, 'TAKEAWAY', { ...OFF, rounding: 500 }, null)).toMatchObject({ rounding: 0, total: 200 })
    expect(computeCharges(1010, 'TAKEAWAY', { ...OFF, taxBps: 50 }, null)).toMatchObject({ tax: 5, total: 1015 })
  })

  it('compares a cashier discount with the limit, in percent or as a share of the subtotal', () => {
    expect(overLimit(20000, { kind: 'PERCENT', value: 10 }, 10)).toBe(false)
    expect(overLimit(20000, { kind: 'PERCENT', value: 11 }, 10)).toBe(true)
    expect(overLimit(20000, { kind: 'AMOUNT', value: 2000 }, 10)).toBe(false)
    expect(overLimit(20000, { kind: 'AMOUNT', value: 2001 }, 10)).toBe(true)
    expect(overLimit(1000, { kind: 'AMOUNT', value: 2000 }, 10)).toBe(true)
  })
})

const settings = (w: World, body: Record<string, unknown>, cookie = w.boss.cookie, outletId = w.a) =>
  api<{ outlet: { charges: Record<string, number> }; error?: string }>(`${base(outletId)}/charges`, cookie, 'PUT', body)
const discount = (w: World, billId: number, body: unknown, cookie = w.staff.cashier.cookie) =>
  api<{ bill: any; error?: string }>(`${base(w.a)}/bills/${billId}/discount`, cookie, body === null ? 'DELETE' : 'PUT', body ?? {})
const settle = (w: World, billId: number, amount: number) =>
  api<{ bill: any; error?: string; current?: { total: number } }>(`${base(w.a)}/bills/${billId}/settle`, w.staff.cashier.cookie, 'POST', { key: key(), payments: amount ? [{ method: 'CASH', amount }] : [] })

/** A dine-in bill with Es Teh + Boba (11000) and Nasi (15000): 26000. */
async function order(w: World, extra: Record<string, unknown> = {}) {
  const b = await bill(w, extra)
  await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.boba] }))
  await addItem(w, b.id, { productId: w.rice, qty: 1 })
  return b
}

describe('outlet charges', () => {
  it('start off, so an outlet that changes nothing sells as before', async () => {
    const w = await world()
    const b = await order(w)
    const view = await getBill(w, b.id) as any
    expect(view).toMatchObject({ total: 26000, discount: null, charges: { subtotal: 26000, service: 0, tax: 0, rounding: 0, total: 26000 } })
    expect((await settle(w, b.id, 26000)).status).toBe(201)
  })

  it('are set by a supervisor or company admin, within bounds, and audited', async () => {
    const w = await world()
    expect((await settings(w, { taxBps: 1000 }, w.staff.cashier.cookie)).status).toBe(403)
    for (const body of [{}, { taxBps: -1 }, { taxBps: 10001 }, { serviceBps: 1.5 }, { rounding: 250 }, { cashierDiscountPct: 101 }, { other: 1 }]) {
      expect([body, (await settings(w, body)).status]).toEqual([body, 400])
    }
    const set = await settings(w, { serviceBps: 500, taxBps: 1000, rounding: 100, cashierDiscountPct: 10 }, w.staff.supervisor.cookie)
    expect(set.status).toBe(200)
    expect(set.body.outlet.charges).toEqual({ serviceBps: 500, taxBps: 1000, rounding: 100, cashierDiscountPct: 10 })
    expect((await audit()).find(r => r.action === 'outlet.charges')).toBeTruthy()
  })

  it('show on open bills, are fixed at settlement, and appear on the receipt and the report (AC-27)', async () => {
    const w = await world()
    await settings(w, { serviceBps: 500, taxBps: 1000, rounding: 100 })
    const b = await order(w)
    // 26000; service 1300; tax 2730; 30030 rounds to 30000.
    const charges = { subtotal: 26000, discount: 0, service: 1300, tax: 2730, rounding: -30, total: 30000 }
    expect(await getBill(w, b.id)).toMatchObject({ total: 30000, charges })
    const list = await api<{ bills: { id: number; total: number }[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)
    expect(list.body.bills.find(x => x.id === b.id)!.total).toBe(30000)

    const stale = await settle(w, b.id, 26000)
    expect(stale.status).toBe(409)
    expect(stale.body.current).toMatchObject({ total: 30000 })
    expect((await settle(w, b.id, 30000)).status).toBe(201)

    await settings(w, { serviceBps: 0, taxBps: 0, rounding: 0 })
    expect(await getBill(w, b.id)).toMatchObject({ total: 30000, charges, settlement: { total: 30000 } })
    const receipt = await api<{ receipt: any }>(`${base(w.a)}/bills/${b.id}/receipt`, w.staff.cashier.cookie)
    expect(receipt.body.receipt).toMatchObject({ total: 30000, charges, rates: { serviceBps: 500, taxBps: 1000 } })
    const day = b.businessDate
    const report = await api<{ totals: any; bills: any[] }>(`${base(w.a)}/reports?from=${day}&to=${day}`, w.boss.cookie)
    expect(report.body.totals).toMatchObject({ sales: 30000, discount: 0, service: 1300, tax: 2730, rounding: -30 })
    expect(report.body.bills[0]).toMatchObject({ total: 30000, charges })
  })

  it('leave service off a takeaway bill', async () => {
    const w = await world()
    await settings(w, { serviceBps: 500, taxBps: 1000 })
    const b = await order(w, { serviceType: 'TAKEAWAY', tableId: null })
    expect(await getBill(w, b.id)).toMatchObject({ total: 28600, charges: { service: 0, tax: 2600 } })
  })
})

describe('a bill discount (AC-28)', () => {
  it('needs a reason and a bill that is open, and can be removed', async () => {
    const w = await world()
    const b = await order(w)
    for (const body of [{ kind: 'PERCENT', value: 10 }, { kind: 'PERCENT', value: 0, reason: 'x' }, { kind: 'PERCENT', value: 101, reason: 'x' }, { kind: 'AMOUNT', value: 1.5, reason: 'x' }, { kind: 'FREE', value: 1, reason: 'x' }, { kind: 'PERCENT', value: 10, reason: '  ' }]) {
      expect([body, (await discount(w, b.id, body, w.boss.cookie)).status]).toEqual([body, 400])
    }
    const set = await discount(w, b.id, { kind: 'AMOUNT', value: 6000, reason: 'kupon pemilik' }, w.staff.supervisor.cookie)
    expect(set.status).toBe(200)
    expect(set.body.bill).toMatchObject({ total: 20000, discount: { kind: 'AMOUNT', value: 6000, reason: 'kupon pemilik' }, charges: { subtotal: 26000, discount: 6000 } })
    expect((await audit()).find(r => r.action === 'bill.discount')).toMatchObject({ entity_id: String(b.id), reason: 'kupon pemilik' })
    const removed = await discount(w, b.id, null)
    expect(removed.status).toBe(200)
    expect(removed.body.bill).toMatchObject({ total: 26000, discount: null })
    expect((await audit()).find(r => r.action === 'bill.discount_remove')).toBeTruthy()
    expect((await settle(w, b.id, 26000)).status).toBe(201)
    expect((await discount(w, b.id, { kind: 'PERCENT', value: 10, reason: 'x' }, w.boss.cookie)).status).toBe(409)
    expect((await discount(w, b.id, null)).status).toBe(409)
  })

  it('is limited for a cashier, also after lines are removed', async () => {
    const w = await world()
    const b = await order(w)
    expect((await discount(w, b.id, { kind: 'PERCENT', value: 1, reason: 'x' })).status).toBe(403)
    await settings(w, { cashierDiscountPct: 10 })
    expect((await discount(w, b.id, { kind: 'PERCENT', value: 11, reason: 'x' })).status).toBe(403)
    expect((await discount(w, b.id, { kind: 'AMOUNT', value: 2601, reason: 'x' })).status).toBe(403)
    expect((await discount(w, b.id, { kind: 'AMOUNT', value: 2600, reason: 'x' })).status).toBe(200)
    // The nasi goes: 2600 is now 24% of what is left.
    const rice = (await getBill(w, b.id)).items[1]
    await api(`${base(w.a)}/bills/${b.id}/items/${rice.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    const refused = await settle(w, b.id, 8400)
    expect(refused.status).toBe(409)
    expect(refused.body.error).toContain('Diskon')
    expect((await discount(w, b.id, { kind: 'AMOUNT', value: 2600, reason: 'x' }, w.staff.supervisor.cookie)).status).toBe(200)
    expect((await settle(w, b.id, 8400)).status).toBe(201)
  })

  it('blocks a split until it is removed', async () => {
    const w = await world()
    const b = await order(w)
    await discount(w, b.id, { kind: 'PERCENT', value: 10, reason: 'x' }, w.boss.cookie)
    const first = (await getBill(w, b.id)).items[0]
    const split = () => api<{ error?: string }>(`${base(w.a)}/bills/${b.id}/split`, w.staff.cashier.cookie, 'POST', { key: key(), itemIds: [first.id] })
    const refused = await split()
    expect(refused.status).toBe(409)
    expect(refused.body.error).toContain('diskon')
    await discount(w, b.id, null)
    expect((await split()).status).toBe(201)
  })
})
