import { describe, expect, it } from 'vitest'
import { api, inMain } from './test-helpers'
import { addItem, audit, base, key, table, tea, world, type Bill, type World } from './test-world'

// The one-screen cashier (SPEC "Cashier screen (rev 2)", AC-19 and AC-20): the first tap creates the bill, Simpan
// makes it postpaid and sends it, Bayar on an unsent bill makes it prepaid and settles and sends in one transaction.

type Failure = { error?: string; current?: Record<string, unknown> }
const start = (w: World, body: Record<string, unknown>, cookie = w.staff.cashier.cookie) =>
  api<{ bill: Bill } & Failure>(`${base(w.a)}/orders`, cookie, 'POST', { key: key(), serviceType: 'TAKEAWAY', ...body })
const save = (w: World, billId: number) => api<{ bill: Bill } & Failure>(`${base(w.a)}/bills/${billId}/save`, w.staff.cashier.cookie, 'POST', {})
const pay = (w: World, billId: number, amount: number, k = key()) =>
  api<{ bill: Bill } & Failure>(`${base(w.a)}/bills/${billId}/pay`, w.staff.cashier.cookie, 'POST', { key: k, payments: amount ? [{ method: 'CASH', amount }] : [] })
const count = (table: string, where = '1 = 1', ...params: SqlStorageValue[]) =>
  inMain(sql => sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, ...params).one().n)
const events = (billId: number) => inMain(sql => sql.exec<{ to_status: string }>(
  'SELECT e.to_status FROM resto_item_events e JOIN resto_bill_items i ON i.id = e.item_id WHERE i.bill_id = ? ORDER BY e.id', billId).toArray().map(e => e.to_status))
const rice = (w: World, qty = 1) => ({ productId: w.rice, qty })

describe('the first tap creates the bill (AC-19)', () => {
  it('creates the bill with one portion, and a retried tap creates nothing more', async () => {
    const w = await world()
    const k = key()
    const first = await start(w, { key: k, item: rice(w) })
    expect(first.status).toBe(201)
    expect(first.body.bill).toMatchObject({ status: 'OPEN', serviceType: 'TAKEAWAY', serviceMode: 'POSTPAID', total: 15000 })
    expect(first.body.bill.items.map(i => [i.name, i.qty, i.status])).toEqual([['Nasi', 1, 'ADDED']])
    const retry = await start(w, { key: k, item: rice(w) })
    expect(retry.status).toBe(200)
    expect(retry.body.bill.id).toBe(first.body.bill.id)
    expect(await count('resto_bills')).toBe(1)
    expect(await count('resto_bill_items')).toBe(1)
    expect((await start(w, { key: k, item: rice(w, 2) })).status).toBe(409)
    expect((await audit()).filter(r => r.action === 'bill.create')).toHaveLength(1)
  })

  it('refuses an item without its required choice and leaves no bill behind', async () => {
    const w = await world()
    const refused = await start(w, { item: { productId: w.tea, qty: 1 } })
    expect(refused.status).toBe(400)
    expect(refused.body.error).toContain('Gula')
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { available: false })
    expect((await start(w, { item: rice(w) })).status).toBe(409)
    expect(await count('resto_bills')).toBe(0)
    expect(await count('resto_operations', "kind = 'order.start'")).toBe(0)
    expect((await start(w, { item: tea(w) })).status).toBe(201)
  })

  it('keeps the bill rules: a table only for dine-in, an active outlet table, a cashier-level role', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    expect((await start(w, { serviceType: 'TAKEAWAY', tableId: t1.id, item: rice(w) })).status).toBe(400)
    expect((await start(w, { serviceType: 'DINE_IN', tableId: 999999, item: rice(w) })).status).toBe(404)
    expect((await start(w, { item: rice(w) }, w.staff.waiter.cookie)).status).toBe(403)
    const dine = await start(w, { serviceType: 'DINE_IN', tableId: t1.id, customerName: 'Rani', item: rice(w) })
    expect(dine.body.bill).toMatchObject({ serviceType: 'DINE_IN', tableLabel: 'T1', customerName: 'Rani' })
  })
})

