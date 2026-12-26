// A new store: its region data arrives when staff first open Home, never because a visitor asks, and buyers and staff
// are told what is missing until then.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CheckoutPreview } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import type { Product } from './contract'
import { SAMPLE, upstream } from './region-data.sample'
import type { HomeView } from './report'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })
afterEach(() => { vi.restoreAllMocks() })

const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))
const delivery = async () => (await (await call('/api/admin/shopkit/home', { cookie: admin })).json<HomeView>()).delivery
const first = () => call('/api/admin/shopkit/regions/sync?first=1', { method: 'POST', cookie: admin })
const sync = () => call('/api/admin/shopkit/regions/sync', { method: 'POST', cookie: admin })
const regions = () => inMain((sql) => sql.exec<{ code: string; name: string }>('SELECT code, name FROM shopkit_regions ORDER BY code').toArray())
const createProduct = async (extra = {}) => (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(5, extra) })).json<Product>()
const courier = { name: 'Kurir Toko', mode: 'checkout', note: '', image: null, hidden: false, rates: [{ region: '', kind: 'flat', price: 10_000, estimate: '' }] }

describe('a new store', () => {
  it('fetches region data once by itself, and Home then asks only for a courier', async () => {
    expect(await delivery()).toEqual({ regions: false, courier: false })
    const asked = upstream()
    expect(await (await first()).json()).toEqual({ changed: true, version: SAMPLE.version })
    expect(asked).toHaveLength(2)
    expect(await delivery()).toEqual({ regions: true, courier: false })
    await first()
    expect(asked).toHaveLength(2) // Home opened again: no request leaves the store
    await call('/api/admin/shopkit/couriers', { method: 'POST', cookie: admin, body: { ...courier, hidden: true } })
    expect(await delivery()).toEqual({ regions: true, courier: false })
    await call('/api/admin/shopkit/couriers', { method: 'POST', cookie: admin, body: courier })
    expect(await delivery()).toEqual({ regions: true, courier: true })
  })

  it('writes the data once when several tabs ask together', async () => {
    const asked = upstream()
    const answers = await Promise.all([first(), first(), first()].map(async (r) => (await r).json<{ changed: boolean }>()))
    expect(answers.filter((a) => a.changed)).toHaveLength(1)
    expect(asked).toHaveLength(2)
    // The button in two tabs may download twice, but writes once.
    await inMain((sql) => { sql.exec('DELETE FROM shopkit_regions'); sql.exec('DELETE FROM shopkit_region_sync') })
    const pressed = await Promise.all([sync(), sync()].map(async (r) => (await r).json<{ changed: boolean }>()))
    expect(pressed.filter((a) => a.changed)).toHaveLength(1)
  })

  it('never replaces data that is there, also when the source has a newer version', async () => {
    upstream()
    await sync()
    vi.restoreAllMocks()
    await inMain((sql) => { sql.exec("UPDATE shopkit_regions SET name = 'Tetap' WHERE code = '35.78.01'"); sql.exec('UPDATE shopkit_region_sync SET checked_at = 0') })
    const before = await regions()
    const asked = upstream(SAMPLE, { version: 'baru', etag: 'W/"baru"' })
    expect(await (await first()).json()).toEqual({ changed: false, version: SAMPLE.version })
    expect(asked).toEqual([])
    expect(await regions()).toEqual(before)
  })

  it('says why when the source does not answer, waits an hour before trying again, and the button works at once', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
    const failed = await first()
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ error: 'Data wilayah tidak bisa diambil (tidak terhubung). Coba lagi nanti.' })
    expect(await delivery()).toEqual({ regions: false, courier: false })
    vi.restoreAllMocks()

    const asked = upstream()
    expect(await (await first()).json()).toEqual({ changed: false, version: null })
    expect(asked).toEqual([])
    await inMain((sql) => sql.exec('UPDATE shopkit_region_sync SET checked_at = checked_at - 3600000'))
    expect(await (await first()).json()).toMatchObject({ changed: true })

    await inMain((sql) => { sql.exec('DELETE FROM shopkit_regions'); sql.exec('UPDATE shopkit_region_sync SET version = NULL, etag = NULL') })
    expect(await (await sync()).json()).toMatchObject({ changed: true })
  })

  it('tells buyers, without caching it and without asking the source', async () => {
    const asked = upstream()
    const product = await createProduct()
    const preview = async (code = product.code) => (await call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines: [{ code, combo: [], qty: 1 }], district: null } })).json<CheckoutPreview>()
    const search = () => call('/api/shopkit/regions?q=karang')
    expect((await preview()).delivers).toBe(false)
    const empty = await search()
    expect(empty.status).toBe(503)
    expect(empty.headers.get('Cache-Control')).toBe('no-store')
    expect(await empty.json()).toEqual({ error: expect.stringContaining('Hubungi toko') })
    expect(await (await call('/api/admin/shopkit/regions/search?q=karang', { cookie: admin })).json()).toEqual([])
    expect((await call('/api/shopkit/checkout', { method: 'POST', body: { ...BUYER, lines: [{ code: product.code, combo: [], qty: 1 }], shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000 } })).status).toBe(422)
    expect((await call('/api/admin/shopkit/regions/sync?first=1', { method: 'POST' })).status).toBe(401)
    expect(asked).toEqual([])

    await first()
    expect((await preview()).delivers).toBe(false) // still no courier
    expect((await search()).headers.get('Cache-Control')).toContain('max-age=3600')
    await call('/api/admin/shopkit/shipping', { method: 'PUT', cookie: admin, body: { weightRounding: 'ceil', pickup: true, pickupNote: '' } })
    expect((await preview()).delivers).toBe(true)
  })

  it('asks nothing of a store that sells only digital products', async () => {
    const ebook = await createProduct({ digital: true, trackStock: false, digitalFiles: [{ kind: 'link', name: 'Kelas', url: 'https://example.com/kelas' }], weightRules: [{ opts: [], grams: 0 }] })
    expect(ebook.digital).toBe(true)
    expect(await delivery()).toBeNull()
    const preview = await (await call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines: [{ code: ebook.code, combo: [], qty: 1 }], district: null } })).json<CheckoutPreview>()
    expect(preview.delivers).toBe(true)
    await createProduct()
    expect(await delivery()).toEqual({ regions: false, courier: false })
  })

  it('leaves a store that is set up as it was', async () => {
    const { order } = await readyStore(admin)
    expect(await delivery()).toEqual({ regions: true, courier: true })
    expect((await order()).url).toContain('/invoice/')
  })
})
