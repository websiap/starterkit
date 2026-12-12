import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GeneralSettings } from './contract'
import type { District, RegionStatus } from './region-data'
import { SAMPLE } from './region-data.sample'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const R = '/api/admin/shopkit/regions'
const BASE = 'https://wilayah.websiap.my.id'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })
afterEach(() => { vi.restoreAllMocks() })

/** The wilayah app as the test wants it; records what was asked. */
function upstream(data: unknown = SAMPLE, { version = SAMPLE.version, status = 200, etag = 'W/"e1"' } = {}) {
  const asked: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    asked.push(url)
    if (status !== 200) return new Response('down', { status })
    if (url === `${BASE}/api/v1/version.json`) return Response.json({ version })
    if (url === `${BASE}/api/v1/export/districts.json`) {
      const sent = new Headers(init?.headers).get('If-None-Match')
      if (sent === etag) return new Response(null, { status: 304 })
      return Response.json(data, { headers: { ETag: etag } })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  return asked
}
const sync = () => call(`${R}/sync`, { method: 'POST', cookie: admin })
const status = async () => (await call(R, { cookie: admin })).json<RegionStatus>()
const search = async (q: string) => (await call(`${R}/search?q=${encodeURIComponent(q)}`, { cookie: admin })).json<District[]>()

describe('region data', () => {
  it('syncs from the wilayah app, then only checks the version while it is unchanged', async () => {
    expect(await status()).toMatchObject({ source: BASE, version: null, counts: { provinces: 0, districts: 0 } })
    let asked = upstream()
    const first = await sync()
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ changed: true, version: SAMPLE.version })
    expect(asked).toEqual([`${BASE}/api/v1/version.json`, `${BASE}/api/v1/export/districts.json`])
    expect(await status()).toMatchObject({
      version: SAMPLE.version, dataSource: SAMPLE.source, attribution: SAMPLE.attribution, syncedAt: expect.any(Number),
      counts: { provinces: 2, regencies: 3, districts: 3, postalCodes: 5 },
    })

    vi.restoreAllMocks()
    asked = upstream()
    expect(await (await sync()).json()).toEqual({ changed: false, version: SAMPLE.version })
    expect(asked).toEqual([`${BASE}/api/v1/version.json`])

    // A new version whose file answers 304 for the stored ETag changes nothing either.
    vi.restoreAllMocks()
    upstream(SAMPLE, { version: 'next' })
    expect(await (await sync()).json()).toEqual({ changed: false, version: SAMPLE.version })
  })

  it('keeps the data it has when the wilayah app is down or sends a broken file', async () => {
    upstream()
    await sync()
    vi.restoreAllMocks()
    upstream(SAMPLE, { status: 503 })
    const down = await sync()
    expect(down.status).toBe(502)
    expect(await down.json()).toEqual({ error: 'Data wilayah tidak bisa diambil (HTTP 503). Coba lagi nanti.' })
    vi.restoreAllMocks()
    upstream({ ...SAMPLE, districts: [['35.99.01', 'Hilang', ['60000']]] }, { version: 'broken', etag: 'W/"e2"' })
    const broken = await sync()
    expect(broken.status).toBe(502)
    expect(await broken.json()).toEqual({ error: 'Data wilayah ditolak: Kecamatan 35.99.01 tidak punya kabupaten/kota.' })
    expect((await status()).counts.districts).toBe(3)
  })

  it('searches kecamatan by any part of their full name and lists their postal codes', async () => {
    upstream()
    await sync()
    expect((await search('karang')).map((d) => d.label)).toEqual(['Karang Pilang, Kota Surabaya, Jawa Timur'])
    expect((await search('pakis malang'))).toEqual([{ code: '35.07.23', name: 'Pakis', label: 'Pakis, Kabupaten Malang, Jawa Timur', postalCodes: ['65154'] }])
    expect((await search('jawa timur')).map((d) => d.name)).toEqual(['Karang Pilang', 'Pakis'])
    expect(await search('ka')).toEqual([])
    const district = await (await call(`${R}/35.78.01`, { cookie: admin })).json<District>()
    expect(district.postalCodes).toEqual(['60221', '60222', '60223'])
    expect((await call(`${R}/35.99.99`, { cookie: admin })).status).toBe(404)
  })

  it('lets staff point it at another copy of the wilayah app', async () => {
    expect((await call(R, { method: 'PUT', cookie: admin, body: { source: 'http://contoh.test' } })).status).toBe(422)
    expect((await call(R, { method: 'PUT', cookie: admin, body: { source: 'https://wilayah.contoh.test/' } })).status).toBe(200)
    expect((await status()).source).toBe('https://wilayah.contoh.test')
  })

  it('keeps the store address as a kecamatan from the list', async () => {
    upstream()
    await sync()
    const current = await (await call('/api/admin/shopkit/general', { cookie: admin })).json<GeneralSettings>()
    const save = (patch: Partial<GeneralSettings>) => call('/api/admin/shopkit/general', { method: 'PUT', cookie: admin, body: { ...current, ...patch } })
    expect(await (await save({ storeDistrict: '35.99.01' })).json()).toEqual({ errors: { storeDistrict: 'Pilih kecamatan dari daftar.' } })
    const saved = await (await save({ storeDistrict: '35.78.01', storePostalCode: '60222' })).json<GeneralSettings>()
    expect(saved).toMatchObject({ storeDistrict: '35.78.01', storePostalCode: '60222' })
    expect((await save({ storeDistrict: '' })).status).toBe(200)
  })

  it('is for staff only', async () => {
    const member = await accountSession(admin, 'kasir')
    expect((await call(`${R}/search?q=karang`, { cookie: member })).status).toBe(403)
    expect((await call(`${R}/sync`, { method: 'POST', cookie: member })).status).toBe(403)
  })
})
