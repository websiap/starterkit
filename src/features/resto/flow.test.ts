import { describe, expect, it } from 'vitest'
import { api, createOutlet, flow, inMain, seed } from './test-helpers'
import { actions, addItem, audit, base, bill, getBill, key, table, tea, world, type Bill, type World } from './test-world'

// Outlet flow options (SPEC "Outlet flow options", AC-21). The shared fixture runs every outlet on the full flow, so the
// other test files keep proving AC-05 and AC-06 with every option set to the slow variant; here each test picks its flow.

type Failure = { error?: string; current?: Record<string, unknown> }
const SHORT = { twoStepKitchen: false, waiterScreen: false, autoClose: true }

/** World with the kitchen account on Bar and outlet A on the given flow. */
async function flowWorld(options: Record<string, boolean>): Promise<World> {
  const w = await world()
  await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [w.bar] })
  expect((await flow(w.boss.cookie, w.a, options)).status).toBe(200)
  return w
}

const submit = (w: World, billId: number) => api<{ bill: Bill } & Failure>(`${base(w.a)}/bills/${billId}/submit`, w.staff.cashier.cookie, 'POST', {})
const move = (w: World, cookie: string, itemId: number, from: string, to: string, reason?: string) =>
  api<{ item: { status: string } } & Failure>(`${base(w.a)}/items/${itemId}/status`, cookie, 'POST', { from, to, ...(reason ? { reason } : {}) })
const advance = (w: World, cookie: string, to: string, items: { id: number; from: string }[]) =>
  api<{ items: { id: number; billId: number; status: string }[] } & Failure>(`${base(w.a)}/items/advance`, cookie, 'POST', { to, items })
const settle = (w: World, billId: number, amount: number) =>
  api<{ bill: Bill } & Failure>(`${base(w.a)}/bills/${billId}/settle`, w.staff.cashier.cookie, 'POST', { key: key(), payments: [{ method: 'CASH', amount }] })
const events = (itemId: number) => inMain(sql => sql.exec<{ from_status: string; to_status: string; actor_user_id: number; at: string }>(
  'SELECT from_status, to_status, actor_user_id, at FROM resto_item_events WHERE item_id = ? ORDER BY id', itemId).toArray())
const steps = async (itemId: number) => (await events(itemId)).map(e => `${e.from_status}>${e.to_status}`)
const occupied = async (w: World) => (await api<{ tables: { label: string }[] }>(`${base(w.a)}/tables/occupied`, w.staff.cashier.cookie)).body.tables.map(t => t.label)

/** A submitted postpaid bill with one Es Teh (Bar), optionally at a table. */
async function sentTea(w: World, body: Record<string, unknown> = {}) {
  const b = await bill(w, body)
  const item = (await addItem(w, b.id, tea(w))).body.bill.items[0]
  expect((await submit(w, b.id)).status).toBe(200)
  return { b, item }
}

describe('flow options of an outlet', () => {
  it('starts a new outlet on the short flow and keeps an outlet from before the options on the full one', async () => {
    const w = await world()
    const fresh = await createOutlet(w.boss.cookie, w.companyId, 'NEW', 'Baru')
    const old = await seed.outlet(w.companyId, 'OLD') // a row written without the new columns, as the migration leaves existing outlets
    const detail = async (id: number) => (await api<{ outlet: { flow: unknown } }>(`${base(id)}`, w.boss.cookie)).body.outlet.flow
    expect(await detail(fresh)).toEqual(SHORT)
    expect(await detail(old)).toEqual({ twoStepKitchen: true, waiterScreen: true, autoClose: false })
    const me = (await api<{ companies: { outlets: { id: number; flow: unknown }[] }[] }>('/api/resto/me', w.boss.cookie)).body
    expect(me.companies[0].outlets.find(o => o.id === fresh)!.flow).toEqual(SHORT)
  })

  it('is changed by a supervisor or company admin only, audited per option, and validated', async () => {
    const w = await world()
    const before = (await audit()).length // the fixture's own switch to the full flow
    expect((await flow(w.staff.cashier.cookie, w.a, { autoClose: true })).status).toBe(403)
    expect((await flow(w.staff.kitchen.cookie, w.a, { autoClose: true })).status).toBe(403)
    expect((await flow(w.boss.cookie, w.a, {})).status).toBe(400)
    expect((await flow(w.boss.cookie, w.a, { autoClose: 'yes' } as never)).status).toBe(400)
    expect((await flow(w.boss.cookie, w.a, { other: true })).status).toBe(400)
    const changed = await flow(w.staff.supervisor.cookie, w.a, { autoClose: true, twoStepKitchen: false })
    expect(changed.status).toBe(200)
    expect(changed.body.outlet.flow).toEqual({ twoStepKitchen: false, waiterScreen: true, autoClose: true })
    await flow(w.boss.cookie, w.a, { autoClose: true }) // no change, no audit row
    const rows = (await audit()).slice(before).filter(r => r.action === 'outlet.flow')
    expect(rows.map(r => [r.outlet_id, r.detail])).toEqual([[w.a, 'dapur dua langkah: nonaktif, tutup otomatis: aktif']])
    expect((await flow(w.boss.cookie, w.b, { autoClose: true })).status).toBe(200) // the company admin, at any outlet
    expect((await flow(w.staff.supervisor.cookie, w.b, { autoClose: true })).status).toBe(404) // not the supervisor's outlet
  })

  it('refuses to turn the waiter screen off while ready lines wait on it', async () => {
    const w = await flowWorld({ waiterScreen: true })
    const { item } = await sentTea(w)
    await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'IN_PREP')
    await move(w, w.staff.kitchen.cookie, item.id, 'IN_PREP', 'READY')
    const refused = await flow(w.boss.cookie, w.a, { waiterScreen: false })
    expect(refused.status).toBe(409)
    expect((refused.body as Failure).current).toEqual({ waiting: 1 })
    await move(w, w.staff.waiter.cookie, item.id, 'READY', 'DELIVERED')
    expect((await flow(w.boss.cookie, w.a, { waiterScreen: false })).status).toBe(200)
  })
})

