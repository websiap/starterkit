import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { applyTransaction } from './online'
import type { StaffMember } from './permissions'
import type { PoPeriodReport, PoReport } from './po-report'
import { DAY, dayOf, inMain, poShop } from './po.sample'
import { accountSession, call } from '../../../tests/helpers'

const API = '/api/admin/shopkit'
let shop: Awaited<ReturnType<typeof poShop>>
beforeEach(async () => { shop = await poShop({}, [25_000, 15_000]) })
type Period = Awaited<ReturnType<typeof shop.period>>
const compared = async (query = '') => (await shop.send(`po-report${query}`)).json<PoReport>()
const report = async (po: Period) => (await shop.send(`po-report/${po.code}`)).json<PoPeriodReport>()
const finish = async (po: Period) => expect((await po.act({ action: 'finish' })).status).toBe(200)
const refund = async (number: string) => expect((await shop.payment(number, { action: 'refund', mode: 'total', reason: 'Rusak' })).status).toBe(200)

describe('a period', () => {
  it('equals its paid orders, provisional until Selesai, and changes after a refund and its undoing', async () => {
    const po = await shop.period()
    await po.fill(shop.budi, [10, 5]); await po.fill(shop.siti, [6, 4]); await po.open()
    const first = await shop.pay(po, shop.budi, [10])
    await shop.pay(po, shop.siti, [6, 4])
    // Normal prices are twice the group's: 80.000 and 40.000. Profit: 16 x 15.000 + 4 x 5.000.
    const figures = { qty: 25, paid: 20, refunded: 0, revenue: 720_000, discount: 720_000, profit: { value: 260_000, partial: false } }
    const running = await report(po)
    expect(running).toMatchObject({ provisional: true, figures, unpaidValue: 100_000, late: 0, groups: [{ name: 'Gold', figures }],
      products: [{ name: 'Buku A', figures: { qty: 16, paid: 16, revenue: 640_000 } }, { name: 'Buku B', figures: { qty: 9, paid: 4, revenue: 80_000 } }] })
    expect(running.filled.reduce((n, d) => n + d.qty, 0)).toBe(25)
    expect(running.paid.reduce((n, d) => n + d.qty, 0)).toBe(20)
    expect(running.attention).toEqual([]) // the deadline has not passed
    expect(await compared()).toMatchObject({ periods: [], running: [{ code: po.code }] })

    await finish(po)
    expect(await report(po)).toMatchObject({ provisional: false, figures, attention: [{ kind: 'unsold', qty: 5 }] })
    expect(await compared()).toMatchObject({ figures, running: [], periods: [{ code: po.code, partners: 2, payers: 2, figures }],
      partners: [{ name: 'Budi', periods: 1, onTime: 0, history: [{ qty: 15, paid: 10, onTime: false }] }, { name: 'Siti', onTime: 1 }] })
    const after = { qty: 25, paid: 10, refunded: 10, revenue: 320_000 }
    await refund(first)
    expect((await report(po)).figures).toMatchObject(after)
    expect((await compared()).figures).toMatchObject(after)
    expect((await shop.payment(first, { action: 'cancel_refund' })).status).toBe(200)
    expect((await compared()).figures).toEqual(figures)
  })

  it('counts a partner in the group of closing, an extension as late, and an order that expired and was paid online after Selesai', async () => {
    const po = await shop.period()
    await po.fill(shop.budi, [10]); await po.fill(shop.siti, [6]); await po.open(1)
    const { number } = await (await po.checkout(shop.budi, [10])).json<{ number: string }>()
    await shop.payment(number, { action: 'expire' })
    await po.passed(6)
    await po.follow('Siti', { action: 'extend', payUntil: dayOf(Date.now() + 3 * DAY) })
    await shop.pay(po, shop.siti, [6])
    await inMain((sql) => { sql.exec("UPDATE shopkit_customers SET reseller_group_id = ? WHERE first_name = 'Siti'", shop.silver) })
    await finish(po)
    expect(await report(po)).toMatchObject({ late: 6, groups: [{ name: 'Gold', figures: { qty: 16, paid: 6 } }] })
    expect((await compared()).partners.map((p) => [p.name, p.onTime])).toEqual([['Siti', 0], ['Budi', 0]])
    await inMain((sql, storage) => {
      const order = sql.exec<{ id: number; total: number; unique_code: number }>('SELECT id, total, unique_code FROM shopkit_orders WHERE number = ?', number).one()
      sql.exec("INSERT INTO shopkit_online_payments (id, order_id, merchant_order_id, amount, expires_at, created_at) VALUES (1, ?, 'X', ?, 0, 0)", order.id, order.total - order.unique_code)
      applyTransaction(storage, 1, { state: 'paid', amount: order.total - order.unique_code, reference: 'R1' } as Parameters<typeof applyTransaction>[2])
    })
    expect((await compared()).figures).toMatchObject({ qty: 16, paid: 16 })
  })

  it('leaves out what the store cancelled, and says when a cost is missing', async () => {
    const po = await shop.period()
    await po.fill(shop.budi, [10, 5]); await po.open()
    expect((await po.act({ action: 'cancel_item', code: shop.b.code, reason: 'Mesin rusak' })).status).toBe(200)
    await shop.pay(po, shop.budi, [10])
    await finish(po)
    const { figures, products } = await report(po)
    expect(figures).toMatchObject({ qty: 10, paid: 10 })
    expect(products[1]).toMatchObject({ name: 'Buku B', cancelled: true, figures: { qty: 0 } })
    await inMain((sql) => { sql.exec('UPDATE shopkit_order_items SET cost = NULL') })
    expect((await report(po)).figures.profit).toEqual({ value: 0, partial: true })
  })

  it('points at a maximum that held demand back, and at who keeps not paying', async () => {
    const items = [{ productId: shop.a.id, quota: 100, maxPerPartner: 10 }]
    const one = await shop.period({ items })
    await one.fill(shop.budi, [10]); expect((await one.want(shop.budi, 40)).status).toBe(200)
    await one.open(); await finish(one)
    expect((await report(one)).attention).toEqual([{ kind: 'maximum', partner: 'Budi', product: 'Buku A', wanted: 40, max: 10, left: 90 }, { kind: 'unsold', qty: 10 }])
    expect((await report(one)).products[0]).toMatchObject({ wanted: 40, figures: { qty: 10 } })
    const two = await shop.period({ name: 'Cetakan 4' })
    await two.fill(shop.budi, [3]); await two.open(); await finish(two)
    expect((await report(two)).attention).toEqual([{ kind: 'unpaid', partner: 'Budi', customer: shop.budi.code, qty: 3, times: 2, periods: 2 }, { kind: 'unsold', qty: 3 }])
    // Compared: by product and by group.
    const all = await compared()
    expect(all.periods.map((p) => p.name)).toEqual(['Cetakan 3', 'Cetakan 4'])
    expect((await compared(`?product=${shop.b.code}`)).periods).toEqual([])
    expect((await compared(`?group=${shop.silver}`)).figures.qty).toBe(0)
    expect((await compared(`?group=${shop.gold}`)).figures.qty).toBe(13)
    expect((await compared(`?to=${dayOf(Date.now() - 9 * DAY)}`)).periods).toEqual([])
    expect((await shop.send('po-report?from=besok')).status).toBe(400)
  })
})

