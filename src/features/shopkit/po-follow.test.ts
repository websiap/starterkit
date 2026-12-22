import { beforeEach, describe, expect, it } from 'vitest'
import type { Customer } from './customer'
import type { OrderCreated } from './order'
import type { SalesReport } from './report'
import type { StaffMember } from './permissions'
import { DAY, dayOf, inMain, poShop } from './po.sample'
import { accountSession, call } from '../../../tests/helpers'

let shop: Awaited<ReturnType<typeof poShop>>, po: Awaited<ReturnType<typeof shop.period>>
beforeEach(async () => { shop = await poShop(); po = await shop.period() })
const errorsOf = async (response: Response) => { expect(response.status).toBe(422); return Object.keys((await response.json<{ errors: object }>()).errors) }
const blocked = async (response: Response) => { expect(response.status).toBe(409); return (await response.json<{ orders?: string[] }>()).orders }

describe('unpaid partners', () => {
  beforeEach(async () => { await po.fill(shop.budi, [10]); await po.fill(shop.siti, [6, 4]); await po.open() })

  it('shows what each partner paid, and marks the unpaid only after the grace days, changing nothing by itself', async () => {
    const waiting = await (await po.checkout(shop.siti, [6])).json<OrderCreated>()
    expect(await po.partner('Siti')).toMatchObject({ status: 'waiting', progress: { due: 10, paid: 0, waiting: 6, left: 4 }, orders: [{ number: waiting.number, qty: 6, status: 'unpaid' }] })
    await shop.payment(waiting.number, { action: 'paid' })
    await shop.pay(po, shop.budi, [10])
    expect(await po.partner('Siti')).toMatchObject({ status: 'partial', progress: { paid: 6, waiting: 0, left: 4 }, overdue: false })
    await po.passed(5)
    expect(await po.partner('Siti')).toMatchObject({ overdue: false })
    await po.passed(7)
    expect(await po.partner('Siti')).toMatchObject({ overdue: true, action: null })
    expect(await po.partner('Budi')).toMatchObject({ status: 'paid', overdue: false })
    const siti = async () => (await shop.send(`customers/${shop.siti.code}`)).json<Customer>()
    expect((await siti()).resellerGroup?.id).toBe(shop.gold)
    // A warning, then another group: only now do her prices change.
    expect((await po.follow('Siti', { action: 'warn', note: 'Sudah ditelepon' })).status).toBe(200)
    expect(await po.partner('Siti')).toMatchObject({ overdue: false, late: true, action: { kind: 'warn', note: 'Sudah ditelepon', actor: expect.any(String) } })
    expect((await siti()).resellerGroup?.id).toBe(shop.gold)
    expect(await errorsOf(await po.follow('Siti', { action: 'move', groupId: 999, note: 'Tidak bayar' }))).toEqual(['groupId'])
    expect((await po.follow('Siti', { action: 'move', groupId: shop.silver, note: 'Tidak bayar' })).status).toBe(200)
    expect((await siti()).resellerGroup?.id).toBe(shop.silver)
    expect((await po.follow('Siti', { action: 'remove', note: 'Tidak bayar lagi' })).status).toBe(200)
    expect((await siti()).resellerGroup).toBeNull()
    // She keeps the group she filled in as, and never sees the staff's notes.
    expect(await po.partner('Siti')).toMatchObject({ group: 'Gold', events: expect.arrayContaining([expect.objectContaining({ kind: 'staff', reason: 'Tidak bayar' })]) })
    expect(JSON.stringify(await po.list(shop.siti))).not.toContain('Tidak bayar')
  })

  it('an extension opens checkout for that partner alone', async () => {
    expect((await po.follow('Siti', { action: 'warn', note: 'Terlalu cepat' })).status).toBe(409)
    await po.passed(8)
    expect((await po.checkout(shop.siti, [1])).status).toBe(409)
    expect(await errorsOf(await po.follow('Siti', { action: 'extend', payUntil: dayOf(Date.now() - 2 * DAY) }))).toEqual(['payUntil'])
    const until = dayOf(Date.now() + 3 * DAY)
    expect((await po.follow('Siti', { action: 'extend', payUntil: until })).status).toBe(200)
    expect(await po.partner('Siti')).toMatchObject({ extended: until, overdue: false })
    expect(await po.list(shop.siti)).toMatchObject({ canPay: true, payUntil: until, events: expect.arrayContaining([expect.objectContaining({ kind: 'extend' })]) })
    expect((await po.checkout(shop.budi, [1])).status).toBe(409)
    await shop.pay(po, shop.siti, [6, 4])
    expect((await po.follow('Siti', { action: 'extend', payUntil: dayOf(Date.now() + 9 * DAY) })).status).toBe(409)
  })
})

