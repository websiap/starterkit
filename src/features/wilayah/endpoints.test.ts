// The Worker endpoints (docs/wilayah/SPEC.md, "Worker endpoints") on the small fixture dataset. The Vitest pool has no
// asset layer, so the tests hand the plugin a file reader over the generated files.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { useFileReader } from './files'
import { input, NO_STATS } from './fixture'
import { generate } from './generate'

const { files, version } = generate(input())
let ipCounter = 0
// Each test gets its own client address, so the rate limit of one never touches another.
const get = (path: string, headers: Record<string, string> = {}) => call(path, { ip: `203.0.113.${++ipCounter % 250}`, headers })

beforeEach(() => useFileReader(async path => files.get(path) ?? null))
afterEach(() => useFileReader(null))

describe('search', () => {
  it('finds a kecamatan by its name, with its full path, before the desa of the same name', async () => {
    const response = await get('/api/v1/search?q=karang+pilang')
    expect(response.status).toBe(200)
    const body = await response.json() as { query: string; data: unknown[] }
    expect(body.query).toBe('karang pilang')
    expect(body.data.slice(0, 2)).toEqual([
      { code: '35.78.01', name: 'Karang Pilang', level: 'district', path: 'Karang Pilang, Kota Surabaya, Jawa Timur' },
      { code: '35.78.01.1001', name: 'Karang Pilang', level: 'village', path: 'Karang Pilang, Karang Pilang, Kota Surabaya, Jawa Timur' },
    ])
  })

  it('corrects a typo when nothing is found, and says what it searched', async () => {
    const response = await get('/api/v1/search?q=karang+pilnag')
    expect(response.status).toBe(200)
    const body = await response.json() as { query: string; corrected?: string; data: { code: string }[] }
    expect(body.query).toBe('karang pilnag')
    expect(body.corrected).toBe('karang pilang')
    expect(body.data[0]!.code).toBe('35.78.01')
    expect('corrected' in (await (await get('/api/v1/search?q=karang+pilang')).json() as object)).toBe(false)
  })

  it('filters by level and limits the count', async () => {
    const districts = await (await get('/api/v1/search?q=karang&level=district')).json() as { data: { level: string }[] }
    expect(districts.data.map(hit => hit.level)).toEqual(['district'])
    const one = await (await get('/api/v1/search?q=karang&limit=1')).json() as { data: unknown[] }
    expect(one.data).toHaveLength(1)
  })

  it('matches words of the parents, so a query may name the city', async () => {
    const body = await (await get('/api/v1/search?q=pilang+surabaya')).json() as { data: { code: string }[] }
    expect(body.data.map(hit => hit.code)).toEqual(['35.78.01', '35.78.01.1001'])
    const none = await (await get('/api/v1/search?q=pilang+aceh')).json() as { data: unknown[] }
    expect(none.data).toEqual([])
  })

  it('ranks a region whose own name holds every word first', async () => {
    const body = await (await get('/api/v1/search?q=jawa+timur')).json() as { data: { code: string }[] }
    expect(body.data[0].code).toBe('35')
  })

  it('finds names with apostrophes and names of short words', async () => {
    const quoted = await (await get("/api/v1/search?q=ba'u")).json() as { data: { code: string }[] }
    expect(quoted.data.map(hit => hit.code)).toEqual(['11.01.02.2018'])
    const short = await (await get('/api/v1/search?q=tu+kluet')).json() as { data: { code: string }[] }
    expect(short.data[0].code).toBe('11.01.02.2019')
  })

  it('refuses a query that is too short and bad parameters', async () => {
    for (const query of ['q=ka', 'q=', 'q=karang&level=kota', 'q=karang&limit=0', 'q=karang&limit=51', `q=${'a'.repeat(101)}`]) {
      const response = await get(`/api/v1/search?${query}`)
      expect(response.status, query).toBe(400)
      expect(((await response.json()) as { error: string }).error, query).toBeTruthy()
    }
  })
})

