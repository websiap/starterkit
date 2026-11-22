// The wilayah.id proxy (INVENTORY 9.9) and the structured address on the profile. The upstream is injected, so the
// tests never touch the network; the caches (memory, Cache API) are real.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { wilayahList, wilayahQuery } from './wilayah'

const inMain = <R,>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

// One stub upstream: a counter per path, so the tests can see how often it was hit.
const hits = new Map<string, number>()
const fixture = (path: string) => JSON.stringify({
  data: path === 'provinces.json'
    ? [{ code: '31', name: 'DKI Jakarta' }, { code: '36', name: 'Banten' }]
    : [{ code: `${path.replace('.json', '').split('/')[1]}.71`, name: 'Kota Administrasi Jakarta Pusat' }],
})

const load = (path: string) => {
  hits.set(path, (hits.get(path) ?? 0) + 1)
  return Promise.resolve(fixture(path))
}

beforeEach(() => {
  hits.clear()
  vi.unstubAllGlobals()
})

describe('wilayahQuery', () => {
  test('accepts the four shapes and refuses anything else', () => {
    expect(wilayahQuery(['provinces'])).toEqual({ kind: 'provinces', code: null })
    expect(wilayahQuery(['regencies', '31'])).toEqual({ kind: 'regencies', code: '31' })
    expect(wilayahQuery(['districts', '31.71'])).toEqual({ kind: 'districts', code: '31.71' })
    expect(wilayahQuery(['villages', '31.71.06'])).toEqual({ kind: 'villages', code: '31.71.06' })
    expect(wilayahQuery(['regencies'])).toBeNull()
    expect(wilayahQuery(['regencies', 'abc'])).toBeNull()
    expect(wilayahQuery(['villages', '31'])).toBeNull()
    expect(wilayahQuery(['provinces', '31'])).toBeNull()
    expect(wilayahQuery(['provinces', '31', '71'])).toBeNull()
    expect(wilayahQuery(['countries', 'ID'])).toBeNull()
  })
})

describe('wilayahList', () => {
  test('serves the upstream once and then serves from memory', async () => {
    const key = new URL('http://example.com/api/wilayah/provinces')
    const first = await wilayahList(wilayahQuery(['provinces'])!, key, load)
    const second = await wilayahList(wilayahQuery(['provinces'])!, key, load)
    expect(first).toEqual({ data: [{ code: '31', name: 'DKI Jakarta' }, { code: '36', name: 'Banten' }] })
    expect(second).toEqual(first)
    expect(hits.get('provinces.json')).toBe(1)
  })

  test('keeps serving when the upstream goes down after a successful fetch', async () => {
    const key = new URL('http://example.com/api/wilayah/regencies/11')
    expect(await wilayahList(wilayahQuery(['regencies', '11'])!, key, load)).toEqual({ data: [{ code: '11.71', name: 'Kota Administrasi Jakarta Pusat' }] })
    expect(await wilayahList(wilayahQuery(['regencies', '11'])!, key, () => Promise.resolve(null))).toEqual({ data: [{ code: '11.71', name: 'Kota Administrasi Jakarta Pusat' }] })
    expect(hits.get('regencies/11.json')).toBe(1)
  })

  test('answers unavailable on an upstream failure, a malformed list and a rejection', async () => {
    const key = new URL('http://example.com/api/wilayah/regencies/12')
    expect(await wilayahList(wilayahQuery(['regencies', '12'])!, key, () => Promise.resolve(null))).toBe('unavailable')
    expect(await wilayahList(wilayahQuery(['regencies', '12'])!, key, () => Promise.resolve('{"data":[{"code":"x"}]}'))).toBe('unavailable')
    expect(await wilayahList(wilayahQuery(['regencies', '12'])!, key, () => Promise.reject(new Error('down')))).toBe('unavailable')
  })

  // The Cache API layer itself is unimplemented in the local test runtime (workerd), so it is exercised only in
  // production; the memory layer above it is what the tests can see.
})

describe('the region routes', () => {
  test('need a session', async () => {
    expect((await call('/api/wilayah/provinces')).status).toBe(401)
  })

  test('serve a list through the real handler, or 503 with the way back to free text when the upstream is down', async () => {
    const { cookie } = await bootstrapAdmin()
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('nope', { status: 500 })))
    const down = await call('/api/wilayah/regencies/21', { cookie })
    expect(down.status).toBe(503)
    expect(await down.json()).toEqual({ error: 'Layanan wilayah sedang tidak tersedia. Alamat tetap bisa ditulis langsung.' })
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(fixture('regencies/22.json'), { headers: { 'content-type': 'application/json' } })))
    const up = await call('/api/wilayah/regencies/22', { cookie })
    expect(up.status).toBe(200)
    expect(await up.json()).toEqual({ data: [{ code: '22.71', name: 'Kota Administrasi Jakarta Pusat' }] })
  })

  test('refuse a malformed code, and a level the proxy does not serve', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/wilayah/regencies/abc', { cookie })).status).toBe(400)
    expect((await call('/api/wilayah/villages/31', { cookie })).status).toBe(400)
    expect((await call('/api/wilayah/provinces/31', { cookie })).status).toBe(404)
  })
})

describe('the structured address on the profile', () => {
  const region = {
    province: { code: '31', name: 'DKI Jakarta' },
    regency: { code: '31.71', name: 'Kota Administrasi Jakarta Pusat' },
    district: { code: '31.71.06', name: 'Cilandak' },
    village: null,
  }

  test('saves and reads back code and name', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: 'Rina', region } })
    const { profile } = await call('/api/akun/profil', { cookie }).then(r => r.json<{ profile: { region: typeof region | null } }>())
    expect(profile.region).toEqual(region)
  })

  test('refuses a level without its parent, and a malformed item', async () => {
    const { cookie } = await bootstrapAdmin()
    const base = { name: 'Rina' }
    expect((await call('/api/akun/profil', { method: 'PUT', cookie, body: { ...base, region: { regency: region.regency } } })).status).toBe(400)
    expect((await call('/api/akun/profil', { method: 'PUT', cookie, body: { ...base, region: { province: region.province, village: { code: '31.71.06.9999', name: 'X' } } } })).status).toBe(400)
    expect((await call('/api/akun/profil', { method: 'PUT', cookie, body: { ...base, region: { province: { code: 'bad', name: 'X' } } } })).status).toBe(400)
  })

  test('an empty region clears a saved one, and the free-text address stays independent', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: 'Rina', address: 'Jl. Kenanga 12', region } })
    await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: 'Rina', address: 'Jl. Kenanga 12', region: null } })
    const { profile } = await call('/api/akun/profil', { cookie }).then(r => r.json<{ profile: { address: string; region: unknown } }>())
    expect(profile.address).toBe('Jl. Kenanga 12')
    expect(profile.region).toBeNull()
  })

  test('a party row whose region JSON is unreadable reads back as absent', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: 'Rina', region } })
    await inMain(sql => sql.exec(`UPDATE donations_parties SET region = '{oops' WHERE name = 'Rina'`))
    const { profile } = await call('/api/akun/profil', { cookie }).then(r => r.json<{ profile: { region: unknown } }>())
    expect(profile.region).toBeNull()
  })
})