describe('what was not made', () => {
  beforeEach(async () => { await po.fill(shop.budi, [10, 5]); await po.fill(shop.siti, [6, 4]); await po.open() })
  const cancelB = () => po.act({ action: 'cancel_item', code: shop.b.code, reason: 'Mesin cetak rusak' })

  it('cancels a product once paid orders gave it back; the rest of the order stays paid and is shipped', async () => {
    const paid = await shop.pay(po, shop.budi, [10, 5])
    const unpaid = await (await po.checkout(shop.siti, [6, 4])).json<OrderCreated>()
    expect(await blocked(await cancelB())).toEqual([paid])
    expect((await shop.order(unpaid.number)).paymentStatus).toBe('unpaid')
    const at = (await shop.order(paid)).items.find((i) => i.name === 'Buku B')!.position
    expect(await errorsOf(await shop.payment(paid, { action: 'refund_item', position: at, amount: 100_001, reason: 'Batal cetak' }))).toEqual(['amount'])
    expect((await shop.payment(paid, { action: 'refund_item', position: at, amount: 100_000, reason: 'Batal cetak' })).status).toBe(200)
    // The last product goes with the whole order.
    expect((await shop.payment(paid, { action: 'refund_item', position: 1 - at, amount: 1, reason: 'Batal cetak' })).status).toBe(409)
    expect((await shop.payment(paid, { action: 'cancel_refund_item', position: at })).status).toBe(200)
    await shop.payment(paid, { action: 'refund_item', position: at, amount: 100_000, reason: 'Batal cetak' })
    expect((await cancelB()).status).toBe(200)
    expect((await shop.payment(paid, { action: 'cancel_refund_item', position: at })).status).toBe(409)

    // Siti's unpaid order was turned down, and she pays the other book again.
    expect((await shop.order(unpaid.number)).paymentStatus).toBe('rejected')
    expect((await po.checkout(shop.siti, [6, 4])).status).toBe(409)
    expect(await po.partner('Siti')).toMatchObject({ status: 'none', progress: { due: 6, left: 6 } })
    await shop.pay(po, shop.siti, [6])
    expect((await po.recap()).partners.map((p) => p.status)).toEqual(['paid', 'paid'])
    expect(await po.list(shop.siti)).toMatchObject({ entries: expect.arrayContaining([expect.objectContaining({ name: 'Buku B', cancelled: 'Mesin cetak rusak' })]) })

    expect((await shop.send(`orders/${paid}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'X1', items: [{ position: at, qty: 1 }] })).status).toBe(422)
    expect((await shop.send(`orders/${paid}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'X1', items: null })).status).toBe(200)
    const order = await shop.order(paid)
    expect(order).toMatchObject({ paymentStatus: 'paid', shippingStatus: 'shipped', shipments: [{ items: [{ position: 1 - at, qty: 10 }] }] })
    const report = await (await shop.send('reports/sales?data=products&payment=paid')).json<SalesReport>()
    expect(report.totals).toMatchObject({ products: 640_000, qty: 16 })
    const total = (await shop.order((await po.partner('Siti')).orders[0]!.number)).total!
    expect(report.totals.total).toBe(order.total! - 100_000 + total)
    // A full refund gives back only what is left.
    expect(await errorsOf(await shop.payment(paid, { action: 'refund', mode: 'custom', amount: order.total!, reason: 'Rusak' }))).toEqual(['amount'])
  })

  it('cancels the period in payment after every paid order is refunded', async () => {
    const paid = await shop.pay(po, shop.budi, [10, 5])
    const cancel = () => po.act({ action: 'cancel', reason: 'Batal terbit' })
    expect(await blocked(await cancel())).toEqual([paid])
    await shop.payment(paid, { action: 'refund', mode: 'total', amount: null, reason: 'Batal terbit' })
    const late = await (await po.checkout(shop.siti, [6])).json<OrderCreated>()
    await shop.payment(late.number, { action: 'expire' })
    expect(await (await cancel()).json()).toMatchObject({ status: 'cancelled' })
    expect((await shop.payment(late.number, { action: 'paid' })).status).toBe(409)
    expect((await shop.payment(paid, { action: 'cancel_refund' })).status).toBe(409)
    expect(await po.partner('Siti')).toMatchObject({ late: false })
  })

  it('waits for a payment being checked, and keeps the last product', async () => {
    const order = await (await po.checkout(shop.siti, [0, 4])).json<OrderCreated>()
    await inMain((sql) => { sql.exec("UPDATE shopkit_orders SET payment_status = 'confirmable'") })
    expect(await blocked(await cancelB())).toEqual([order.number])
    await shop.payment(order.number, { action: 'reject_report' })
    expect((await cancelB()).status).toBe(200)
    expect((await cancelB()).status).toBe(409)
    expect((await po.act({ action: 'cancel_item', code: shop.a.code, reason: 'Juga batal' })).status).toBe(409)
  })
})