describe('regions/{code}', () => {
  it('answers a kecamatan with its parents, path, and postal codes', async () => {
    expect(await (await get('/api/v1/regions/35.78.01')).json()).toEqual({
      code: '35.78.01', name: 'Karang Pilang', level: 'district',
      parents: [{ code: '35', name: 'Jawa Timur', level: 'province' }, { code: '35.78', name: 'Kota Surabaya', level: 'regency' }],
      path: 'Karang Pilang, Kota Surabaya, Jawa Timur',
      postal_codes: ['60221', '60222', '60223'],
    })
  })

  it('answers a desa with its one postal code and no area or population', async () => {
    const village = await (await get('/api/v1/regions/35.78.01.1004')).json() as Record<string, unknown>
    expect(village.postal_codes).toEqual(['60221'])
    expect(village.parents).toHaveLength(3)
    expect('area_km2' in village || 'population' in village).toBe(false)
  })

  it('answers a provinsi and a kabupaten/kota with area and population, without postal codes', async () => {
    expect(await (await get('/api/v1/regions/35')).json()).toEqual({
      code: '35', name: 'Jawa Timur', level: 'province', parents: [], path: 'Jawa Timur',
      area_km2: 350.54, population: { male: 1502000, female: 1518000, total: 3020000 },
    })
    const regency = await (await get('/api/v1/regions/35.78')).json() as Record<string, unknown>
    expect(regency.area_km2).toBe(350.54)
    expect(regency.population).toEqual({ male: 1502000, female: 1518000, total: 3020000 })
  })

  it('leaves the figures out where the data has none', async () => {
    const empty = generate(input(NO_STATS)).files
    useFileReader(async path => empty.get(path) ?? null)
    expect(await (await get('/api/v1/regions/11')).json()).toEqual({ code: '11', name: 'Aceh', level: 'province', parents: [], path: 'Aceh' })
    // A build from before stats.json existed answers the same.
    useFileReader(async path => (path === 'stats.json' ? null : files.get(path) ?? null))
    expect(await (await get('/api/v1/regions/11.01')).json()).not.toHaveProperty('population')
  })

  it('answers 404 for an unknown code and 400 for a malformed one', async () => {
    expect((await get('/api/v1/regions/99')).status).toBe(404)
    expect((await get('/api/v1/regions/35.78.09')).status).toBe(404)
    expect((await get('/api/v1/regions/35.78.09.1001')).status).toBe(404)
    expect((await get('/api/v1/regions/3x')).status).toBe(400)
  })
})

describe('postal-codes/{kodepos}', () => {
  it('lists the desa of a postal code, grouped by kecamatan', async () => {
    expect(await (await get('/api/v1/postal-codes/60221')).json()).toEqual({
      postal_code: '60221',
      districts: [{
        code: '35.78.01', name: 'Karang Pilang', path: 'Karang Pilang, Kota Surabaya, Jawa Timur',
        villages: [{ code: '35.78.01.1001', name: 'Karang Pilang' }, { code: '35.78.01.1004', name: 'Waru Gunung' }],
      }],
    })
  })

  it('answers 404 for an unknown postal code and 400 for a malformed one', async () => {
    expect((await get('/api/v1/postal-codes/99999')).status).toBe(404)
    expect((await get('/api/v1/postal-codes/6022')).status).toBe(400)
  })
})

describe('HTTP behaviour', () => {
  it('is cacheable, with an ETag of the data version, and answers 304 to a matching If-None-Match', async () => {
    const response = await get('/api/v1/regions/35.78.01', { Origin: 'https://toko.example' })
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    const etag = response.headers.get('ETag')!
    expect(etag).toMatch(new RegExp(`^"${version}-[0-9a-f]{8}"$`))
    const again = await get('/api/v1/regions/35.78.01', { 'If-None-Match': etag })
    expect(again.status).toBe(304)
    expect(await again.text()).toBe('')
    expect((await get('/api/v1/regions/35.78.02')).headers.get('ETag')).not.toBe(etag)
  })

  it('caches a 404 too, but not a 400', async () => {
    expect((await get('/api/v1/regions/99')).headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect((await get('/api/v1/regions/3x')).headers.get('Cache-Control')).toBe('no-store')
  })

  it('answers 503 while there is no data', async () => {
    useFileReader(async () => null)
    const response = await get('/api/v1/search?q=karang')
    expect(response.status).toBe(503)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('refuses writes', async () => {
    const response = await call('/api/v1/search?q=karang', { method: 'POST', body: {} })
    expect(response.status).toBeGreaterThanOrEqual(404)
    expect(response.status).toBeLessThan(406)
  })

  it('limits one client to 120 requests a minute', async () => {
    const ip = '198.51.100.7'
    const statuses: number[] = []
    for (let i = 0; i < 121; i++) statuses.push((await call('/api/v1/regions/35', { ip })).status)
    expect(statuses.slice(0, 120).every(status => status === 200)).toBe(true)
    const limited = await call('/api/v1/regions/35', { ip })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBe('60')
    expect(limited.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect((await call('/api/v1/regions/35', { ip: '198.51.100.8' })).status).toBe(200)
  })
})
