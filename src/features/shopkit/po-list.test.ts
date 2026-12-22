import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { invalidateStorefrontCache } from './cache'
import type { GeneralSettings, Product, ProductInput } from './contract'
import type { Customer, ResellerGroup } from './customer'
import { productInput } from './order.sample'
import type { Permission, StaffMember } from './permissions'
import { entryKey, type PoInput, type PoListView, type PoPeriod, type PoRecap } from './po'
import { accountSession, bootstrapAdmin, call, MULTIPLE_ADMINS } from '../../../tests/helpers'

const API = '/api/admin/shopkit'
const HOUR = 3_600_000, DAY = 24 * HOUR
let admin = '', gold = 0, silver = 0, product: Product, base: PoInput
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const send = (path: string, method = 'GET', body?: unknown, cookie = admin) => call(`${API}/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })
const main = () => env.DB.get(env.DB.idFromName('main'))
const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(main(), (_i, state) => fn(state.storage.sql))
const errorsOf = async (response: Response) => { expect(response.status).toBe(422); return (await response.json<{ errors: Record<string, string> }>()).errors }
/** Moves a period's list in time, as if it had closed. */
const closeList = (code: string, at = Date.now() - 1000) => inMain((sql) => { sql.exec('UPDATE shopkit_po_periods SET closes_at = ? WHERE code = ?', at, code); invalidateStorefrontCache(sql) })

async function publish(extra: Partial<PoInput> = {}) {
  const { code } = await (await send('po', 'POST', { ...base, ...extra })).json<PoPeriod>()
  expect((await send(`po/${code}/action`, 'POST', { action: 'publish' })).status).toBe(200)
  return code
}
/** A signed-in customer, in a reseller group or not. */
async function partner(name: string, resellerGroupId: number | null) {
  const email = `${name.toLowerCase()}@example.com`
  const { code } = await (await send('customers', 'POST', { firstName: name, lastName: '', email, phone: '', newsletter: false, type: 'manual', tags: [], notes: '', addresses: [], resellerGroupId })).json<Customer>()
  await send(`customers/${code}/password`, 'PUT', { password: 'Agen-Rahasia-1' })
  const login = await call('/api/shopkit/account/login', { method: 'POST', body: { email, password: 'Agen-Rahasia-1' } })
  return { code, cookie: (login.headers.get('Set-Cookie') ?? '').split(';')[0]! }
}
const post = (cookie: string | undefined, code: string, action: string, body: unknown) => call(`/api/shopkit/po/${code}/${action}`, { method: 'POST', cookie, body })
const fill = (cookie: string | undefined, code: string, from: number, qty: number, combo: number[] = [], of = product) => post(cookie, code, 'fill', { lines: [{ code: of.code, combo, from, qty }] })
const recap = async (code: string) => (await send(`po/${code}/lists`)).json<PoRecap>()

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  gold = (await (await send('resellers', 'POST', { name: 'Gold', notes: '' })).json<ResellerGroup>()).id
  silver = (await (await send('resellers', 'POST', { name: 'Silver', notes: '' })).json<ResellerGroup>()).id
  // No stock at all: a list is printed for its partners.
  product = await (await send('products', 'POST', productInput(0, { name: 'Kisah 25 Nabi', wholesale: true, resellerRules: [{ groupId: gold, opts: [], minQty: 1, price: 41_237 }, { groupId: gold, opts: [], minQty: 20, price: 35_119 }] }))).json<Product>()
  await send('general', 'PUT', { ...await (await send('general')).json<GeneralSettings>(), poList: true })
  base = {
    name: 'Seri Kisah Nabi', visibility: 'groups', groupIds: [gold], opensAt: Date.now() - HOUR, closesAt: Date.now() + 14 * DAY,
    payFrom: dayOf(Date.now() + 30 * DAY), payUntil: dayOf(Date.now() + 40 * DAY), readyOn: null, reducePercent: 20, graceDays: 5,
    items: [{ productId: product.id, quota: 777, maxPerPartner: null }],
  }
})

describe('filling in a list', () => {
  it('adds only, keeps history, and prices it for the group', async () => {
    const code = await publish(), { cookie } = await partner('Budi', gold)
    expect(await (await fill(cookie, code, 0, 10)).json<PoListView>()).toMatchObject({ total: 10, canFill: true, group: 'Gold', estimate: { subtotal: 412_370 }, products: [{ left: 767, max: null }] })
    expect(await (await post(cookie, code, 'estimate', { lines: [{ code: product.code, combo: [], from: 10, qty: 20 }] })).json()).toEqual({ subtotal: 702_380, discount: 0, total: 702_380 })
    expect(await (await fill(cookie, code, 10, 20)).json<PoListView>()).toMatchObject({ total: 20, events: [{ from: 10, to: 20, actor: null }, { from: 0, to: 10, actor: null }] })
    expect(Object.keys(await errorsOf(await fill(cookie, code, 20, 19)))).toEqual([entryKey(product.code, [])])
    // A page that shows an older quantity must not undo what happened since.
    expect((await fill(cookie, code, 10, 25)).status).toBe(409)
    for (const body of [{}, { lines: [] }, { lines: [{ code: product.code, combo: [], from: 0, qty: 1.5 }] }]) expect((await post(cookie, code, 'fill', body)).status).toBe(400)
    expect(await (await call('/akun/po', { cookie })).text()).toContain('komitmen 20 barang')
    expect((await call(`/akun/po/${code}`, { cookie })).status).toBe(200)
  })

  it('counts every variation of a product in its quota and maximum', async () => {
    const [red, blue] = [1, 2]
    const response = await send('products', 'POST', productInput(0, { name: 'Tas', groups: [{ name: 'Warna', options: [{ ref: red, name: 'Merah' }, { ref: blue, name: 'Biru' }] }], priceRules: [{ opts: [null], minQty: 1, price: 50_000, compareAt: null, cost: null }], stockRules: [{ opts: [null], sku: '', stock: 0 }], weightRules: [{ opts: [null], grams: 500 }] } satisfies Partial<ProductInput>))
    expect([response.status, response.ok ? '' : await response.clone().text()]).toEqual([201, ''])
    const colors = await response.json<Product>()
    const code = await publish({ items: [{ productId: colors.id, quota: 15, maxPerPartner: 10 }] })
    const a = await partner('Budi', gold), b = await partner('Citra', gold)
    const both = (r: number, bl: number) => ({ lines: [{ code: colors.code, combo: [red], from: 0, qty: r }, { code: colors.code, combo: [blue], from: 0, qty: bl }] })
    expect(await errorsOf(await post(a.cookie, code, 'fill', both(6, 5)))).toEqual({ [colors.code]: 'Maksimal 10 per reseller.' })
    expect(await (await post(a.cookie, code, 'fill', both(6, 4))).json()).toMatchObject({ total: 10, entries: [{ variant: 'Merah', qty: 6 }, { variant: 'Biru', qty: 4 }] })
    expect(await errorsOf(await fill(b.cookie, code, 0, 6, [red], colors))).toEqual({ [colors.code]: 'Sisa kuota tinggal 5.' })
    expect(Object.keys(await errorsOf(await fill(b.cookie, code, 0, 1, [], colors)))).toEqual([entryKey(colors.code, [])])
  })

  it('gives the last quota to one of two partners', async () => {
    const code = await publish({ items: [{ productId: product.id, quota: 5, maxPerPartner: null }] })
    const a = await partner('Budi', gold), b = await partner('Citra', gold)
    const answers = await Promise.all([fill(a.cookie, code, 0, 5), fill(b.cookie, code, 0, 5)])
    expect(answers.map((r) => r.status).sort()).toEqual([200, 422])
    expect((await recap(code)).products).toMatchObject([{ filled: 5, quota: 5 }])
    expect(await (await send('po')).json()).toMatchObject({ items: [{ code, filled: 5 }] })
  })

  it('is refused once closed, and before it opens', async () => {
    const code = await publish(), { cookie } = await partner('Budi', gold)
    await fill(cookie, code, 0, 5)
    await closeList(code)
    expect((await fill(cookie, code, 5, 6)).status).toBe(409)
    expect((await post(cookie, code, 'want', { code: product.code, combo: [], wanted: 5 })).status).toBe(409)
    expect(await (await call(`/akun/po/${code}`, { cookie })).text()).toContain('List Komitmen sudah dikunci')
    const later = await publish({ opensAt: Date.now() + DAY })
    expect((await fill(cookie, later, 0, 5)).status).toBe(409)
  })

  it('is closed to guests and customers outside the groups, who learn nothing', async () => {
    const code = await publish({ visibility: 'store' })
    const other = await partner('Dewi', silver), plain = await partner('Eko', null)
    expect((await fill(undefined, code, 0, 1)).status).toBe(401)
    const guest = await call(`/akun/po/${code}`, { redirect: 'manual' } as Parameters<typeof call>[1])
    expect([guest.status, guest.headers.get('Location')]).toEqual([302, `/akun/masuk?next=${encodeURIComponent(`/akun/po/${code}`)}`])
    for (const { cookie } of [other, plain]) {
      for (const [action, body] of [['fill', { lines: [{ code: product.code, combo: [], from: 0, qty: 1 }] }], ['estimate', { lines: [{ code: product.code, combo: [], from: 0, qty: 1 }] }], ['want', { code: product.code, combo: [], wanted: 1 }]] as const) {
        expect((await post(cookie, code, action, body)).status).toBe(404)
      }
      expect((await call(`/akun/po/${code}`, { cookie })).status).toBe(404)
      expect(await (await call('/akun/po', { cookie })).text()).not.toContain('Seri Kisah Nabi')
    }
    // A draft is nobody's.
    const draft = await (await send('po', 'POST', base)).json<PoPeriod>()
    const { cookie } = await partner('Budi', gold)
    expect((await fill(cookie, draft.code, 0, 1)).status).toBe(404)
  })
})

it('unmet demand is noted once the quota is full, and changes no list, quota, or estimate', async () => {
  const code = await publish({ items: [{ productId: product.id, quota: 5, maxPerPartner: null }] }), { cookie } = await partner('Budi', gold)
  const want = (wanted: number) => post(cookie, code, 'want', { code: product.code, combo: [], wanted })
  expect((await want(3)).status).toBe(409)
  await fill(cookie, code, 0, 5)
  const before = await recap(code)
  expect((await want(30)).status).toBe(200)
  const after = await recap(code)
  expect(after.products).toEqual([{ ...before.products[0]!, wanted: 30 }])
  expect(after.partners[0]).toMatchObject({ total: 5, peak: 5, entries: [{ qty: 5, wanted: 30 }] })
  await send(`po/${code}`, 'PUT', { ...base, items: [{ productId: product.id, quota: 15, maxPerPartner: null }] })
  expect(await (await fill(cookie, code, 5, 15)).json()).toMatchObject({ entries: [{ qty: 15, wanted: 20 }] })
})

describe('staff', () => {
  it('take off up to the limit of the highest total, with a reason', async () => {
    const code = await publish(), { cookie } = await partner('Budi', gold)
    await fill(cookie, code, 0, 50)
    const entry = (await recap(code)).partners[0]!.entries[0]!.id
    const reduce = (from: number, qty: number, reason = 'Permintaan lewat WA') => send(`po/${code}/lists`, 'POST', { entryId: entry, from, qty, reason })
    expect(Object.keys(await errorsOf(await reduce(50, 45, '')))).toEqual(['reason'])
    expect(Object.keys(await errorsOf(await reduce(50, 39)))).toEqual(['qty'])
    expect(await (await reduce(50, 40)).json()).toMatchObject({ partners: [{ total: 40, peak: 50, reducible: 0, events: [{ from: 50, to: 40, reason: 'Permintaan lewat WA', actor: expect.any(String) }, {}] }] })
    expect(Object.keys(await errorsOf(await reduce(40, 39)))).toEqual(['qty'])
    expect((await reduce(50, 45)).status).toBe(409)
    await closeList(code)
    expect((await reduce(40, 39)).status).toBe(409)
  })

  it('cannot set a quota or maximum below what is filled in', async () => {
    const code = await publish(), { cookie } = await partner('Budi', gold)
    await fill(cookie, code, 0, 50)
    const put = (quota: number | null, maxPerPartner: number | null) => send(`po/${code}`, 'PUT', { ...base, items: [{ productId: product.id, quota, maxPerPartner }] })
    expect(Object.keys(await errorsOf(await put(49, null)))).toEqual([`quota:${product.id}`])
    expect(Object.keys(await errorsOf(await put(null, 49)))).toEqual([`max:${product.id}`])
    expect((await put(50, 50)).status).toBe(200)
  })

  it('cannot delete a customer with a running list; afterwards the list stays under their name', async () => {
    const code = await publish(), budi = await partner('Budi', gold)
    await fill(budi.cookie, code, 0, 5)
    expect((await send(`customers/${budi.code}`, 'DELETE')).status).toBe(409)
    await send(`po/${code}/action`, 'POST', { action: 'cancel', reason: 'Percetakan batal' })
    expect(await (await call(`/akun/po/${code}`, { cookie: budi.cookie })).text()).toContain('Percetakan batal')
    expect((await send(`customers/${budi.code}`, 'DELETE')).status).toBe(200)
    expect((await recap(code)).partners).toMatchObject([{ name: 'Budi', customer: null, total: 5 }])
  })

  it.skipIf(!MULTIPLE_ADMINS)('need po.view to read lists and po.lists to change them', async () => {
    const code = await publish()
    const staff = await accountSession(admin, 'kasir', 'admin')
    const id = (await (await send('staff')).json<StaffMember[]>()).find((m) => !m.self)!.id
    const seen = async (permission: Permission) => {
      await send(`staff/${id}`, 'PUT', { full: false, permissions: [permission] })
      return [(await send(`po/${code}/lists`, 'GET', undefined, staff)).status, (await send(`po/${code}/lists`, 'POST', { entryId: 1, from: 2, qty: 1, reason: 'Uji coba' }, staff)).status]
    }
    expect([await seen('order.view'), await seen('po.view'), await seen('po.manage'), await seen('po.lists')]).toEqual([[403, 403], [200, 403], [200, 403], [200, 404]])
  })
})

it('closing writes down each partner\'s group and estimated price, once', async () => {
  const code = await publish(), budi = await partner('Budi', gold)
  await fill(budi.cookie, code, 0, 20)
  const move = (resellerGroupId: number) => inMain((sql) => { sql.exec('UPDATE shopkit_customers SET reseller_group_id = ?', resellerGroupId) })
  // Moved while open: they keep their list, may no longer add, and count in the group at closing.
  await move(silver)
  expect((await fill(budi.cookie, code, 20, 21)).status).toBe(409)
  await closeList(code)
  expect(await runDurableObjectAlarm(main())).toBe(true)
  const noted = () => inMain((sql) => sql.exec('SELECT m.group_name, m.est_subtotal, e.est_price FROM shopkit_po_members m JOIN shopkit_po_entries e ON e.member_id = m.id').toArray())
  expect(await noted()).toEqual([{ group_name: 'Silver', est_subtotal: 1_000_000, est_price: 50_000 }])
  await move(gold)
  await runDurableObjectAlarm(main())
  expect(await noted()).toEqual([{ group_name: 'Silver', est_subtotal: 1_000_000, est_price: 50_000 }])
})

describe('the store', () => {
  it('shows a period meant for everyone while its list is open, without group prices, quotas, or quantities', async () => {
    const code = await publish({ visibility: 'store' }), hidden = await publish({ name: 'Khusus Grup' })
    const { cookie } = await partner('Budi', gold)
    await fill(cookie, code, 0, 333)
    const response = await call(`/po/${code}`), page = await response.text()
    expect(response.status).toBe(200)
    expect(page).toContain('Kisah 25 Nabi')
    expect(page).toMatch(/50\.000/)
    for (const secret of ['41.237', '41237', '35.119', '35119', '777', '333', '444', 'Gold']) expect(page).not.toContain(secret)
    expect(page).not.toContain('Daftar jadi reseller</a>')
    const home = await (await call('/')).text()
    expect(home).toContain(`/po/${code}`)
    expect(home).not.toContain('Khusus Grup')
    expect((await call(`/po/${hidden}`)).status).toBe(404)

    await closeList(code, Date.now() + 5000)
    expect(Number(/max-age=(\d+)/.exec((await call(`/po/${code}`)).headers.get('Cache-Control') ?? '')?.[1])).toBeLessThanOrEqual(5)
    await closeList(code)
    expect((await call(`/po/${code}`)).status).toBe(404)
    expect(await (await call('/')).text()).not.toContain(`/po/${code}`)
  })

  it('has no PO page at all while the feature is off', async () => {
    const { cookie } = await partner('Budi', gold)
    await send('general', 'PUT', { ...await (await send('general')).json<GeneralSettings>(), poList: false })
    expect((await call('/akun/po', { cookie })).status).toBe(404)
    expect((await call('/akun/po')).status).toBe(404)
    expect((await fill(cookie, 'PO-XXXXX', 0, 1)).status).toBe(404)
    expect(await (await call('/akun', { cookie })).text()).not.toContain('PO Saya')
  })
})