describe('shortened steps (AC-21)', () => {
  it('records SENT → IN_PREP → READY for one Selesai, with one actor and time, when the kitchen has one step', async () => {
    const w = await flowWorld({ twoStepKitchen: false, waiterScreen: true, autoClose: false })
    const { item } = await sentTea(w)
    const done = await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'READY')
    expect(done.status).toBe(200)
    expect(done.body.item.status).toBe('READY')
    const log = (await events(item.id)).slice(1)
    expect(log.map(e => [e.from_status, e.to_status, e.actor_user_id])).toEqual([['SENT', 'IN_PREP', w.staff.kitchen.id], ['IN_PREP', 'READY', w.staff.kitchen.id]])
    expect(log[0].at).toBe(log[1].at)
    // The rules still apply to the shortened step: another station's kitchen account and the waiter are refused.
    const other = await sentTea(w)
    expect((await move(w, w.staff.waiter.cookie, other.item.id, 'SENT', 'READY')).status).toBe(403)
  })

  it('keeps two kitchen steps when the option is on: SENT → READY is refused', async () => {
    const w = await flowWorld({ twoStepKitchen: true, waiterScreen: true })
    const { item } = await sentTea(w)
    const refused = await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'READY')
    expect(refused.status).toBe(409)
    expect(await steps(item.id)).toEqual(['ADDED>SENT'])
  })

  it('delivers a line in the transaction that makes it ready when there is no waiter screen, and has no ready list', async () => {
    const w = await flowWorld({ twoStepKitchen: false, waiterScreen: false, autoClose: false })
    const { item } = await sentTea(w)
    const done = await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'READY')
    expect(done.body.item.status).toBe('DELIVERED')
    const log = await events(item.id)
    expect(log.slice(1).map(e => [e.to_status, e.actor_user_id])).toEqual([['IN_PREP', w.staff.kitchen.id], ['READY', w.staff.kitchen.id], ['DELIVERED', w.staff.kitchen.id]])
    expect(new Set(log.slice(1).map(e => e.at)).size).toBe(1)
    // A skip-kitchen line is delivered at submission, by the cashier.
    const b = await bill(w)
    const rice = (await addItem(w, b.id, { productId: w.rice, qty: 1 })).body.bill.items[0]
    await submit(w, b.id)
    expect((await events(rice.id)).map(e => [e.to_status, e.actor_user_id])).toEqual([['READY', w.staff.cashier.id], ['DELIVERED', w.staff.cashier.id]])
    expect((await api(`${base(w.a)}/ready`, w.staff.waiter.cookie)).status).toBe(404)
    expect((await api(`${base(w.a)}/ready`, w.boss.cookie)).status).toBe(404)
  })
})

