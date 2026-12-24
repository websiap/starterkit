import { describe, expect, it } from 'vitest'
import { api, inMain, openShift } from './test-helpers'
import { addItem, audit, base, bill, getBill, key, tea, world, type World } from './test-world'

type Answer = { bill: any; error?: string; replayed?: boolean }
const refund = (w: World, billId: number, body: Record<string, unknown>, cookie = w.staff.supervisor.cookie) =>
  api<Answer>(`${base(w.a)}/bills/${billId}/refund`, cookie, 'POST', { key: key(), reason: 'salah pesan', ...body })
const currentShift = async (w: World, cookie = w.staff.cashier.cookie) => (await api<{ recap: any }>(`${base(w.a)}/shifts/current`, cookie)).body.recap.shift.id as number
const recapOf = async (w: World, shiftId: number) => (await api<{ recap: any }>(`${base(w.a)}/shifts/${shiftId}`, w.boss.cookie)).body.recap

/** A paid dine-in bill: Es Teh + Boba (11000) and Nasi (15000), with service 5% and PB1 10%: 26000 + 1300 + 2730 = 30030. */
async function sale(w: World, payments = [{ method: 'CASH', amount: 30030 }]) {
  await api(`${base(w.a)}/charges`, w.boss.cookie, 'PUT', { serviceBps: 500, taxBps: 1000 })
  const b = await bill(w)
  await addItem(w, b.id, tea(w, { modifierIds: [w.gula, w.boba] }))
  await addItem(w, b.id, { productId: w.rice, qty: 1 })
  const paid = await api<Answer>(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', { key: key(), payments })
  if (paid.status !== 201) throw new Error(`settle: ${paid.status} ${JSON.stringify(paid.body)}`)
  return paid.body.bill
}

describe('refunding a paid bill (AC-29)', () => {
  it('is for a supervisor, once, with a reason; the cash leaves the chosen drawer and unserved lines are voided', async () => {
    const w = await world()
    const b = await sale(w)
    const shiftId = await currentShift(w)
    await api(`${base(w.a)}/bills/${b.id}/submit`, w.boss.cookie, 'POST', {})
    expect((await recapOf(w, shiftId)).shift.expected).toBe(30030)

    expect((await refund(w, b.id, { shiftId }, w.staff.cashier.cookie)).status).toBe(403)
    expect((await refund(w, b.id, { shiftId, reason: ' ' })).status).toBe(400)
    expect((await refund(w, b.id, { shiftId: null })).status).toBe(409) // cash has to come out of a drawer

    const id = key()
    const done = await refund(w, b.id, { key: id, shiftId })
    expect(done.status).toBe(201)
    expect(done.body.bill).toMatchObject({ status: 'PAID', total: 30030, refund: { total: 30030, cash: 30030, reason: 'salah pesan', byName: 'supervisor' } })
    expect(done.body.bill.items.map((i: any) => i.status)).toEqual(['VOID', 'VOID'])
    const retry = await refund(w, b.id, { key: id, shiftId })
    expect([retry.status, retry.body.replayed]).toEqual([200, true])
    expect((await refund(w, b.id, { shiftId })).status).toBe(409)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_refunds').toArray().length)).toBe(1)

    const recap = await recapOf(w, shiftId)
    expect(recap.shift.expected).toBe(0)
    expect(recap.totals).toMatchObject({ sales: 30030, refunds: { count: 1, cash: 30030 }, paidVoids: { count: 0, amount: 0 } })
    expect((await audit()).find(r => r.action === 'bill.refund')).toMatchObject({ entity_id: String(b.id), reason: 'salah pesan' })
    const receipt = await api<{ receipt: any }>(`${base(w.a)}/bills/${b.id}/receipt`, w.staff.cashier.cookie)
    expect(receipt.body.receipt).toMatchObject({ total: 30030, refundedAt: done.body.bill.refund.at })
  })

  it('takes cash only from an open shift of the outlet, and needs none for money that was not cash', async () => {
    const w = await world()
    const b = await sale(w, [{ method: 'QRIS', amount: 30030 }])
    const done = await refund(w, b.id, { shiftId: null })
    expect(done.status).toBe(201)
    expect(done.body.bill.refund).toMatchObject({ total: 30030, cash: 0 })

    const other = await sale(w)
    const closed = await currentShift(w, w.staff.supervisor.cookie)
    await api(`${base(w.a)}/shifts/${closed}/close`, w.staff.supervisor.cookie, 'POST', { counted: 0 })
    expect((await refund(w, other.id, { shiftId: closed })).status).toBe(409)
    const elsewhere = (await api<{ recap: any }>(`${base(w.b)}/shifts/current`, w.boss.cookie)).body.recap.shift.id
    expect((await refund(w, other.id, { shiftId: elsewhere }, w.boss.cookie)).status).toBe(409)
    const fresh = (await openShift(w.staff.supervisor.cookie, w.a, 50000)).body.recap.shift.id
    expect((await refund(w, other.id, { shiftId: fresh })).status).toBe(201)
    expect((await recapOf(w, fresh)).shift.expected).toBe(50000 - 30030)
  })

  it('refuses an unpaid bill and a bill that came to nothing', async () => {
    const w = await world()
    const b = await bill(w)
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    expect((await refund(w, b.id, { shiftId: null })).status).toBe(409)
    await api(`${base(w.a)}/bills/${b.id}/discount`, w.boss.cookie, 'PUT', { kind: 'PERCENT', value: 100, reason: 'gratis' })
    expect((await api(`${base(w.a)}/bills/${b.id}/settle`, w.staff.cashier.cookie, 'POST', { key: key(), payments: [] })).status).toBe(201)
    expect((await refund(w, b.id, { shiftId: null })).status).toBe(409)
  })

  it('closes the bill where the outlet closes automatically', async () => {
    const w = await world()
    await api(`${base(w.a)}/flow`, w.boss.cookie, 'PUT', { autoClose: true })
    const b = await sale(w)
    expect((await getBill(w, b.id)).closedAt).toBeNull() // nothing served yet
    const done = await refund(w, b.id, { shiftId: await currentShift(w) })
    expect(done.body.bill.closedAt).not.toBeNull()
  })
})

describe('refunds in the sales report (AC-30)', () => {
  it('count on the day of the refund, leaving the day of the sale as it was', async () => {
    const w = await world()
    const b = await sale(w)
    // Move the sale to yesterday, so the refund is made on a later day than the sale.
    const yesterday = new Date(Date.parse(`${b.businessDate}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    await inMain(sql => {
      sql.exec('DROP TRIGGER resto_settlements_no_update')
      sql.exec('UPDATE resto_settlements SET business_date = ? WHERE bill_id = ?', yesterday, b.id)
    })
    expect((await refund(w, b.id, { shiftId: await currentShift(w) })).status).toBe(201)
    const report = async (day: string) => (await api<any>(`${base(w.a)}/reports?from=${day}&to=${day}`, w.boss.cookie)).body
    const sold = await report(yesterday)
    expect(sold.totals).toMatchObject({ billCount: 1, sales: 30030, service: 1300, tax: 2730, refunds: { count: 0, amount: 0 } })
    expect(sold.refunds).toEqual([])
    const refunded = await report(b.businessDate)
    expect(refunded.totals).toMatchObject({ billCount: 0, sales: 0, service: -1300, tax: -2730, refunds: { count: 1, amount: 30030 } })
    expect(refunded.refunds).toMatchObject([{ billId: b.id, billNumber: b.number, saleDate: yesterday, reason: 'salah pesan', actorName: 'supervisor', charges: { total: 30030, tax: 2730 } }])
    const company = await api<any>(`/api/resto/companies/${w.companyId}/reports?from=${b.businessDate}&to=${b.businessDate}`, w.boss.cookie)
    expect(company.body.totals).toMatchObject({ refunds: { count: 1, amount: 30030 } })
  })
})
