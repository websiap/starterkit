// The public pages (docs/wilayah/SPEC.md, "Pages") on the fixture dataset: no session, Indonesian, the copyright
// notices, and examples taken from the files themselves.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { useFileReader } from './files'
import { input } from './fixture'
import { changelogFiles, type ChangeEntry } from './changes'
import { generate } from './generate'

const { files, version } = generate(input())
const versionFile = JSON.parse(files.get('version.json')!) as Pick<ChangeEntry, 'source_edited' | 'source_commits' | 'counts'>
const entry = (overrides: Partial<ChangeEntry>): ChangeEntry => ({
  version, previous: null, ...versionFile, added: [], removed: [], renamed: [], postal: [], ...overrides,
})
for (const [path, body] of changelogFiles([
  entry({ version: '20251201-0000000a' }),
  entry({ version: '20260101-0000000a', previous: '20251201-0000000a', stats: [['35', 'Jawa Timur'], ['35.78', 'Kota Surabaya']] }),
  entry({
    previous: '20260101-0000000a',
    added: [['35.78.02.1001', 'Jambangan']],
    renamed: [['35.78.01.1001', 'Karangpilang', 'Karang Pilang']],
    postal: [['35.78.01.1004', '60229', '60221']],
    stats: [['35.78', 'Kota Surabaya']],
  }),
])) files.set(path, body)
let ipCounter = 0
const get = (path: string) => call(path, { ip: `192.0.2.${++ipCounter % 250}` })
const html = async (path: string, status = 200) => {
  const response = await get(path)
  expect(response.status, path).toBe(status)
  expect(response.headers.get('Content-Type'), path).toMatch(/^text\/html/)
  return response.text()
}

beforeEach(() => useFileReader(async path => files.get(path) ?? null))
afterEach(() => useFileReader(null))