describe('Simpan and Bayar decide the mode (AC-20)', () => {
  it('Simpan makes the bill postpaid and sends its new lines once', async () => {
    const w = await world()
    const b = (await start(w, { item: tea(w) })).body.bill
    await addItem(w, b.id, rice(w))
    const saved = await save(w, b.id)
    expect(saved.status).toBe(200)
    expect(saved.body.bill.serviceMode).toBe('POSTPAID')
    expect(saved.body.bill.items.map(i => i.status)).toEqual(['SENT', 'READY'])
    const retry = await save(w, b.id)
    expect(retry.status).toBe(409)
    expect(await events(b.id)).toEqual(['SENT', 'READY'])
    // Paying later keeps it postpaid.
    const paid = await pay(w, b.id, 23000)
    expect(paid.status).toBe(201)
    expect(paid.body.bill).toMatchObject({ status: 'PAID', serviceMode: 'POSTPAID' })
  })

  it('Bayar on an unsent bill makes it prepaid, settles, and sends in one go; a retry does neither again', async () => {
    const w = await world()
    const b = (await start(w, { item: tea(w) })).body.bill
    await addItem(w, b.id, rice(w))
    const k = key()
    const paid = await pay(w, b.id, 23000, k)
    expect(paid.status).toBe(201)
    expect(paid.body.bill).toMatchObject({ status: 'PAID', serviceMode: 'PREPAID' })
    expect(paid.body.bill.items.map(i => i.status)).toEqual(['SENT', 'READY'])
    const retry = await pay(w, b.id, 23000, k)
    expect(retry.status).toBe(200)
    expect(await events(b.id)).toEqual(['SENT', 'READY'])
    expect(await count('resto_settlements', 'bill_id = ?', b.id)).toBe(1)
    expect((await audit()).filter(r => r.entity === 'bill' && r.entity_id === String(b.id)).map(r => r.action)).toEqual(['bill.create', 'bill.mode', 'bill.settle', 'bill.submit'])
  })

  it('undoes the settlement and the mode when sending fails', async () => {
    const w = await world()
    const b = (await start(w, { item: tea(w) })).body.bill
    await inMain(sql => { sql.exec('UPDATE resto_stations SET active = 0 WHERE id = ?', w.bar) }) // archived behind the rules' back
    const refused = await pay(w, b.id, 8000)
    expect(refused.status).toBe(409)
    expect(refused.body.error).toContain('diarsipkan')
    const after = await inMain(sql => sql.exec<{ status: string; service_mode: string }>('SELECT status, service_mode FROM resto_bills WHERE id = ?', b.id).one())
    expect(after).toEqual({ status: 'OPEN', service_mode: 'POSTPAID' })
    expect(await count('resto_settlements')).toBe(0)
    expect(await count('resto_payments')).toBe(0)
    expect(await count('resto_operations', "kind = 'bill.settle'")).toBe(0)
    expect((await audit()).map(r => r.action)).not.toContain('bill.settle')
  })

  it('fixes the mode once a line is submitted; Bayar then also sends lines added after Simpan', async () => {
    const w = await world()
    const b = (await start(w, { item: tea(w) })).body.bill
    await save(w, b.id)
    await addItem(w, b.id, rice(w))
    const paid = await pay(w, b.id, 23000)
    expect(paid.body.bill.serviceMode).toBe('POSTPAID')
    expect(paid.body.bill.items.map(i => i.status)).toEqual(['SENT', 'READY'])
    expect((await save(w, b.id)).status).toBe(409) // settled: nothing more to save
  })

  it('lets the service type change only before anything is sent, clearing the table for takeaway', async () => {
    const w = await world()
    const t1 = await table(w, 'T1')
    const b = (await start(w, { serviceType: 'DINE_IN', tableId: t1.id, item: rice(w) })).body.bill
    const edit = (body: unknown) => api<{ bill: Bill } & Failure>(`${base(w.a)}/bills/${b.id}`, w.staff.cashier.cookie, 'PUT', body)
    const takeaway = await edit({ serviceType: 'TAKEAWAY' })
    expect(takeaway.body.bill).toMatchObject({ serviceType: 'TAKEAWAY', tableId: null })
    expect((await edit({ serviceType: 'DINE_IN', tableId: t1.id })).body.bill).toMatchObject({ serviceType: 'DINE_IN', tableLabel: 'T1' })
    await save(w, b.id)
    expect((await edit({ serviceType: 'TAKEAWAY' })).status).toBe(409)
  })
})