describe('access', () => {
  it('needs Lihat laporan PO; profit and cost need their own permission, in the page data and the file', async () => {
    const po = await shop.period()
    await po.fill(shop.budi, [10]); await po.open(); await shop.pay(po, shop.budi, [10]); await finish(po)
    const staff = await accountSession(shop.admin, 'pimpinan', 'admin')
    const { id } = (await (await shop.send('staff')).json<StaffMember[]>()).find((s) => s.username === 'pimpinan')!
    const limit = (permissions: string[]) => shop.send(`staff/${id}`, 'PUT', { full: false, permissions })
    const get = (path: string) => call(`${API}/${path}`, { cookie: staff })
    const paths = ['po-report', `po-report/${po.code}`]
    await limit(['po.view', 'po.manage', 'data.export'])
    for (const path of paths) expect((await get(path)).status).toBe(403)
    await limit(['po.report'])
    for (const path of paths) {
      const response = await get(path)
      expect(response.status).toBe(200)
      expect(await response.text()).not.toMatch(/profit|cost|150000/)
      expect((await get(`${path}?format=csv`)).status).toBe(403)
    }
    await limit(['po.report', 'data.export'])
    for (const path of paths) {
      const csv = await (await get(`${path}?format=csv`)).text()
      expect(csv).toContain('Budi')
      expect(csv).not.toMatch(/Laba|Modal|150000/)
    }
    await limit(['po.report', 'data.export', 'product.cost'])
    for (const path of paths) {
      expect(await (await get(path)).text()).toContain('"profit":{"value":150000')
      expect(await (await get(`${path}?format=csv`)).text()).toMatch(/Laba Kotor[\s\S]*150000/)
    }
  })

  it('answers 404 for a draft and while the feature is off', async () => {
    const po = await shop.period()
    const draft = await (await shop.send('po', 'POST', { name: 'Draft', visibility: 'groups', groupIds: [], opensAt: null, closesAt: null, payFrom: null, payUntil: null, readyOn: null, reducePercent: 20, graceDays: 5, items: [] })).json<{ code: string }>()
    expect((await shop.send(`po-report/${draft.code}`)).status).toBe(404)
    await inMain((sql) => { sql.exec("UPDATE shopkit_po_periods SET status = 'finished', finished_at = 1") })
    const general = await (await shop.send('general')).json<object>()
    expect((await shop.send('general', 'PUT', { ...general, poList: false })).status).toBe(200)
    expect((await shop.send('po-report')).status).toBe(404)
    expect((await shop.send(`po-report/${po.code}`)).status).toBe(404)
  })
})

