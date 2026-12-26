// A PO List period for tests: two resellers in Gold, two books (Buku A 40.000, Buku B 20.000), and what they and staff do.
import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { expect } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import type { GeneralSettings, Product } from './contract'
import type { Customer, ResellerGroup } from './customer'
import type { AdminOrder, OrderCreated } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import type { PoInput, PoListView, PoPeriod, PoRecap } from './po'
import { dayIn } from './report'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const API = '/api/admin/shopkit'
export const DAY = 86_400_000
/** The store's day of a moment, as the app counts days: UTC is a day behind it from 00.00 to 07.00 WIB. */
export const dayOf = (ms: number) => dayIn(ms, 'Asia/Jakarta')
export const main = () => env.DB.get(env.DB.idFromName('main'))
export const inMain = <T>(fn: (sql: SqlStorage, storage: DurableObjectStorage) => T) => runInDurableObject(main(), (_i, state) => fn(state.storage.sql, state.storage))
/** What `read` finds in a new database made from a backup of the main one. */
export async function restored<T>(read: (sql: SqlStorage) => T): Promise<T> {
  const dump = await inMain(backupText)
  return runInDurableObject(env.DB.get(env.DB.idFromName('restored')), async (_i, { storage }) => {
    await storage.deleteAll()
    storage.transactionSync(() => {
      storage.sql.exec('PRAGMA defer_foreign_keys = ON')
      // `sqlite3` loads the file with foreign keys off; a Durable Object cannot, so here every table exists before the rows.
      const lines = dump.split('\n').filter((l) => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(l)).join('\n').split(/(?<=;)\n(?=CREATE |INSERT )/)
      const isTable = (l: string) => /^(--.*\n)*CREATE TABLE /.test(l)
      for (const l of [...lines.filter(isTable), ...lines.filter((x) => !isTable(x))]) if (l.replace(/^--.*$/gm, '').trim()) storage.sql.exec(l)
    })
    return read(storage.sql)
  })
}
export const backupText = (sql: SqlStorage) => [...dumpChunks(sql, { appName: 'Shopkit', username: 'owner', now: new Date() })].join('')
export const alarm = () => runDurableObjectAlarm(main())
type Qty = [a: number, b?: number]