describe('public pages', () => {
  it('home: what the API is, a search form, the counts, the credit', async () => {
    const page = await html('/')
    expect(page).toContain('action="/cari"')
    expect(page).toContain('href="/dokumentasi"')
    expect(page).toContain('href="/atribusi"')
    expect(page).toContain('Kepmendagri No 300.2.2-2138 Tahun 2025')
    expect(page).toContain('© 2017-2025 Cahya DSN')
  })

  it('search page: results with their full path and level, each linking to its JSON', async () => {
    const page = await html('/cari?q=karang+pilang')
    expect(page).toContain('Karang Pilang, Kota Surabaya, Jawa Timur')
    expect(page).toContain('Kecamatan')
    expect(page).toContain('href="/api/v1/regions/35.78.01"')
    expect(page).toContain('value="karang pilang"')
  })

  it('search page: a form alone without a query, the reason for a refused one, a note when nothing matches', async () => {
    expect(await html('/cari')).toContain('action="/cari"')
    expect(await html('/cari?q=ka', 400)).toContain('Kata kunci minimal 3 huruf.')
    expect(await html('/cari?q=zzzzz')).toContain('Tidak ada wilayah yang cocok')
  })

  it('search page: says which words it searched when it corrected a typo', async () => {
    const page = await html('/cari?q=karang+pilnag')
    expect(page).toContain('Menampilkan hasil untuk «karang pilang»')
    expect(page).toContain('Karang Pilang, Kota Surabaya, Jawa Timur')
  })

  it('docs: every endpoint with examples from the real files, the base URL, and the rules', async () => {
    const page = await html('/dokumentasi')
    for (const path of ['/api/v1/version.json', '/api/v1/provinces.json', '/api/v1/regencies/', '/api/v1/districts/',
      '/api/v1/villages/', '/api/v1/export/districts.json', '/api/v1/search', '/api/v1/regions/', '/api/v1/postal-codes/']) {
      expect(page, path).toContain(path)
    }
    expect(page).toContain('http://example.com/api/v1')
    expect(page).toContain('Karang Pilang')
    expect(page).toContain('wilayah.id')
    expect(page).toContain('_index')
    expect(page).toContain('429')
    expect(page).toContain('action="/coba"')
    expect(page).toContain('salah ketik')
    expect(page).toContain('http://example.com/api/v1/mcp')
    expect(page).toContain('claude mcp add --transport http wilayah http://example.com/api/v1/mcp')
    expect(page).toContain('href="/api/v1/openapi.json"')
    expect(page).toContain('<code>/api/v1/stats.json</code>')
    expect(page).toContain('&quot;area_km2&quot;: 4524.751')
    expect(page).toContain('<code>wilayah.search</code>')
    expect(page).toContain('corrected')
  })

  it('attribution: both sources, their notices, and the decree; also as plain text', async () => {
    const page = await html('/atribusi')
    expect(page).toContain('Copyright (c) 2017-2025 Cahya DSN')
    expect(page).toContain('Copyright (c) 2024 Cahya DSN')
    expect(page).toContain('Luas: Badan Informasi Geospasial')
    expect(page).toContain('Kepmendagri No 300.2.2-2138 Tahun 2025')
    const text = await get('/atribusi.txt')
    expect(text.headers.get('Content-Type')).toMatch(/^text\/plain/)
    expect(await text.text()).toBe(files.get('LICENSE-DATA.txt'))
  })

  it('"Coba" forms lead to the API URL they describe', async () => {
    const tries: [string, string][] = [
      ['/coba?jenis=search&q=karang+pilang', '/api/v1/search?q=karang+pilang'],
      ['/coba?jenis=regions&kode=35.78.01', '/api/v1/regions/35.78.01'],
      ['/coba?jenis=postal-codes&kode=60221', '/api/v1/postal-codes/60221'],
      ['/coba?jenis=regencies&kode=35', '/api/v1/regencies/35.json'],
      ['/coba?jenis=districts&kode=35.78', '/api/v1/districts/35.78.json'],
      ['/coba?jenis=villages&kode=35.78.01', '/api/v1/villages/35.78.01.json'],
      ['/coba?jenis=export-villages&kode=35', '/api/v1/export/villages/35.json'],
    ]
    for (const [from, to] of tries) {
      const response = await get(from)
      expect(response.status, from).toBe(302)
      expect(response.headers.get('Location'), from).toBe(to)
    }
    expect(await html('/coba?jenis=regions&kode=3x', 400)).toContain('Kode')
    expect((await get('/coba?jenis=admin&kode=35')).status).toBe(400)
  })

  it('changelog: every version newest first, and each version\'s changes with where the region is', async () => {
    const index = await html('/perubahan')
    expect(index.indexOf(version)).toBeLessThan(index.indexOf('20260101-0000000a'))
    expect(index).toContain('versi saat ini')
    expect(index).toContain('1 wilayah baru, 1 berganti nama, 1 berganti kode pos, 1 berganti luas atau penduduk.')
    expect(index).toContain('Versi pertama yang diterbitkan.')
    expect(index).toContain(`href="/perubahan/${version}"`)

    const page = await html(`/perubahan/${version}`)
    expect(page).toContain('Berganti nama (1)')
    expect(page).toContain('Karangpilang → <strong>Karang Pilang</strong>')
    expect(page).toContain('Desa/kelurahan, Karang Pilang, Kota Surabaya, Jawa Timur')
    expect(page).toContain('60229 → <strong>60221</strong>')
    expect(page).toContain('Berganti luas atau penduduk (1)')
    expect(page).toContain('Kabupaten/kota, Jawa Timur')
    expect(page).toContain('Wilayah baru (1)')
    expect(page).not.toContain('Wilayah dihapus')
    expect(page).toContain('href="/perubahan/20260101-0000000a"')
    expect(page).toContain(`href="/api/v1/changes/${version}.json"`)

    expect(await html('/perubahan/20251201-0000000a')).toContain('Versi pertama yang diterbitkan di situs ini.')
    await html('/perubahan/20991231-ffffffff', 404)
    await html('/perubahan/../version', 404)
  })

  it('changelog: the first version with area and population says the figures are new, not changed', async () => {
    const counts = '2 provinsi dan kabupaten/kota kini punya data luas dan penduduk.'
    const index = await html('/perubahan')
    expect(index).toContain(counts)
    expect(index).not.toContain('2 berganti luas atau penduduk')
    const page = await html('/perubahan/20260101-0000000a')
    expect(page).toContain(counts)
    expect(page).toContain('Kini punya data luas dan penduduk (2)')
    expect(page).not.toContain('Berganti luas atau penduduk')
  })

  it('changelog: promises new data only with a new version of the app', async () => {
    const index = await html('/perubahan')
    expect(index).not.toContain('Setiap kali sumbernya berubah')
    expect(index.replace(/\s+/g, ' ')).toContain('datanya hanya berubah kalau aplikasinya diperbarui ke versi yang membawa data baru')
  })

  it('credits the data on every public page, the 404 page included', async () => {
    for (const path of ['/', '/cari', '/dokumentasi', '/atribusi', '/perubahan']) {
      expect(await html(path), path).toContain('© 2017-2025 Cahya DSN, berlisensi MIT')
    }
    expect(await html('/tidak-ada', 404)).toContain('© 2017-2025 Cahya DSN, berlisensi MIT')
  })

  it('shows no login link: the public has no account here', async () => {
    for (const path of ['/', '/cari', '/dokumentasi', '/atribusi', '/perubahan']) {
      const page = await html(path)
      expect(page, path).not.toContain('Masuk')
      expect(page, path).not.toContain('href="/admin"')
    }
  })

  it('keeps the account areas behind the login', async () => {
    expect((await get('/admin')).status).toBe(302)
    expect((await get('/app')).status).toBe(302)
  })
})
