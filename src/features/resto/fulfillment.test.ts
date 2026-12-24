import { describe, expect, it } from 'vitest'
import { api, inMain, itemHistory, member, rivalCompany } from './test-helpers'
import { actions, addItem, audit, base, bill, co, getBill, make, newBill, setStatus, table, tea, world, type Bill, type World } from './test-world'

type FW = World & { grill: number; sate: number; kitchen2: { id: number; cookie: string } }
type Item = { id: number; billId: number; billNumber: string; serviceType: string; tableLabel: string | null; customerName: string; name: string; qty: number; note: string; modifiers: string[]; stationId: number | null; stationName: string | null; status: string; sentAt: string | null; statusChangedAt: string }
type Group = { key: string; kind: 'TABLE' | 'BILL'; tableLabel: string | null; billNumber: string | null; items: Item[] }

/** Outlet A has two stations: Bar (Es Teh, assigned to `kitchen`) and Grill (Sate, assigned to `kitchen2`). Nasi skips the kitchen. */
async function kitchenWorld(): Promise<FW> {
  const w = await world()
  const grill = (await make<{ id: number }>(w.boss.cookie, `${base(w.a)}/stations`, { name: 'Grill' })).id
  const sate = (await make<{ id: number }>(w.boss.cookie, co(w, 'products'), { name: 'Sate' })).id
  await api(`${base(w.a)}/menu/${sate}`, w.boss.cookie, 'PUT', { price: 20000, published: true, stationId: grill })
  const kitchen2 = await member(w.admin, 'kitchen2')
  await api(co(w, 'members'), w.boss.cookie, 'POST', { username: 'kitchen2' })
  await api(co(w, `members/${kitchen2.id}/outlets/${w.a}`), w.boss.cookie, 'PUT', { role: 'kitchen' })
  await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [w.bar] })
  await api(`${base(w.a)}/staff/${kitchen2.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [grill] })
  return { ...w, grill, sate, kitchen2 }
}

type Product = 'tea' | 'rice' | 'sate'
const order = (w: FW, product: Product) => product === 'rice' ? { productId: w.rice, qty: 1 } : product === 'sate' ? { productId: w.sate, qty: 1 } : tea(w)

/** A fresh bill with one line already in `state` (set directly: the state machine is what the tests below exercise). */
async function fresh(w: FW, state: string, opts: { product?: Product; mode?: 'PREPAID' | 'POSTPAID'; paid?: boolean; serviceType?: string; tableId?: number } = {}) {
  const b = await bill(w, { serviceMode: opts.mode ?? 'POSTPAID', ...(opts.serviceType ? { serviceType: opts.serviceType } : {}), ...(opts.tableId ? { tableId: opts.tableId } : {}) })
  const item = (await addItem(w, b.id, order(w, opts.product ?? 'tea'))).body.bill.items[0]
  if (state !== 'ADDED') await setStatus('resto_bill_items', item.id, state)
  if (opts.paid) await setStatus('resto_bills', b.id, 'PAID')
  return { b, item }
}

const status = (w: FW, cookie: string, itemId: number, body: unknown, outletId = w.a) => api<{ item: { id: number; billId: number; status: string; statusReason: string | null }; error?: string; current?: { status: string; billStatus: string } }>(`${base(outletId)}/items/${itemId}/status`, cookie, 'POST', body)
const move = (w: FW, cookie: string, itemId: number, from: string, to: string, reason?: string) => status(w, cookie, itemId, { from, to, ...(reason === undefined ? {} : { reason }) })
const submit = (w: FW, billId: number, cookie = w.staff.cashier.cookie, outletId = w.a) => api<{ bill: Bill }>(`${base(outletId)}/bills/${billId}/submit`, cookie, 'POST', {})
const queue = (w: FW, cookie: string, query = '', outletId = w.a) => api<{ stations: { id: number; name: string }[]; items: Item[] }>(`${base(outletId)}/queue${query}`, cookie)
const ready = (w: FW, cookie: string, outletId = w.a) => api<{ groups: Group[] }>(`${base(outletId)}/ready`, cookie)
const events = (itemId: number) => inMain(sql => itemHistory(sql, itemId))
const itemStatus = async (w: FW, billId: number, itemId: number) => (await getBill(w, billId)).items.find(i => i.id === itemId)!.status

type Who = 'cashier' | 'supervisor' | 'boss' | 'waiter' | 'kitchen' | 'kitchen2'
const accounts = (w: FW): Record<Who, { id: number; cookie: string }> => ({ cashier: w.staff.cashier, supervisor: w.staff.supervisor, boss: w.boss, waiter: w.staff.waiter, kitchen: w.staff.kitchen, kitchen2: w.kitchen2 })
const ALL: Who[] = ['cashier', 'supervisor', 'boss', 'waiter', 'kitchen', 'kitchen2']
const CASHIER_LEVEL: Who[] = ['cashier', 'supervisor', 'boss']
const MANAGERS: Who[] = ['supervisor', 'boss']

type Row = { from: string; to: string; allowed: Who[]; reason: 'required' | 'optional'; when: 'unsettled' | 'settled' | 'any'; product?: Product }
/** The SPEC's transition table, row by row. `kitchen` is assigned to the item's station (Bar); `kitchen2` is not. */
const TABLE: Row[] = [
  { from: 'ADDED', to: 'SENT', allowed: CASHIER_LEVEL, reason: 'optional', when: 'any' },
  { from: 'ADDED', to: 'READY', allowed: CASHIER_LEVEL, reason: 'optional', when: 'any', product: 'rice' },
  { from: 'ADDED', to: 'CANCELED', allowed: CASHIER_LEVEL, reason: 'optional', when: 'unsettled' },
  { from: 'ADDED', to: 'VOID', allowed: MANAGERS, reason: 'required', when: 'settled' },
  { from: 'SENT', to: 'IN_PREP', allowed: ['kitchen', 'supervisor', 'boss'], reason: 'optional', when: 'any' },
  { from: 'SENT', to: 'CANCELED', allowed: CASHIER_LEVEL, reason: 'required', when: 'unsettled' },
  { from: 'SENT', to: 'VOID', allowed: MANAGERS, reason: 'required', when: 'settled' },
  { from: 'IN_PREP', to: 'READY', allowed: ['kitchen', 'supervisor', 'boss'], reason: 'optional', when: 'any' },
  { from: 'IN_PREP', to: 'VOID', allowed: MANAGERS, reason: 'required', when: 'any' },
  { from: 'READY', to: 'DELIVERED', allowed: ['waiter', 'cashier', 'supervisor', 'boss'], reason: 'optional', when: 'any' },
  { from: 'READY', to: 'VOID', allowed: MANAGERS, reason: 'required', when: 'any' },
  { from: 'DELIVERED', to: 'VOID', allowed: MANAGERS, reason: 'required', when: 'unsettled' },
]
const reasonOf = (row: Row) => row.reason === 'required' || row.to === 'CANCELED' ? 'alasan uji' : undefined

describe('the transition table', () => {
  it('lets exactly the roles of each SPEC row make that transition, once, with actor and time recorded', async () => {
    const w = await kitchenWorld()
    const who = accounts(w)
    for (const row of TABLE) {
      const paid = row.when === 'settled'
      const reason = reasonOf(row)
      for (const name of ALL.filter(n => !row.allowed.includes(n))) {
        const { item } = await fresh(w, row.from, { product: row.product, paid })
        const result = await move(w, who[name].cookie, item.id, row.from, row.to, reason)
        expect([row.from, row.to, name, result.status]).toEqual([row.from, row.to, name, 403])
        expect((await events(item.id)).length).toBe(0)
      }
      for (const name of row.allowed) {
        const { b, item } = await fresh(w, row.from, { product: row.product, paid })
        const result = await move(w, who[name].cookie, item.id, row.from, row.to, reason)
        expect([row.from, row.to, name, result.status]).toEqual([row.from, row.to, name, 200])
        expect(result.body.item).toMatchObject({ id: item.id, billId: b.id, status: row.to })
        expect(await itemStatus(w, b.id, item.id)).toBe(row.to)
        const log = await events(item.id)
        expect(log).toHaveLength(1)
        expect(log[0]).toMatchObject({ from_status: row.from, to_status: row.to, actor_user_id: who[name].id, reason: reason ?? null, settled: paid ? 1 : 0 })
        expect(log[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/)
      }
    }
  }, 60_000)

  it('rejects skipped, reversed, repeated, and terminal transitions with 409 and the current state', async () => {
    const w = await kitchenWorld()
    const states = ['ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID']
    for (const from of states) for (const to of states) {
      if (TABLE.some(r => r.from === from && r.to === to)) continue
      const { b, item } = await fresh(w, from)
      const result = await move(w, w.boss.cookie, item.id, from, to, 'alasan uji')
      expect([from, to, result.status]).toEqual([from, to, 409])
      expect(result.body.current).toMatchObject({ status: from })
      expect(await itemStatus(w, b.id, item.id)).toBe(from)
      expect((await events(item.id)).length).toBe(0)
    }
  }, 60_000)

  it('requires a reason where the SPEC does, and none changes without it', async () => {
    const w = await kitchenWorld()
    for (const row of TABLE.filter(r => r.reason === 'required' || r.to === 'CANCELED')) {
      const { b, item } = await fresh(w, row.from, { product: row.product, paid: row.when === 'settled' })
      const needed = row.reason === 'required'
      for (const reason of needed ? [undefined, '', '   ', 'x'.repeat(301)] : ['x'.repeat(301)]) {
        expect([row.from, row.to, (await move(w, w.staff.supervisor.cookie, item.id, row.from, row.to, reason)).status]).toEqual([row.from, row.to, 400])
      }
      expect(await itemStatus(w, b.id, item.id)).toBe(row.from)
      if (!needed) expect((await move(w, w.staff.supervisor.cookie, item.id, row.from, row.to)).status).toBe(200) // ADDED -> CANCELED needs none
    }
  }, 60_000)

  it('applies the settlement condition: some rows only before settlement, some only after, some either way', async () => {
    const w = await kitchenWorld()
    for (const row of TABLE) {
      for (const paid of [false, true]) {
        const { item } = await fresh(w, row.from, { product: row.product, paid })
        const result = await move(w, w.staff.supervisor.cookie, item.id, row.from, row.to, 'alasan uji')
        const ok = row.when === 'any' || (row.when === 'settled') === paid
        expect([row.from, row.to, paid, result.status]).toEqual([row.from, row.to, paid, ok ? 200 : 409])
      }
    }
  }, 60_000)

  it('routes by product: a skip-kitchen line goes ADDED to READY only, a kitchen line goes ADDED to SENT only', async () => {
    const w = await kitchenWorld()
    const kitchenLine = await fresh(w, 'ADDED', { product: 'tea' })
    const skipLine = await fresh(w, 'ADDED', { product: 'rice' })
    expect((await move(w, w.staff.cashier.cookie, kitchenLine.item.id, 'ADDED', 'READY')).status).toBe(409)
    expect((await move(w, w.staff.cashier.cookie, skipLine.item.id, 'ADDED', 'SENT')).status).toBe(409)
    expect((await move(w, w.staff.cashier.cookie, skipLine.item.id, 'ADDED', 'READY')).status).toBe(200)
    expect(await itemStatus(w, skipLine.b.id, skipLine.item.id)).toBe('READY') // ready, not delivered
  })

  it('needs the bill to be settled before a prepaid line is submitted, and lets a postpaid line go either way', async () => {
    const w = await kitchenWorld()
    const prepaid = await fresh(w, 'ADDED', { mode: 'PREPAID' })
    const skip = await fresh(w, 'ADDED', { mode: 'PREPAID', product: 'rice' })
    expect((await move(w, w.staff.cashier.cookie, prepaid.item.id, 'ADDED', 'SENT')).status).toBe(409)
    expect((await move(w, w.staff.cashier.cookie, skip.item.id, 'ADDED', 'READY')).status).toBe(409)
    expect(await itemStatus(w, prepaid.b.id, prepaid.item.id)).toBe('ADDED')
    await setStatus('resto_bills', prepaid.b.id, 'PAID')
    await setStatus('resto_bills', skip.b.id, 'PAID')
    expect((await move(w, w.staff.cashier.cookie, prepaid.item.id, 'ADDED', 'SENT')).status).toBe(200)
    expect((await move(w, w.staff.cashier.cookie, skip.item.id, 'ADDED', 'READY')).status).toBe(200)
    const postpaid = await fresh(w, 'ADDED', { mode: 'POSTPAID' })
    expect((await move(w, w.staff.cashier.cookie, postpaid.item.id, 'ADDED', 'SENT')).status).toBe(200)
  })

  it('confines kitchen staff to their own stations, supervisors and admins to none', async () => {
    const w = await kitchenWorld()
    const bar = await fresh(w, 'SENT', { product: 'tea' })
    const grill = await fresh(w, 'SENT', { product: 'sate' })
    expect((await move(w, w.staff.kitchen.cookie, grill.item.id, 'SENT', 'IN_PREP')).status).toBe(403)
    expect((await move(w, w.kitchen2.cookie, bar.item.id, 'SENT', 'IN_PREP')).status).toBe(403)
    expect((await move(w, w.kitchen2.cookie, grill.item.id, 'SENT', 'IN_PREP')).status).toBe(200)
    expect((await move(w, w.staff.kitchen.cookie, grill.item.id, 'IN_PREP', 'READY')).status).toBe(403)
    expect((await move(w, w.staff.supervisor.cookie, bar.item.id, 'SENT', 'IN_PREP')).status).toBe(200)
    expect((await move(w, w.boss.cookie, grill.item.id, 'IN_PREP', 'READY')).status).toBe(200)
    // Reassigning the station revokes access at once.
    await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [w.grill] })
    expect((await move(w, w.staff.kitchen.cookie, bar.item.id, 'IN_PREP', 'READY')).status).toBe(403)
    await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [] })
    const another = await fresh(w, 'SENT', { product: 'tea' })
    expect((await move(w, w.staff.kitchen.cookie, another.item.id, 'SENT', 'IN_PREP')).status).toBe(403) // no station at all
  })
})

describe('stale and retried transitions', () => {
  it('applies a retried transition once: the second request is a 409 that carries the current state', async () => {
    const w = await kitchenWorld()
    const { b, item } = await fresh(w, 'SENT')
    expect((await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'IN_PREP')).status).toBe(200)
    const retry = await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'IN_PREP')
    expect(retry.status).toBe(409)
    expect(retry.body.current).toEqual({ status: 'IN_PREP', billStatus: 'OPEN' })
    expect(await itemStatus(w, b.id, item.id)).toBe('IN_PREP')
    expect(await events(item.id)).toHaveLength(1)
  })

  it('lets only one of two devices win a race, and the loser sees what the winner did', async () => {
    const w = await kitchenWorld()
    const { item } = await fresh(w, 'SENT')
    const results = await Promise.all([move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'IN_PREP'), move(w, w.staff.supervisor.cookie, item.id, 'SENT', 'IN_PREP'), move(w, w.staff.cashier.cookie, item.id, 'SENT', 'CANCELED', 'salah')])
    const winners = results.filter(r => r.status === 200)
    expect(winners).toHaveLength(1)
    expect(results.filter(r => r.status === 409 || r.status === 403).length).toBe(2)
    expect(await events(item.id)).toHaveLength(1)
  })

  it('refuses a request whose expected state is no longer true, even when the move would be legal now', async () => {
    const w = await kitchenWorld()
    const { b, item } = await fresh(w, 'SENT')
    await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'IN_PREP')
    await move(w, w.staff.kitchen.cookie, item.id, 'IN_PREP', 'READY')
    const stale = await move(w, w.staff.supervisor.cookie, item.id, 'IN_PREP', 'READY') // this screen is behind
    expect(stale.status).toBe(409)
    expect(stale.body.current).toMatchObject({ status: 'READY' })
    expect((await move(w, w.staff.waiter.cookie, item.id, 'READY', 'DELIVERED')).status).toBe(200)
    expect(await itemStatus(w, b.id, item.id)).toBe('DELIVERED')
    expect((await events(item.id)).map(e => e.to_status)).toEqual(['IN_PREP', 'READY', 'DELIVERED'])
  })

  it('validates the body, and hides items of another outlet, company, or an unknown id', async () => {
    const w = await kitchenWorld()
    const { item } = await fresh(w, 'SENT')
    const url = (id: number, who = w.staff.kitchen.cookie, body: unknown = { from: 'SENT', to: 'IN_PREP' }) => status(w, who, id, body)
    for (const bad of [{}, { to: 'IN_PREP' }, { from: 'SENT' }, { from: 'NOPE', to: 'IN_PREP' }, { from: 'SENT', to: 'NOPE' }, { from: 'SENT', to: 'IN_PREP', extra: 1 }, { from: 'SENT', to: 'IN_PREP', reason: 5 }, { from: 5, to: 'IN_PREP' }]) {
      expect((await url(item.id, w.staff.kitchen.cookie, bad)).status).toBe(400)
    }
    expect((await url(9999)).status).toBe(404)
    expect((await api(`${base(w.a)}/items/abc/status`, w.staff.kitchen.cookie, 'POST', { from: 'SENT', to: 'IN_PREP' })).status).toBe(400)
    expect((await status(w, w.boss.cookie, item.id, { from: 'SENT', to: 'IN_PREP' }, w.b)).status).toBe(404) // the item belongs to outlet A, not B
    const rival = await rivalCompany(w.admin)
    expect((await status(w, rival.cookie, item.id, { from: 'SENT', to: 'IN_PREP' }, rival.outletId)).status).toBe(404)
    expect((await status(w, rival.cookie, item.id, { from: 'SENT', to: 'IN_PREP' })).status).toBe(404) // a stranger at outlet A
    expect((await api(`${base(w.a)}/items/${item.id}/status`, w.admin, 'POST', { from: 'SENT', to: 'IN_PREP' })).status).toBe(404) // starter admin has no restaurant access
    expect(await events(item.id)).toHaveLength(0)
  })
})

describe('submitting a bill', () => {
  it('sends every new line at once: kitchen lines to their station, skip-kitchen lines to ready, never to delivered', async () => {
    const w = await kitchenWorld()
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    await addItem(w, b.id, order(w, 'sate'))
    const sent = await submit(w, b.id)
    expect(sent.status).toBe(200)
    expect(sent.body.bill.items.map(i => i.status)).toEqual(['SENT', 'READY', 'SENT'])
    expect(sent.body.bill.items.every(i => i.sentAt !== null)).toBe(true)
    const [tea1, rice1] = sent.body.bill.items
    expect((await events(tea1.id))[0]).toMatchObject({ from_status: 'ADDED', to_status: 'SENT', actor_user_id: w.staff.cashier.id })
    expect((await events(rice1.id))[0]).toMatchObject({ from_status: 'ADDED', to_status: 'READY' })
    expect((await queue(w, w.boss.cookie)).body.items.map(i => i.name).sort()).toEqual(['Es Teh', 'Sate'])
    expect((await ready(w, w.staff.waiter.cookie)).body.groups.flatMap(g => g.items.map(i => i.name))).toEqual(['Nasi'])
    expect(await actions()).toContain('bill.submit')
  })

  it('submits only the lines that are still new, and answers 409 when there is nothing to send', async () => {
    const w = await kitchenWorld()
    const b = await bill(w)
    const first = (await addItem(w, b.id, tea(w))).body.bill.items[0]
    expect((await submit(w, b.id)).status).toBe(200)
    const retry = await submit(w, b.id)
    expect(retry.status).toBe(409)
    expect(await events(first.id)).toHaveLength(1)
    const later = (await addItem(w, b.id, order(w, 'sate'))).body.bill.items[1] // a postpaid bill takes more lines
    expect((await submit(w, b.id)).status).toBe(200)
    expect(await events(first.id)).toHaveLength(1)
    expect(await events(later.id)).toHaveLength(1)
    expect((await submit(w, (await bill(w)).id)).status).toBe(409) // empty bill
  })

  it('does nothing at all for a prepaid bill that is not settled, and everything once it is', async () => {
    const w = await kitchenWorld()
    const b = await bill(w, { serviceMode: 'PREPAID' })
    await addItem(w, b.id, tea(w))
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    const refused = await submit(w, b.id)
    expect(refused.status).toBe(409)
    expect((await getBill(w, b.id)).items.map(i => i.status)).toEqual(['ADDED', 'ADDED'])
    for (const line of (await getBill(w, b.id)).items) expect(await events(line.id)).toHaveLength(0)
    await setStatus('resto_bills', b.id, 'PAID')
    expect((await submit(w, b.id)).status).toBe(200)
    expect((await getBill(w, b.id)).items.map(i => i.status)).toEqual(['SENT', 'READY'])
  })

  it('sends each line once when two devices submit together', async () => {
    const w = await kitchenWorld()
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    const results = await Promise.all([submit(w, b.id), submit(w, b.id, w.staff.supervisor.cookie), submit(w, b.id, w.boss.cookie)])
    expect(results.map(r => r.status).sort()).toEqual([200, 409, 409])
    expect(await events((await getBill(w, b.id)).items[0].id)).toHaveLength(1)
  })

  it('is for cashier-level roles of the outlet, and refuses canceled bills', async () => {
    const w = await kitchenWorld()
    const b = await bill(w)
    await addItem(w, b.id, tea(w))
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await submit(w, b.id, who.cookie)).status).toBe(403)
    expect((await submit(w, b.id, w.boss.cookie, w.b)).status).toBe(404)
    expect((await submit(w, b.id, w.admin)).status).toBe(404)
    expect((await api(`${base(w.a)}/bills/${b.id}/submit`, w.staff.cashier.cookie, 'POST', { extra: 1 })).status).toBe(400)
    await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.cashier.cookie, 'POST', { reason: 'x' })
    expect((await submit(w, b.id)).status).toBe(409)
    expect((await getBill(w, b.id)).items.map(i => i.status)).toEqual(['CANCELED'])
  })
})

describe('canceling and voiding lines', () => {
  it('cancels a SENT line through the bill screen route when a reason is given, and then lets the bill be canceled', async () => {
    const w = await kitchenWorld()
    const { b, item } = await fresh(w, 'ADDED')
    await submit(w, b.id)
    const url = `${base(w.a)}/bills/${b.id}/items/${item.id}/cancel`
    expect((await api(url, w.staff.cashier.cookie, 'POST', {})).status).toBe(400) // a sent line needs a reason
    const canceled = await api<{ bill: Bill }>(url, w.staff.cashier.cookie, 'POST', { reason: 'pelanggan pergi' })
    expect(canceled.status).toBe(200)
    expect(canceled.body.bill).toMatchObject({ total: 0, itemCount: 0 })
    expect(canceled.body.bill.items[0]).toMatchObject({ status: 'CANCELED', statusReason: 'pelanggan pergi' })
    expect((await audit()).find(r => r.action === 'item.cancel')).toMatchObject({ reason: 'pelanggan pergi' })
    expect((await queue(w, w.boss.cookie)).body.items).toEqual([]) // gone from the kitchen queue
    expect((await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.cashier.cookie, 'POST', {})).status).toBe(200)
  })

  it('removes the amount of a void before settlement from the total, audited with the reason', async () => {
    const w = await kitchenWorld()
    const b = await bill(w)
    await addItem(w, b.id, order(w, 'sate'))
    await addItem(w, b.id, tea(w))
    await submit(w, b.id)
    const [sate, teh] = (await getBill(w, b.id)).items
    await move(w, w.kitchen2.cookie, sate.id, 'SENT', 'IN_PREP')
    expect((await move(w, w.staff.cashier.cookie, sate.id, 'IN_PREP', 'VOID', 'gosong')).status).toBe(403)
    expect((await getBill(w, b.id)).total).toBe(28000)
    expect((await move(w, w.staff.supervisor.cookie, sate.id, 'IN_PREP', 'VOID', 'gosong')).status).toBe(200)
    const after = await getBill(w, b.id)
    expect(after).toMatchObject({ total: 8000, itemCount: 1, status: 'OPEN' })
    expect(after.items[0]).toMatchObject({ status: 'VOID', statusReason: 'gosong' })
    expect((await audit()).find(r => r.action === 'item.void')).toMatchObject({ entity: 'bill_item', entity_id: String(sate.id), reason: 'gosong', outlet_id: w.a, detail: `${b.number}: Sate ×1` })
    expect((await events(sate.id)).at(-1)).toMatchObject({ to_status: 'VOID', settled: 0 })
    expect(teh.status).toBe('SENT')
  })

  it('voids a SENT prepaid line after settlement (AC-16): supervisor only, flagged as a paid void, the bill stays PAID and can finish', async () => {
    const w = await kitchenWorld()
    const b = await bill(w, { serviceMode: 'PREPAID' })
    await addItem(w, b.id, tea(w))
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    await setStatus('resto_bills', b.id, 'PAID')
    await submit(w, b.id)
    const [teh, rice] = (await getBill(w, b.id)).items
    expect(teh.status).toBe('SENT')
    expect((await move(w, w.staff.cashier.cookie, teh.id, 'SENT', 'VOID', 'salah')).status).toBe(403)
    expect((await move(w, w.staff.kitchen.cookie, teh.id, 'SENT', 'VOID', 'salah')).status).toBe(403)
    expect((await move(w, w.staff.supervisor.cookie, teh.id, 'SENT', 'VOID')).status).toBe(400) // reason required
    const voided = await move(w, w.staff.supervisor.cookie, teh.id, 'SENT', 'VOID', 'dapur kehabisan es')
    expect(voided.status).toBe(200)
    const after = await getBill(w, b.id)
    expect(after.status).toBe('PAID')
    expect(after.items[0]).toMatchObject({ status: 'VOID', statusReason: 'dapur kehabisan es' })
    const row = (await audit()).find(r => r.action === 'item.void_paid')
    expect(row).toMatchObject({ entity_id: String(teh.id), reason: 'dapur kehabisan es' })
    expect((await events(teh.id)).at(-1)).toMatchObject({ to_status: 'VOID', settled: 1, actor_user_id: w.staff.supervisor.id })
    expect((await queue(w, w.boss.cookie)).body.items).toEqual([]) // the kitchen stops working on it
    expect((await move(w, w.staff.waiter.cookie, rice.id, 'READY', 'DELIVERED')).status).toBe(200) // the rest of the bill still completes
    expect((await getBill(w, b.id)).items.map(i => i.status)).toEqual(['VOID', 'DELIVERED'])
  })

  it('voids a delivered line before payment: it leaves the total, and the emptied bill can be canceled', async () => {
    const w = await kitchenWorld()
    const { b, item } = await fresh(w, 'DELIVERED')
    const voided = await move(w, w.staff.supervisor.cookie, item.id, 'DELIVERED', 'VOID', 'makanan dikembalikan')
    expect(voided.status).toBe(200)
    expect(await getBill(w, b.id)).toMatchObject({ total: 0, itemCount: 0, status: 'OPEN' })
    expect((await audit()).find(r => r.action === 'item.void')).toMatchObject({ entity_id: String(item.id), reason: 'makanan dikembalikan' })
    expect((await api(`${base(w.a)}/bills/${b.id}/cancel`, w.staff.supervisor.cookie, 'POST', { reason: 'semua dikembalikan' })).status).toBe(200)
  })

  it('refuses to void or cancel a line that is canceled, voided, or delivered and paid for', async () => {
    const w = await kitchenWorld()
    for (const state of ['DELIVERED', 'CANCELED', 'VOID']) {
      const { b, item } = await fresh(w, state, { paid: true })
      for (const to of ['VOID', 'CANCELED']) expect((await move(w, w.boss.cookie, item.id, state, to, 'x')).status).toBe(409)
      expect(await itemStatus(w, b.id, item.id)).toBe(state)
    }
  })
})

describe('the kitchen queue', () => {
  it('shows an assigned station its submitted and in-preparation lines, oldest submission first, with no prices', async () => {
    const w = await kitchenWorld()
    const table1 = await table(w, 'T1')
    const first = await bill(w, { tableId: table1.id, customerName: 'Ani' })
    const second = await bill(w, { serviceType: 'TAKEAWAY' })
    await addItem(w, first.id, tea(w, { modifierIds: [w.gula, w.boba], note: 'less ice', qty: 2 }))
    await addItem(w, second.id, tea(w))
    await submit(w, second.id)
    await submit(w, first.id)
    const lines = await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM resto_bill_items ORDER BY id').toArray())
    // The second bill's line was submitted before the first's, whatever their ids say.
    await inMain(sql => { sql.exec("UPDATE resto_bill_items SET sent_at = '2026-11-12T10:00:00.000Z' WHERE id = ?", lines[1].id); sql.exec("UPDATE resto_bill_items SET sent_at = '2026-11-12T10:05:00.000Z' WHERE id = ?", lines[0].id) })
    await move(w, w.staff.kitchen.cookie, lines[0].id, 'SENT', 'IN_PREP')
    const result = await queue(w, w.staff.kitchen.cookie)
    expect(result.status).toBe(200)
    expect(result.body.stations).toEqual([{ id: w.bar, name: 'Bar' }])
    expect(result.body.items.map(i => [i.billNumber, i.status])).toEqual([[second.number, 'SENT'], [first.number, 'IN_PREP']])
    expect(result.body.items[1]).toMatchObject({ billId: first.id, serviceType: 'DINE_IN', tableLabel: 'T1', customerName: 'Ani', name: 'Es Teh', qty: 2, note: 'less ice', modifiers: ['Gula', 'Boba'], stationId: w.bar, stationName: 'Bar', sentAt: '2026-11-12T10:05:00.000Z' })
    expect(result.body.items[0]).toMatchObject({ serviceType: 'TAKEAWAY', tableLabel: null })
    expect(JSON.stringify(result.body)).not.toMatch(/price|total|Price|Total/)
  })

  it('leaves out lines that are new, ready, delivered, canceled, voided, or skip the kitchen', async () => {
    const w = await kitchenWorld()
    const ids: number[] = []
    for (const state of ['ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID']) ids.push((await fresh(w, state)).item.id)
    await fresh(w, 'READY', { product: 'rice' })
    expect((await queue(w, w.staff.kitchen.cookie)).body.items.map(i => i.id)).toEqual([ids[1], ids[2]])
  })

  it('shows each kitchen account only its own stations, and every station to a supervisor or admin, who may filter', async () => {
    const w = await kitchenWorld()
    const bar = (await fresh(w, 'SENT', { product: 'tea' })).item.id
    const grill = (await fresh(w, 'SENT', { product: 'sate' })).item.id
    expect((await queue(w, w.staff.kitchen.cookie)).body.items.map(i => i.id)).toEqual([bar])
    expect((await queue(w, w.kitchen2.cookie)).body.items.map(i => i.id)).toEqual([grill])
    for (const who of [w.staff.supervisor, w.boss]) {
      const all = await queue(w, who.cookie)
      expect(all.body.items.map(i => i.id)).toEqual([bar, grill])
      expect(all.body.stations.map(s => s.name)).toEqual(['Bar', 'Dapur', 'Grill']) // Dapur: every outlet starts with it
      expect((await queue(w, who.cookie, `?stationId=${w.grill}`)).body.items.map(i => i.id)).toEqual([grill])
    }
    expect((await queue(w, w.staff.kitchen.cookie, `?stationId=${w.bar}`)).body.items.map(i => i.id)).toEqual([bar])
    expect((await queue(w, w.staff.kitchen.cookie, `?stationId=${w.grill}`)).status).toBe(403) // another station of this outlet
    const otherStation = await make<{ id: number }>(w.boss.cookie, `${base(w.b)}/stations`, { name: 'Bar' })
    expect((await queue(w, w.boss.cookie, `?stationId=${otherStation.id}`)).status).toBe(404) // a station of outlet B
    expect((await queue(w, w.boss.cookie, '?stationId=abc')).status).toBe(400)
    await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [] })
    expect((await queue(w, w.staff.kitchen.cookie)).body).toEqual({ stations: [], items: [], twoStepKitchen: true })
  })

  it('is closed to cashiers and waiters, and to other outlets and companies', async () => {
    const w = await kitchenWorld()
    await fresh(w, 'SENT')
    for (const who of [w.staff.cashier, w.staff.waiter]) expect((await queue(w, who.cookie)).status).toBe(403)
    expect((await queue(w, w.boss.cookie, '', w.b)).body.items).toEqual([]) // outlet B has nothing of A's
    expect((await queue(w, w.staff.kitchen.cookie, '', w.b)).status).toBe(404)
    expect((await queue(w, w.admin)).status).toBe(404)
    const rival = await rivalCompany(w.admin)
    expect((await queue(w, rival.cookie)).status).toBe(404)
  })
})

describe('the waiter ready list', () => {
  it('groups ready lines by table, and by bill for takeaway and for dine-in without a table, oldest first', async () => {
    const w = await kitchenWorld()
    const t1 = await table(w, 'T1')
    const a = await fresh(w, 'READY', { tableId: t1.id })
    const b = await fresh(w, 'READY', { tableId: t1.id, product: 'rice' }) // a second bill at the same table
    const c = await fresh(w, 'READY', { serviceType: 'TAKEAWAY' })
    const d = await fresh(w, 'READY')
    await fresh(w, 'SENT', { tableId: t1.id }) // not ready yet
    await inMain(sql => { for (const [item, at] of [[c.item.id, '10:00'], [a.item.id, '10:01'], [d.item.id, '10:02'], [b.item.id, '10:03']] as const) sql.exec('UPDATE resto_bill_items SET status_changed_at = ? WHERE id = ?', `2026-11-12T${at}:00.000Z`, item) })
    const result = await ready(w, w.staff.waiter.cookie)
    expect(result.status).toBe(200)
    expect(result.body.groups.map(g => [g.kind, g.tableLabel, g.billNumber, g.items.map(i => i.id)])).toEqual([
      ['BILL', null, c.b.number, [c.item.id]],
      ['TABLE', 'T1', null, [a.item.id, b.item.id]],
      ['BILL', null, d.b.number, [d.item.id]],
    ])
    expect(result.body.groups[1].items.map(i => i.billNumber)).toEqual([a.b.number, b.b.number])
    expect(result.body.groups[1].items[0]).toMatchObject({ name: 'Es Teh', qty: 1, stationName: 'Bar', modifiers: ['Gula'], statusChangedAt: '2026-11-12T10:01:00.000Z' })
    expect(JSON.stringify(result.body)).not.toMatch(/price|total|Price|Total/)
  })

  it('drops a line from the list once it is delivered, item by item, and never delivers anything by itself', async () => {
    const w = await kitchenWorld()
    const b = await bill(w)
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    await addItem(w, b.id, { productId: w.rice, qty: 2 })
    await submit(w, b.id)
    const items = (await getBill(w, b.id)).items
    expect((await ready(w, w.staff.waiter.cookie)).body.groups[0].items).toHaveLength(2)
    await move(w, w.staff.waiter.cookie, items[0].id, 'READY', 'DELIVERED')
    expect((await ready(w, w.staff.waiter.cookie)).body.groups[0].items.map(i => i.id)).toEqual([items[1].id])
    await setStatus('resto_bills', b.id, 'PAID') // taking payment delivers nothing
    expect((await ready(w, w.staff.waiter.cookie)).body.groups[0].items.map(i => i.id)).toEqual([items[1].id])
  })

  it('is for waiters and cashier-level roles of this outlet only', async () => {
    const w = await kitchenWorld()
    await fresh(w, 'READY')
    for (const who of [w.staff.waiter, w.staff.cashier, w.staff.supervisor, w.boss]) expect((await ready(w, who.cookie)).body.groups).toHaveLength(1)
    expect((await ready(w, w.staff.kitchen.cookie)).status).toBe(403)
    expect((await ready(w, w.boss.cookie, w.b)).body.groups).toEqual([])
    expect((await ready(w, w.staff.waiter.cookie, w.b)).status).toBe(404)
    expect((await ready(w, w.admin)).status).toBe(404)
  })
})

describe('splitting a bill', () => {
  const split = (w: FW, billId: number, body: Record<string, unknown>, cookie = w.staff.cashier.cookie, outletId = w.a) =>
    api<{ bill: Bill; source: Bill; error?: string }>(`${base(outletId)}/bills/${billId}/split`, cookie, 'POST', { key: `split-${Math.random().toString(36).slice(2, 12)}`, ...body })
  const counts = () => inMain(sql => ({ bills: sql.exec('SELECT 1 FROM resto_bills').toArray().length, items: sql.exec('SELECT bill_id, id, status FROM resto_bill_items ORDER BY id').toArray(), events: sql.exec('SELECT 1 FROM resto_item_events').toArray().length, audit: sql.exec('SELECT 1 FROM resto_audit').toArray().length }))

  /** Table T1, postpaid: Es Teh (SENT), Nasi (READY), Sate (ADDED). */
  async function threeLines(w: FW) {
    const t1 = await table(w, 'T1')
    const b = await bill(w, { tableId: t1.id, customerName: 'Rombongan' })
    await addItem(w, b.id, tea(w))
    await addItem(w, b.id, { productId: w.rice, qty: 1 })
    await submit(w, b.id)
    await addItem(w, b.id, order(w, 'sate'))
    return { b, t1, items: (await getBill(w, b.id)).items }
  }

  it('moves whole lines to a new numbered bill with identity, state, and kitchen work intact, conserving the total (AC-07)', async () => {
    const w = await kitchenWorld()
    const { b, t1, items } = await threeLines(w)
    const before = await getBill(w, b.id)
    const eventsBefore = await inMain(sql => sql.exec('SELECT 1 FROM resto_item_events').toArray().length)
    const result = await split(w, b.id, { itemIds: [items[1].id, items[2].id] })
    expect(result.status).toBe(201)
    const { bill: created, source } = result.body
    expect(created.id).not.toBe(b.id)
    expect(created.number).toBe(b.number.replace(/\d{4}$/, '0002'))
    expect(created).toMatchObject({ status: 'OPEN', serviceType: 'DINE_IN', serviceMode: 'POSTPAID', tableId: t1.id, customerName: '' })
    expect(created.items.map(i => [i.id, i.status, i.name])).toEqual([[items[1].id, 'READY', 'Nasi'], [items[2].id, 'ADDED', 'Sate']])
    expect(created.items[0]).toMatchObject(items[1] as object)
    expect(source.items.map(i => [i.id, i.status])).toEqual([[items[0].id, 'SENT']])
    expect(source.total + created.total).toBe(before.total)
    expect(created.total).toBe(35000)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_item_events').toArray().length)).toBe(eventsBefore) // no new kitchen tickets
    expect((await queue(w, w.boss.cookie)).body.items.map(i => i.id)).toEqual([items[0].id]) // still once, in the same queue
    expect((await audit()).find(r => r.action === 'bill.split')).toMatchObject({ entity: 'bill', entity_id: String(created.id), outlet_id: w.a, detail: `${b.number} → ${created.number}: 2 item` })
    expect((await ready(w, w.staff.waiter.cookie)).body.groups[0]).toMatchObject({ kind: 'TABLE', tableLabel: 'T1' }) // both bills share the table
  })

  it('may leave the table behind, and a takeaway split stays without one', async () => {
    const w = await kitchenWorld()
    const { b, items } = await threeLines(w)
    const loose = await split(w, b.id, { itemIds: [items[2].id], keepTable: false })
    expect(loose.body.bill.tableId).toBeNull()
    const takeaway = await fresh(w, 'ADDED', { serviceType: 'TAKEAWAY' })
    await addItem(w, takeaway.b.id, tea(w))
    const moved = await split(w, takeaway.b.id, { itemIds: [takeaway.item.id] })
    expect(moved.status).toBe(201)
    expect(moved.body.bill).toMatchObject({ serviceType: 'TAKEAWAY', tableId: null })
  })

  it('is idempotent per operation key: the retry returns the same new bill, another request with the key conflicts', async () => {
    const w = await kitchenWorld()
    const { b, items } = await threeLines(w)
    const body = { key: 'split-key-0001', itemIds: [items[2].id] }
    const first = await split(w, b.id, body)
    const retry = await split(w, b.id, body)
    expect(first.status).toBe(201)
    expect(retry.status).toBe(200)
    expect(retry.body.bill.id).toBe(first.body.bill.id)
    expect((await counts()).bills).toBe(2)
    expect((await split(w, b.id, { ...body, itemIds: [items[1].id] })).status).toBe(409)
    expect((await split(w, b.id, { ...body, keepTable: false })).status).toBe(409)
    expect((await counts()).bills).toBe(2)
    expect((await getBill(w, b.id)).items.map(i => i.id)).toEqual([items[0].id, items[1].id])
  })

  it('may move a delivered line, which keeps its state', async () => {
    const w = await kitchenWorld()
    const { b, items } = await threeLines(w)
    await move(w, w.staff.waiter.cookie, items[1].id, 'READY', 'DELIVERED')
    const result = await split(w, b.id, { itemIds: [items[1].id] })
    expect(result.status).toBe(201)
    expect(result.body.bill.items[0]).toMatchObject({ id: items[1].id, status: 'DELIVERED' })
  })

  it('refuses every invalid split without changing anything', async () => {
    const w = await kitchenWorld()
    const { b, items } = await threeLines(w)
    const other = await bill(w)
    const otherItem = (await addItem(w, other.id, tea(w))).body.bill.items[0]
    const gone = (await addItem(w, b.id, tea(w))).body.bill.items[3]
    await api(`${base(w.a)}/bills/${b.id}/items/${gone.id}/cancel`, w.staff.cashier.cookie, 'POST', {})
    const voided = (await addItem(w, b.id, tea(w))).body.bill.items[4]
    await setStatus('resto_bill_items', voided.id, 'VOID')
    const before = await counts()
    const cases: [string, Record<string, unknown>, number][] = [
      ['empty selection', { itemIds: [] }, 400],
      ['duplicate ids', { itemIds: [items[2].id, items[2].id] }, 400],
      ['malformed ids', { itemIds: ['a'] }, 400],
      ['no ids', {}, 400],
      ['unknown field', { itemIds: [items[2].id], quantity: 1 }, 400],
      ['bad keepTable', { itemIds: [items[2].id], keepTable: 'yes' }, 400],
      ['bad key', { key: 'short', itemIds: [items[2].id] }, 400],
      ['unknown item', { itemIds: [999999] }, 404],
      ['item of another bill', { itemIds: [otherItem.id] }, 404],
      ['canceled item', { itemIds: [gone.id] }, 409],
      ['voided item', { itemIds: [voided.id] }, 409],
      ['everything active', { itemIds: items.map(i => i.id) }, 409],
    ]
    for (const [label, body, expected] of cases) {
      const result = await split(w, b.id, body)
      expect([label, result.status]).toEqual([label, expected])
    }
    expect(await counts()).toEqual(before)
    // A bill with a single active line cannot give it away: that would leave the source empty.
    expect((await split(w, other.id, { itemIds: [otherItem.id] })).status).toBe(409)
    expect(await counts()).toEqual(before)
  })

  it('refuses a bill that is paid or canceled, a bill or item of another outlet, and weak roles', async () => {
    const w = await kitchenWorld()
    const { b, items } = await threeLines(w)
    const rival = await rivalCompany(w.admin)
    const before = await counts()
    for (const who of [w.staff.waiter, w.staff.kitchen]) expect((await split(w, b.id, { itemIds: [items[2].id] }, who.cookie)).status).toBe(403)
    expect((await split(w, b.id, { itemIds: [items[2].id] }, w.boss.cookie, w.b)).status).toBe(404)
    expect((await split(w, b.id, { itemIds: [items[2].id] }, w.admin)).status).toBe(404)
    expect((await split(w, b.id, { itemIds: [items[2].id] }, rival.cookie)).status).toBe(404)
    expect((await split(w, 999999, { itemIds: [items[2].id] })).status).toBe(404)
    await setStatus('resto_bills', b.id, 'PAID')
    expect((await split(w, b.id, { itemIds: [items[2].id] })).status).toBe(409)
    await setStatus('resto_bills', b.id, 'CANCELED')
    expect((await split(w, b.id, { itemIds: [items[2].id] })).status).toBe(409)
    expect(await counts()).toEqual(before)
  })

  it('cannot move a line to a bill of another outlet even by direct SQL', async () => {
    const w = await kitchenWorld()
    const { items } = await threeLines(w)
    const foreign = await newBill(w, w.boss.cookie, {}, w.b)
    await expect(inMain(sql => { sql.exec('UPDATE resto_bill_items SET bill_id = ? WHERE id = ?', foreign.body.bill.id, items[0].id) })).rejects.toThrow()
  })
})

describe('what unfinished kitchen work locks', () => {
  it('blocks archiving a station while a line for it is sent, in preparation, or ready, and allows it once delivered', async () => {
    const w = await kitchenWorld()
    const { item } = await fresh(w, 'ADDED')
    await api(`${base(w.a)}/menu/${w.tea}`, w.boss.cookie, 'PUT', { published: false })
    const archive = () => api(`${base(w.a)}/stations/${w.bar}`, w.boss.cookie, 'PUT', { active: false })
    for (const [from, to] of [['ADDED', 'SENT'], ['SENT', 'IN_PREP'], ['IN_PREP', 'READY']]) {
      await move(w, w.boss.cookie, item.id, from, to)
      expect([to, (await archive()).status]).toEqual([to, 409])
    }
    await move(w, w.boss.cookie, item.id, 'READY', 'DELIVERED')
    expect((await archive()).status).toBe(200)
  })
})

describe('the whole postpaid dine-in run up to delivery (AC-05, AC-14)', () => {
  it('shows each device the submitted order and every change without any action of its own, each step once with its actor', async () => {
    const w = await kitchenWorld()
    const t1 = await table(w, 'T1')
    const b = await bill(w, { tableId: t1.id })
    await addItem(w, b.id, tea(w))
    await submit(w, b.id)
    // The kitchen device just reads: the order is there.
    const queued = (await queue(w, w.staff.kitchen.cookie)).body.items
    expect(queued.map(i => [i.billNumber, i.tableLabel, i.status])).toEqual([[b.number, 'T1', 'SENT']])
    const id = queued[0].id
    await move(w, w.staff.kitchen.cookie, id, 'SENT', 'IN_PREP')
    expect((await queue(w, w.staff.supervisor.cookie)).body.items[0].status).toBe('IN_PREP') // a second screen sees it
    await move(w, w.staff.kitchen.cookie, id, 'IN_PREP', 'READY')
    expect((await queue(w, w.staff.kitchen.cookie)).body.items).toEqual([]) // ready lines leave the production queue
    const waiting = (await ready(w, w.staff.waiter.cookie)).body.groups
    expect(waiting.map(g => [g.kind, g.tableLabel, g.items.map(i => i.id)])).toEqual([['TABLE', 'T1', [id]]])
    await move(w, w.staff.waiter.cookie, id, 'READY', 'DELIVERED')
    expect((await ready(w, w.staff.waiter.cookie)).body.groups).toEqual([])
    const log = await events(id)
    expect(log.map(e => [e.from_status, e.to_status, e.actor_user_id])).toEqual([
      ['ADDED', 'SENT', w.staff.cashier.id], ['SENT', 'IN_PREP', w.staff.kitchen.id], ['IN_PREP', 'READY', w.staff.kitchen.id], ['READY', 'DELIVERED', w.staff.waiter.id],
    ])
    expect([...log.map(e => e.at)].sort()).toEqual(log.map(e => e.at)) // in time order
    const delivered = (await getBill(w, b.id)).items[0]
    expect(delivered).toMatchObject({ status: 'DELIVERED' })
    expect(delivered.statusChangedAt).toBe(log[3].at)
    // The bill is still on the table until it is settled and closed (step 7).
    expect((await api<{ bills: Bill[] }>(`${base(w.a)}/bills`, w.staff.cashier.cookie)).body.bills.map(x => x.id)).toEqual([b.id])
  })

  it('shows a failed refresh as a failure: a request without a session is rejected, never an empty list', async () => {
    const w = await kitchenWorld()
    await fresh(w, 'SENT')
    expect((await api(`${base(w.a)}/queue`, '')).status).toBe(401)
    expect((await api(`${base(w.a)}/ready`, '')).status).toBe(401)
  })
})

describe('integrity in the database', () => {
  it('keeps the item history append-only and tied to a real line', async () => {
    const w = await kitchenWorld()
    const { item } = await fresh(w, 'SENT')
    await move(w, w.staff.kitchen.cookie, item.id, 'SENT', 'IN_PREP')
    await move(w, w.staff.supervisor.cookie, item.id, 'IN_PREP', 'VOID', 'gosong') // only cancellations and voids are rows
    await inMain(sql => {
      expect(() => sql.exec("UPDATE resto_item_events SET to_status = 'READY'")).toThrow()
      expect(() => sql.exec('DELETE FROM resto_item_events')).toThrow()
      expect(() => sql.exec("INSERT INTO resto_item_events (item_id, from_status, to_status, actor_user_id, at, settled) VALUES (999999, 'SENT', 'IN_PREP', 1, 'x', 0)")).toThrow()
      expect(() => sql.exec("INSERT INTO resto_item_events (item_id, from_status, to_status, actor_user_id, at, settled) VALUES (?, 'SENT', 'FLYING', 1, 'x', 0)", item.id)).toThrow()
    })
    expect((await events(item.id)).map(e => e.to_status)).toEqual(['IN_PREP', 'VOID'])
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_item_events').toArray().length)).toBe(1)
  })
})
