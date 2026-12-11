import { describe, expect, it } from 'vitest'
import { bootstrapAdmin } from '../../../tests/helpers'
import { api, createOutlet, inMain, member, openShift } from './test-helpers'

// The first-run wizard and the setup checklist (SPEC "Onboarding and navigation" rev 2, AC-17).

type Company = { id: number; name: string }
const count = (table: string) => inMain(sql => sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).one().n)
const startCompany = (cookie: string, name = 'Warung Bu Sri') => api<{ company: Company; error?: string }>('/api/resto/setup/company', cookie, 'POST', { name })
const ITEMS = [
  { name: 'Nasi Goreng', category: 'Makanan', price: 20000 },
  { name: 'Mie Goreng', category: 'Makanan', price: 18000 },
  { name: 'Es Teh', category: 'Minuman', price: 5000, skipKitchen: true },
]

describe('the setup wizard (AC-17)', () => {
  it('takes a starter administrator from an empty database to a first settled order', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await api<{ companies: unknown[] }>('/api/resto/me', cookie)).body.companies).toEqual([])
    const company = await startCompany(cookie)
    expect(company.status).toBe(201)
    const outletId = await createOutlet(cookie, company.body.company.id, 'WBS', 'Pusat')
    expect((await api(`/api/resto/outlets/${outletId}/quick-menu`, cookie, 'POST', { items: ITEMS })).status).toBe(200)
    expect((await api<{ created: number }>(`/api/resto/outlets/${outletId}/tables/bulk`, cookie, 'POST', { count: 4 })).body.created).toBe(4)

    const menu = await inMain(sql => sql.exec<{ name: string; price: number; published: number; station: string | null; skip: number }>(
      `SELECT p.name, m.price, m.published, s.name AS station, m.skip_kitchen AS skip FROM resto_menu_items m JOIN resto_products p ON p.id = m.product_id
       LEFT JOIN resto_stations s ON s.id = m.station_id WHERE m.outlet_id = ? ORDER BY p.name`, outletId).toArray())
    expect(menu).toEqual([
      { name: 'Es Teh', price: 5000, published: 1, station: null, skip: 1 },
      { name: 'Mie Goreng', price: 18000, published: 1, station: 'Dapur', skip: 0 },
      { name: 'Nasi Goreng', price: 20000, published: 1, station: 'Dapur', skip: 0 },
    ])
    const before = (await api<{ checklist: Record<string, boolean> }>(`/api/resto/outlets/${outletId}/checklist`, cookie)).body.checklist
    expect(before).toEqual({ menu: true, tables: true, staff: false, receipt: false, firstSale: false })

    const productId = (await inMain(sql => sql.exec<{ id: number }>("SELECT id FROM resto_products WHERE name = 'Nasi Goreng'").one())).id
    expect((await openShift(cookie, outletId)).status).toBe(201)
    const order = await api<{ bill: { id: number } }>(`/api/resto/outlets/${outletId}/orders`, cookie, 'POST', { key: 'wizard-first-order', serviceType: 'TAKEAWAY', item: { productId, qty: 1 } })
    expect(order.status).toBe(201)
    const paid = await api<{ bill: { status: string } }>(`/api/resto/outlets/${outletId}/bills/${order.body.bill.id}/pay`, cookie, 'POST', { key: 'wizard-first-pay', payments: [{ method: 'CASH', amount: 20000 }] })
    expect([paid.status, paid.body.bill.status]).toEqual([201, 'PAID'])
    expect((await api<{ checklist: Record<string, boolean> }>(`/api/resto/outlets/${outletId}/checklist`, cookie)).body.checklist.firstSale).toBe(true)
  })

  it('creates nothing twice when a step is repeated', async () => {
    const { cookie } = await bootstrapAdmin()
    const first = await startCompany(cookie)
    const again = await startCompany(cookie, 'warung bu sri')
    expect([again.status, again.body.company.id]).toEqual([200, first.body.company.id])
    expect(await count('resto_companies')).toBe(1)
    const outletId = await createOutlet(cookie, first.body.company.id, 'WBS', 'Pusat')
    for (let i = 0; i < 2; i++) {
      expect((await api(`/api/resto/outlets/${outletId}/quick-menu`, cookie, 'POST', { items: ITEMS })).status).toBe(200)
      await api(`/api/resto/outlets/${outletId}/tables/bulk`, cookie, 'POST', { count: 4 })
    }
    expect(await count('resto_products')).toBe(3)
    expect(await count('resto_categories')).toBe(2)
    expect(await count('resto_menu_items')).toBe(3)
    expect(await count('resto_tables')).toBe(4)
    expect((await api<{ created: number }>(`/api/resto/outlets/${outletId}/tables/bulk`, cookie, 'POST', { count: 6 })).body.created).toBe(2)
  })

  it('keeps the business step for starter administrators, in the API too', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const stranger = await member(admin, 'stranger')
    expect((await startCompany(stranger.cookie)).status).toBe(403)
    expect(await count('resto_companies')).toBe(0)
    expect((await startCompany(admin, '')).status).toBe(400)
  })

  it('writes the whole menu or none of it, and only for company admins of the outlet', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const company = await startCompany(admin)
    const outletId = await createOutlet(admin, company.body.company.id, 'WBS', 'Pusat')
    const bad = [...ITEMS, { name: 'Nasi Goreng', price: 1 }]
    expect((await api(`/api/resto/outlets/${outletId}/quick-menu`, admin, 'POST', { items: bad })).status).toBe(400)
    // No kitchen at all: the kitchen-bound rows cannot be sold, so nothing is written.
    await inMain(sql => { sql.exec('UPDATE resto_stations SET active = 0 WHERE outlet_id = ?', outletId) })
    expect((await api(`/api/resto/outlets/${outletId}/quick-menu`, admin, 'POST', { items: ITEMS })).status).toBe(409)
    expect([await count('resto_products'), await count('resto_categories'), await count('resto_menu_items')]).toEqual([0, 0, 0])
    const stranger = await member(admin, 'stranger')
    expect((await api(`/api/resto/outlets/${outletId}/quick-menu`, stranger.cookie, 'POST', { items: ITEMS })).status).toBe(404)
    expect((await api(`/api/resto/outlets/${outletId}/tables/bulk`, stranger.cookie, 'POST', { count: 2 })).status).toBe(404)
    expect((await api(`/api/resto/outlets/${outletId}/checklist`, stranger.cookie)).status).toBe(404)
    expect((await api(`/api/resto/outlets/${outletId}/tables/bulk`, admin, 'POST', { count: 0 })).status).toBe(400)
  })

  it('makes a numbered range with a prefix, area, and seats, skipping labels the outlet has (any case)', async () => {
    const { cookie } = await bootstrapAdmin()
    const company = await startCompany(cookie)
    const outletId = await createOutlet(cookie, company.body.company.id, 'WBS', 'Pusat')
    const bulk = (body: unknown) => api<{ created: number; skipped: string[] }>(`/api/resto/outlets/${outletId}/tables/bulk`, cookie, 'POST', body)
    expect((await api(`/api/resto/outlets/${outletId}/tables`, cookie, 'POST', { label: 'a2' })).status).toBe(201)
    const made = await bulk({ from: 1, to: 4, prefix: 'A', area: 'Teras', capacity: 4 })
    expect([made.status, made.body.created, made.body.skipped]).toEqual([200, 3, ['A2']])
    expect((await bulk({ from: 1, to: 2, prefix: '  VIP ' })).body.created).toBe(2)
    const rows = await inMain(sql => sql.exec<{ label: string; area: string; capacity: number | null }>(
      'SELECT label, area, capacity FROM resto_tables WHERE outlet_id = ? ORDER BY id', outletId).toArray())
    expect(rows).toEqual([
      { label: 'a2', area: '', capacity: null },
      { label: 'A1', area: 'Teras', capacity: 4 }, { label: 'A3', area: 'Teras', capacity: 4 }, { label: 'A4', area: 'Teras', capacity: 4 },
      { label: 'VIP 1', area: '', capacity: null }, { label: 'VIP 2', area: '', capacity: null },
    ])
    for (const bad of [{ from: 5, to: 4 }, { from: 1, to: 101 }, { from: 1, to: 2, prefix: 'X'.repeat(11) }, { from: 1, to: 2, capacity: 0 }, { from: 1, to: 2, count: 2 }]) {
      expect((await bulk(bad)).status).toBe(400)
    }
    expect((await bulk({ from: 1, to: 100, prefix: 'B' })).body.created).toBe(100)
  })
})
