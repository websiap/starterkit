import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { LabelSet, OrderLabel } from './label'
import type { AdminOrder, OrderSummary } from './order'
import type { SalesReport } from './report'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = '/api/admin/shopkit/order-labels'
const produksi = { name: 'Produksi', statuses: [{ id: null, name: 'Antri', color: 'gray' }, { id: null, name: 'Dijahit', color: 'blue' }, { id: null, name: 'Selesai', color: 'green' }], defaultIndex: 0 }
const listed = async (query: string) => (await (await call(`/api/admin/shopkit/orders?${query}`, { cookie: admin })).json<ListPage<OrderSummary>>()).items.map((o) => o.number)

describe('Order Custom Labels', () => {
  it('keeps label sets: unique names, statuses with colours, one default', async () => {
    expect((await call(api, { method: 'POST', cookie: admin, body: { name: '', statuses: [], defaultIndex: 3 } })).status).toBe(422)
    expect(await (await call(api, { method: 'POST', cookie: admin, body: { ...produksi, statuses: [{ name: 'A', color: 'gold' }] } })).json())
      .toEqual({ errors: { statuses: expect.any(String) } })
    const set = await (await call(api, { method: 'POST', cookie: admin, body: produksi })).json<LabelSet>()
    expect(set).toMatchObject({ name: 'Produksi', statuses: [{ name: 'Antri', color: 'gray', isDefault: true }, { name: 'Dijahit', isDefault: false }, { name: 'Selesai' }] })
    expect((await call(api, { method: 'POST', cookie: admin, body: { ...produksi, name: 'produksi' } })).status).toBe(422)
    expect((await call(api)).status).toBe(401)
  })

  it('gives orders the default, lets staff set a status, and filters the order list and the report by it', async () => {
    const { order } = await readyStore(admin, 20)
    const a = await order(1)
    const b = await order(1, '203.0.113.51')
    const set = await (await call(api, { method: 'POST', cookie: admin, body: produksi })).json<LabelSet>()
    const [antri, dijahit, selesai] = set.statuses.map((s) => s.id) as [number, number, number]

    const detail = async (number: string) => (await (await call(`/api/admin/shopkit/orders/${number}`, { cookie: admin })).json<AdminOrder>())
    expect((await detail(a.number)).labels).toEqual([{ setId: set.id, statusId: antri }])

    const labelled = await call(`/api/admin/shopkit/orders/${b.number}/label`, { method: 'POST', cookie: admin, body: { statusId: dijahit } })
    expect(await labelled.json<OrderLabel[]>()).toEqual([{ setId: set.id, statusId: dijahit }])
    expect((await detail(b.number)).events.at(-1)).toMatchObject({ type: 'label', detail: 'Produksi: Dijahit', actor: 'owner' })
    expect((await call(`/api/admin/shopkit/orders/${b.number}/label`, { method: 'POST', cookie: admin, body: { statusId: 999 } })).status).toBe(404)

    expect(await listed(`label=${dijahit}`)).toEqual([b.number])
    expect(await listed(`label=${antri}`)).toEqual([a.number])
    const report = async (label: number) => (await (await call(`/api/admin/shopkit/reports/sales?payment=all&label=${label}`, { cookie: admin })).json<SalesReport>()).totals.orders
    expect([await report(antri), await report(dijahit), await report(selesai)]).toEqual([1, 1, 0])
    const exported = await (await call(`/api/admin/shopkit/export/orders?label=${dijahit}`, { cookie: admin })).text()
    expect(exported.trimEnd().split('\r\n')).toEqual([expect.stringMatching(/;Label$/), expect.stringMatching(new RegExp(`^${b.number};.*;Produksi: Dijahit$`))])

    // Editing keeps the ids still listed; an order on a removed status falls back to the new default.
    const edited = await (await call(`${api}/${set.id}`, { method: 'PUT', cookie: admin, body: {
      name: 'Produksi', statuses: [{ id: selesai, name: 'Beres', color: 'green' }, { id: antri, name: 'Antri', color: 'gray' }], defaultIndex: 1,
    } })).json<LabelSet>()
    expect(edited.statuses.map((s) => [s.id, s.name, s.isDefault])).toEqual([[selesai, 'Beres', false], [antri, 'Antri', true]])
    expect((await detail(b.number)).labels).toEqual([{ setId: set.id, statusId: antri }])
    expect((await (await call(`/api/admin/shopkit/orders?label=${antri}`, { cookie: admin })).json<ListPage<OrderSummary>>()).items[0]!.labels).toEqual([antri])

    expect((await call(`${api}/${set.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await detail(a.number)).labels).toEqual([])
    expect((await call(`${api}/${set.id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
  })
})