it('a restored backup has the periods, lists, history, and results', async () => {
  const po = await shop.period()
  await po.fill(shop.budi, [10]); await po.open(); await shop.pay(po, shop.budi, [8]); await finish(po)
  const tables = ['shopkit_po_periods', 'shopkit_po_items', 'shopkit_po_members', 'shopkit_po_entries', 'shopkit_po_events', 'shopkit_po_results']
  const rows = (sql: SqlStorage) => tables.map((t) => sql.exec(`SELECT * FROM ${t} ORDER BY 1, 2`).toArray())
  const { dump, before } = await inMain((sql) => ({ dump: [...dumpChunks(sql, { appName: 'Shopkit', username: 'owner', now: new Date() })].join(''), before: rows(sql) }))
  expect(before.every((r) => r.length > 0)).toBe(true)
  const restored = await runInDurableObject(env.DB.get(env.DB.idFromName('restored')), async (_i, { storage }) => {
    await storage.deleteAll()
    storage.transactionSync(() => {
      storage.sql.exec('PRAGMA defer_foreign_keys = ON')
      // `sqlite3` loads the file with foreign keys off; a Durable Object cannot, so here every table exists before the rows.
      const lines = dump.split('\n').filter((l) => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(l)).join('\n').split(/(?<=;)\n(?=CREATE |INSERT )/)
      const isTable = (l: string) => /^(--.*\n)*CREATE TABLE /.test(l)
      for (const l of [...lines.filter(isTable), ...lines.filter((x) => !isTable(x))]) if (l.replace(/^--.*$/gm, '').trim()) storage.sql.exec(l)
    })
    return rows(storage.sql)
  })
  expect(restored).toEqual(before)
})