it('finishes once no order waits for money; then checkout is closed for everyone', async () => {
  await po.fill(shop.budi, [10])
  expect((await po.act({ action: 'finish' })).status).toBe(409)
  await po.open()
  const order = await (await po.checkout(shop.budi, [4])).json<OrderCreated>()
  expect(await blocked(await po.act({ action: 'finish' }))).toEqual([order.number])
  await shop.payment(order.number, { action: 'paid' })
  await po.follow('Budi', { action: 'extend', payUntil: dayOf(Date.now() + 20 * DAY) })
  expect(await (await po.act({ action: 'finish' })).json()).toMatchObject({ status: 'finished', finishedAt: expect.any(Number) })
  expect((await po.checkout(shop.budi, [1])).status).toBe(409)
  expect((await po.act({ action: 'cancel', reason: 'Terlambat' })).status).toBe(409)
  expect(await po.partner('Budi')).toMatchObject({ status: 'partial', progress: { paid: 4, left: 6 } })
})

it('exports the recap, and every action needs its own permission', async () => {
  await po.fill(shop.budi, [10, 5]); await po.open(); await po.passed(9)
  const csv = await (await shop.send(`po/${po.code}/export`)).text()
  expect(csv.split('\n')[1]).toContain('Budi')
  expect(csv).toContain('Bisa ditindak')
  const staff = await accountSession(shop.admin, 'kasir', 'admin')
  const { id } = (await (await shop.send('staff')).json<StaffMember[]>()).find((s) => !s.self)!
  const limit = (...permissions: string[]) => call(`/api/admin/shopkit/staff/${id}`, { method: 'PUT', cookie: shop.admin, body: { full: false, permissions } })
  await limit('po.view')
  const move = { action: 'move', groupId: shop.silver, note: 'Tidak bayar' }
  expect((await shop.send(`po/${po.code}/lists`, 'GET', undefined, staff)).status).toBe(200)
  expect((await shop.send(`po/${po.code}/export`, 'GET', undefined, staff)).status).toBe(403)
  expect((await po.follow('Budi', { action: 'warn', note: 'Halo' }, staff)).status).toBe(403)
  expect((await po.act({ action: 'finish' }, staff)).status).toBe(403)
  await limit('po.view', 'po.lists', 'data.export')
  expect((await shop.send(`po/${po.code}/export?format=xlsx`, 'GET', undefined, staff)).status).toBe(200)
  expect((await po.follow('Budi', { action: 'warn', note: 'Halo' }, staff)).status).toBe(200)
  expect((await po.follow('Budi', move, staff)).status).toBe(403)
  await limit('po.lists', 'customer.edit')
  expect((await po.follow('Budi', move, staff)).status).toBe(200)
})