export async function poShop(extra: Partial<PoInput> = {}, costs: [number | null, number | null] = [null, null]) {
  const admin = (await bootstrapAdmin()).cookie
  const send = (path: string, method = 'GET', body?: unknown, cookie = admin) => call(`${API}/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })
  const group = async (name: string) => (await (await send('resellers', 'POST', { name, notes: '' })).json<ResellerGroup>()).id
  const gold = await group('Gold'), silver = await group('Silver')
  const book = (name: string, price: number, cost: number | null) => ({ name, wholesale: true, resellerRules: [{ groupId: gold, opts: [], minQty: 1, price }], priceRules: [{ opts: [], minQty: 1, price: price * 2, compareAt: null, cost }] })
  const store = await readyStore(admin, 0, book('Buku A', 40_000, costs[0]))
  const a = store.product, b = await (await send('products', 'POST', productInput(0, book('Buku B', 20_000, costs[1])))).json<Product>()
  await send('general', 'PUT', { ...await (await send('general')).json<GeneralSettings>(), poList: true })
  const reseller = async (firstName: string) => {
    const email = `${firstName.toLowerCase()}@example.com`
    const customer = await (await send('customers', 'POST', { firstName, lastName: '', email, phone: '', newsletter: false, type: 'manual', tags: [], notes: '', addresses: [], resellerGroupId: gold })).json<Customer>()
    await send(`customers/${customer.code}/password`, 'PUT', { password: 'Agen-Rahasia-1' })
    const cookie = ((await call('/api/shopkit/account/login', { method: 'POST', body: { email, password: 'Agen-Rahasia-1' } })).headers.get('Set-Cookie') ?? '').split(';')[0]!
    return { email, cookie, code: customer.code }
  }
  const budi = await reseller('Budi'), siti = await reseller('Siti')
  type Partner = typeof budi
  const lines = ([qa, qb = 0]: Qty) => [[a, qa], [b, qb]].filter(([, qty]) => qty).map(([p, qty]) => ({ code: (p as Product).code, combo: [], qty: qty as number }))
  /** A published period, open now. */
  const period = async (more: Partial<PoInput> = {}) => {
    const input: PoInput = { name: 'Cetakan 3', visibility: 'groups', groupIds: [gold], opensAt: Date.now() - DAY, closesAt: Date.now() + DAY, payFrom: dayOf(Date.now() + 30 * DAY), payUntil: dayOf(Date.now() + 40 * DAY),
      readyOn: null, reducePercent: 20, graceDays: 5, items: [a, b].map((p) => ({ productId: p.id, quota: null, maxPerPartner: null })), ...extra, ...more }
    const { code } = await (await send('po', 'POST', input)).json<PoPeriod>()
    const act = (body: unknown, cookie?: string) => send(`po/${code}/action`, 'POST', body, cookie)
    expect((await act({ action: 'publish' })).status).toBe(200)
    const recap = async () => (await send(`po/${code}/lists`)).json<PoRecap>()
    return {
      code, act, recap,
      fill: async (who: Partner, qty: Qty) => expect((await call(`/api/shopkit/po/${code}/fill`, { method: 'POST', cookie: who.cookie, body: { lines: lines(qty).map((l) => ({ ...l, from: 0 })) } })).status).toBe(200),
      want: (who: Partner, wanted: number) => call(`/api/shopkit/po/${code}/want`, { method: 'POST', cookie: who.cookie, body: { code: a.code, combo: [], wanted } }),
      close: () => inMain((sql) => { sql.exec('UPDATE shopkit_po_periods SET closes_at = ? WHERE code = ?', Date.now() - 1000, code) }),
      /** Closes the list and opens payment. */
      open: async (days = 10) => {
        await inMain((sql) => { sql.exec('UPDATE shopkit_po_periods SET closes_at = ? WHERE code = ?', Date.now() - 1000, code) })
        expect((await act({ action: 'pay', payUntil: dayOf(Date.now() + days * DAY) })).status).toBe(200)
      },
      /** Puts the deadline this many days ago. */
      passed: (days: number) => inMain((sql) => { sql.exec('UPDATE shopkit_po_periods SET pay_until = ? WHERE code = ?', dayOf(Date.now() - days * DAY), code) }),
      checkout: (who: Partner, qty: Qty) => call('/api/shopkit/checkout', { method: 'POST', cookie: who.cookie, body: { ...BUYER, email: who.email, lines: lines(qty), shipping: `courier:${store.courier.id}`, payment: 'transfer',
        expectedTotal: 40_000 * qty[0] + 20_000 * (qty[1] ?? 0) + 10_000, po: code } }),
      follow: (name: string, body: object, cookie?: string) => recap().then((r) => send(`po/${code}/follow`, 'POST', { memberId: r.partners.find((p) => p.name === name)!.id, ...body }, cookie)),
      partner: async (name: string) => (await recap()).partners.find((p) => p.name === name)!,
      list: async (who: Partner) => {
        const hash = await inMain((sql) => sql.exec<{ hash: string }>('SELECT s.hash FROM shopkit_customer_sessions s JOIN shopkit_customers c ON c.id = s.customer_id WHERE c.email = ?', who.email).one().hash)
        return (main() as unknown as { shopkitMyPoList(hash: string, code: string): Promise<PoListView> }).shopkitMyPoList(hash, code)
      },
    }
  }
  const payment = (number: string, body: unknown) => send(`orders/${number}/payment`, 'POST', body)
  type Period = Awaited<ReturnType<typeof period>>
  return {
    admin, send, gold, silver, a, b, budi, siti, period, payment,
    order: async (number: string) => (await send(`orders/${number}`)).json<AdminOrder>(),
    /** Checks out and has staff confirm the money. */
    pay: async (p: Period, who: Partner, qty: Qty) => {
      const response = await p.checkout(who, qty)
      expect([response.status, response.ok ? '' : await response.clone().text()]).toEqual([201, ''])
      const { number } = await response.json<OrderCreated>()
      expect((await payment(number, { action: 'paid' })).status).toBe(200)
      return number
    },
  }
}
