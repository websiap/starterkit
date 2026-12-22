import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { GeneralSettings, Product } from './contract'
import type { ResellerGroup } from './customer'
import { productInput } from './order.sample'
import type { Permission, StaffMember } from './permissions'
import { poPhase, type PoInput, type PoPeriod, type PoSummary } from './po'
import { accountSession, bootstrapAdmin, call, MULTIPLE_ADMINS } from '../../../tests/helpers'

const API = '/api/admin/shopkit'
const HOUR = 3_600_000, DAY = 24 * HOUR
let admin = '', group = 0, product: Product
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const send = (path: string, method = 'GET', body?: unknown, cookie = admin) => call(`${API}/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })
const general = async (poList: boolean) => send('general', 'PUT', { ...await (await send('general')).json<GeneralSettings>(), poList })
const input = (extra: Partial<PoInput> = {}): PoInput => ({
  name: 'Seri Kisah Nabi', visibility: 'groups', groupIds: [group], opensAt: Date.now() - HOUR, closesAt: Date.now() + 14 * DAY,
  payFrom: dayOf(Date.now() + 30 * DAY), payUntil: dayOf(Date.now() + 40 * DAY), readyOn: null, reducePercent: 20, graceDays: 5,
  items: [{ productId: product.id, quota: 500, maxPerPartner: 200 }], ...extra,
})
const add = async (extra: Partial<PoInput> = {}) => {
  const response = await send('po', 'POST', input(extra))
  expect(response.status).toBe(201)
  return response.json<PoPeriod>()
}
const publish = (code: string) => send(`po/${code}/action`, 'POST', { action: 'publish' })
const errorsOf = async (response: Response) => { expect(response.status).toBe(422); return (await response.json<{ errors: Record<string, string> }>()).errors }
/** Moves a period in time, as if its list had opened or closed. */
const shift = (code: string, opensAt: number, closesAt: number) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
  state.storage.sql.exec('UPDATE shopkit_po_periods SET opens_at = ?, closes_at = ? WHERE code = ?', opensAt, closesAt, code)
})

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  group = (await (await send('resellers', 'POST', { name: 'Gold', notes: '' })).json<ResellerGroup>()).id
  product = await (await send('products', 'POST', productInput(5, { name: 'Kisah 25 Nabi' }))).json<Product>()
  expect((await general(true)).status).toBe(200)
})

describe('the PO List setting', () => {
  it('is off by default; off, every route answers 404 and the data stays', async () => {
    const period = await add()
    expect((await general(false)).status).toBe(200)
    for (const [path, method, body] of [['po', 'GET'], ['po', 'POST', input()], [`po/${period.code}`, 'GET'], [`po/${period.code}`, 'PUT', input()],
      [`po/${period.code}/action`, 'POST', { action: 'publish' }], [`po/${period.code}`, 'DELETE']] as const) {
      expect([path, method, (await send(path, method, body)).status]).toEqual([path, method, 404])
    }
    await general(true)
    expect(await (await send(`po/${period.code}`)).json()).toEqual(period)
  })

  it('cannot be turned off while a list is open or closed, only once it is cancelled', async () => {
    const period = await add({ opensAt: Date.now() + DAY })
    await publish(period.code)
    expect((await general(false)).status).toBe(200)
    await general(true)
    for (const [opens, closes] of [[-HOUR, DAY], [-DAY, -HOUR]] as const) {
      await shift(period.code, Date.now() + opens, Date.now() + closes)
      expect((await errorsOf(await general(false))).poList).toContain('Seri Kisah Nabi')
    }
    expect((await send(`po/${period.code}/action`, 'POST', { action: 'cancel', reason: 'Percetakan batal' })).status).toBe(200)
    expect((await general(false)).status).toBe(200)
  })
})

describe('periods', () => {
  it('follow the clock once published', () => {
    const p = { status: 'published', opensAt: 100, closesAt: 200 } as const
    expect([99, 100, 199, 200].map((now) => poPhase(p, now))).toEqual(['scheduled', 'open', 'open', 'closed'])
    expect(poPhase({ ...p, status: 'draft' }, 150)).toBe('draft')
    expect(poPhase({ ...p, status: 'payment' }, 150)).toBe('payment')
  })

  it('start as a draft that may be incomplete, and publish only when complete', async () => {
    const draft = await add({ groupIds: [], items: [], opensAt: null, closesAt: null, payFrom: null, payUntil: null })
    expect(draft).toMatchObject({ code: expect.stringMatching(/^PO-/), status: 'draft', publishedAt: null })
    expect(Object.keys(await errorsOf(await publish(draft.code))).sort()).toEqual(['closesAt', 'groupIds', 'items', 'opensAt', 'payFrom', 'payUntil'])
    expect((await send(`po/${draft.code}`, 'PUT', input({ visibility: 'store' }))).status).toBe(200)
    expect(await (await publish(draft.code)).json()).toMatchObject({ status: 'published', visibility: 'store', items: [{ name: 'Kisah 25 Nabi', quota: 500, maxPerPartner: 200 }] })
    expect((await publish(draft.code)).status).toBe(409)
    expect((await (await send('po')).json<ListPage<PoSummary>>()).items).toMatchObject([{ code: draft.code, products: 1, groups: ['Gold'] }])
  })

  it('refuse wrong schedules, quotas, groups, and products', async () => {
    const now = Date.now()
    const digital = await (await send('products', 'POST', productInput(0, { name: 'Ebook', trackStock: false, digital: true, digitalNote: 'Link.', weightRules: [{ opts: [], grams: 0 }] }))).json<Product>()
    const cases: [Partial<PoInput>, string][] = [
      [{ name: ' ' }, 'name'], [{ closesAt: now - 2 * HOUR }, 'closesAt'], [{ payFrom: dayOf(now + DAY) }, 'payFrom'], [{ payUntil: dayOf(now + 29 * DAY) }, 'payUntil'],
      [{ readyOn: '2027-02-30' }, 'readyOn'], [{ reducePercent: 101 }, 'reducePercent'], [{ graceDays: -1 }, 'graceDays'], [{ groupIds: [group, 999] }, 'groupIds'],
      [{ items: [{ productId: 999, quota: null, maxPerPartner: null }] }, 'items'], [{ items: [{ productId: digital.id, quota: null, maxPerPartner: null }] }, 'items'],
      [{ items: [{ productId: product.id, quota: 0, maxPerPartner: null }] }, `quota:${product.id}`], [{ items: [{ productId: product.id, quota: 10, maxPerPartner: 11 }] }, `max:${product.id}`],
    ]
    for (const [extra, field] of cases) expect(Object.keys(await errorsOf(await send('po', 'POST', input(extra))))).toEqual([field])
    expect((await send('po', 'POST', { ...input(), items: 'x' })).status).toBe(400)
    const late = await add({ opensAt: now - 2 * DAY, closesAt: now - DAY })
    expect(Object.keys(await errorsOf(await publish(late.code)))).toEqual(['closesAt'])
  })

  it('keep their terms once open, and the whole list once closed', async () => {
    const other = await (await send('products', 'POST', productInput(5, { name: 'Buku Aktivitas' }))).json<Product>()
    const silver = (await (await send('resellers', 'POST', { name: 'Silver', notes: '' })).json<ResellerGroup>()).id
    const base = input()
    const { code } = await add(base)
    await publish(code)
    const put = (extra: Partial<PoInput>) => send(`po/${code}`, 'PUT', { ...base, ...extra })
    const extraItem = { productId: other.id, quota: null, maxPerPartner: null }
    expect(Object.keys(await errorsOf(await put({ opensAt: base.opensAt! - 1, reducePercent: 10, groupIds: [silver], items: [extraItem] }))).sort()).toEqual(['groupIds', 'items', 'opensAt', 'reducePercent'])
    expect(Object.keys(await errorsOf(await put({ closesAt: Date.now() - 1 })))).toEqual(['closesAt'])
    expect((await put({ groupIds: [group, silver], items: [...base.items, extraItem], closesAt: base.closesAt! + DAY })).status).toBe(200)

    const closed = { opensAt: Date.now() - 2 * DAY, closesAt: Date.now() - HOUR, groupIds: [group, silver], items: [...base.items, extraItem] }
    await shift(code, closed.opensAt, closed.closesAt)
    expect(Object.keys(await errorsOf(await put({ ...closed, closesAt: Date.now() + DAY, items: base.items, groupIds: [group] }))).sort()).toEqual(['closesAt', 'groupIds', 'items'])
    expect(await (await put({ ...closed, name: 'Cetakan 3', graceDays: 7 })).json()).toMatchObject({ name: 'Cetakan 3', graceDays: 7 })
  })

  it('are deleted as drafts and cancelled with a reason after that', async () => {
    const draft = await add()
    expect((await send(`po/${draft.code}/action`, 'POST', { action: 'cancel', reason: 'Tidak jadi' })).status).toBe(409)
    expect((await send(`po/${draft.code}`, 'DELETE')).status).toBe(200)
    expect((await send(`po/${draft.code}`)).status).toBe(404)
    const { code } = await add()
    await publish(code)
    expect((await send(`po/${code}`, 'DELETE')).status).toBe(409)
    expect(Object.keys(await errorsOf(await send(`po/${code}/action`, 'POST', { action: 'cancel', reason: '' })))).toEqual(['reason'])
    expect(await (await send(`po/${code}/action`, 'POST', { action: 'cancel', reason: 'Percetakan batal' })).json()).toMatchObject({ status: 'cancelled', cancelReason: 'Percetakan batal' })
    expect((await send(`po/${code}`, 'PUT', input())).status).toBe(409)
  })

  it('keep a product deleted from the store: it is archived', async () => {
    const { code } = await add()
    expect(await (await send(`products/${product.code}`, 'DELETE')).json()).toMatchObject({ archived: true })
    expect(await (await send(`po/${code}`)).json()).toMatchObject({ items: [{ name: 'Kisah 25 Nabi' }] })
    expect(Object.keys(await errorsOf(await publish(code)))).toEqual(['items'])
  })
})

it.skipIf(!MULTIPLE_ADMINS)('limited staff need po.view to read and po.manage to change', async () => {
  const { code } = await add()
  const staff = await accountSession(admin, 'kasir', 'admin')
  const id = (await (await send('staff')).json<StaffMember[]>()).find((m) => !m.self)!.id
  const limit = (permissions: Permission[]) => send(`staff/${id}`, 'PUT', { full: false, permissions })
  const as = async (path: string, method = 'GET', body?: unknown) => (await send(path, method, body, staff)).status
  await limit(['order.view'])
  expect([await as('po'), await as(`po/${code}`)]).toEqual([403, 403])
  await limit(['po.view'])
  expect([await as('po'), await as(`po/${code}`), await as('po', 'POST', input()), await as(`po/${code}`, 'PUT', input()), await as(`po/${code}`, 'DELETE'),
    await as(`po/${code}/action`, 'POST', { action: 'publish' })]).toEqual([200, 200, 403, 403, 403, 403])
  await limit(['po.manage'])
  expect([await as('po'), await as('products'), await as(`po/${code}/action`, 'POST', { action: 'publish' })]).toEqual([200, 200, 200])
})