describe('automatic closure (AC-21)', () => {
  it('runs a postpaid dine-in order as Simpan → Selesai → Bayar, closing it and freeing the table', async () => {
    const w = await flowWorld(SHORT)
    const t1 = await table(w, 'T1')
    const { b, item } = await sentTea(w, { tableId: t1.id })
    await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'READY')
    expect((await getBill(w, b.id)).closedAt).toBeNull() // delivered but unpaid: not eligible
    expect(await occupied(w)).toEqual(['T1'])
    const paid = await settle(w, b.id, 8000)
    expect(paid.status).toBe(201)
    expect(paid.body.bill.closedAt).toBe(paid.body.bill.settlement!.settledAt)
    expect(await occupied(w)).toEqual([])
    const closed = (await audit()).filter(r => r.action === 'bill.close')
    expect(closed.map(r => r.detail)).toEqual([`${b.number} (otomatis)`])
    const by = await inMain(sql => sql.exec<{ closed_by: number }>('SELECT closed_by FROM resto_bills WHERE id = ?', b.id).one().closed_by)
    expect(by).toBe(w.staff.cashier.id)
  })

  it('runs a prepaid order as Bayar → Selesai, closing it when the kitchen finishes', async () => {
    const w = await flowWorld(SHORT)
    const b = await bill(w, { serviceType: 'TAKEAWAY', serviceMode: 'PREPAID' })
    const item = (await addItem(w, b.id, tea(w))).body.bill.items[0]
    const paid = await settle(w, b.id, 8000)
    expect(paid.body.bill.closedAt).toBeNull() // the line is not even sent yet
    await submit(w, b.id)
    await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'READY')
    const after = await getBill(w, b.id)
    expect(after.closedAt).not.toBeNull()
    expect(await actions()).toEqual(expect.arrayContaining(['bill.settle', 'bill.submit', 'bill.close']))
  })

  it('closes a paid bill when its last live line is voided, and keeps a table that another bill still holds', async () => {
    const w = await flowWorld({ twoStepKitchen: true, waiterScreen: true, autoClose: true })
    const t1 = await table(w, 'T1')
    const first = await sentTea(w, { tableId: t1.id })
    await sentTea(w, { tableId: t1.id })
    await settle(w, first.b.id, 8000)
    expect((await getBill(w, first.b.id)).closedAt).toBeNull()
    expect((await move(w, w.staff.supervisor.cookie, first.item.id, 'SENT', 'VOID', 'tumpah')).status).toBe(200)
    expect((await getBill(w, first.b.id)).closedAt).not.toBeNull()
    expect(await occupied(w)).toEqual(['T1']) // the second bill still sits there
  })

  it('leaves closing to people when the option is off', async () => {
    const w = await flowWorld({ twoStepKitchen: false, waiterScreen: false, autoClose: false })
    const { b, item } = await sentTea(w)
    await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'READY')
    expect((await settle(w, b.id, 8000)).body.bill.closedAt).toBeNull()
  })
})

describe('moving a kitchen card at once', () => {
  it('finishes every line of a card together, or none when one has moved on', async () => {
    const w = await flowWorld(SHORT)
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    const items = (await addItem(w, b.id, tea(w, { qty: 2 }))).body.bill.items
    await submit(w, b.id)
    const [one, two] = items
    await move(w, w.boss.cookie, two.id, 'SENT', 'IN_PREP')
    const stale = await advance(w, w.staff.kitchen.cookie, 'READY', [{ id: one.id, from: 'SENT' }, { id: two.id, from: 'SENT' }])
    expect(stale.status).toBe(409)
    expect(await steps(one.id)).toEqual(['ADDED>SENT'])
    const done = await advance(w, w.staff.kitchen.cookie, 'READY', [{ id: one.id, from: 'SENT' }, { id: two.id, from: 'IN_PREP' }])
    expect(done.status).toBe(200)
    expect(done.body.items.map(i => i.status)).toEqual(['DELIVERED', 'DELIVERED'])
    expect(await steps(two.id)).toEqual(['ADDED>SENT', 'SENT>IN_PREP', 'IN_PREP>READY', 'READY>DELIVERED'])
  })

  it('checks every line: role, outlet, and input', async () => {
    const w = await flowWorld(SHORT)
    const { item } = await sentTea(w)
    expect((await advance(w, w.staff.waiter.cookie, 'READY', [{ id: item.id, from: 'SENT' }])).status).toBe(403)
    expect((await advance(w, w.staff.kitchen.cookie, 'READY', [{ id: 999999, from: 'SENT' }])).status).toBe(404)
    expect((await advance(w, w.staff.kitchen.cookie, 'READY', [])).status).toBe(400)
    expect((await advance(w, w.staff.kitchen.cookie, 'READY', [{ id: item.id, from: 'SENT' }, { id: item.id, from: 'SENT' }])).status).toBe(400)
    expect((await api(`${base(w.b)}/items/advance`, w.staff.kitchen.cookie, 'POST', { to: 'READY', items: [{ id: item.id, from: 'SENT' }] })).status).toBe(404)
    expect(await steps(item.id)).toEqual(['ADDED>SENT'])
  })
})
