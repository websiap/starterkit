// The acceptance numbers of docs/wilayah/SPEC.md on the real data. The committed files under public/api/v1 are
// checked always; regenerating them from data/wilayah/ (`bun run wilayah:data`, gitignored) is checked when those
// files are present, and must give the committed files byte for byte (nobody edited the output by hand).
import { describe, expect, it } from 'vitest'
import { generate } from './generate'
import { fileOperation } from './openapi'
import { parseAreas, parsePopulation, parsePostalCodes, parseRegions } from './parse'
import sources from '../../../scripts/wilayah/sources.json'

const committed = import.meta.glob<string>([
  '/public/api/v1/version.json',
  '/public/api/v1/provinces.json',
  '/public/api/v1/regencies/35.json',
  '/public/api/v1/districts/35.78.json',
  '/public/api/v1/villages/35.78.01.json',
  '/public/api/v1/export/districts.json',
  '/public/api/v1/export/villages/35.json',
  '/public/api/v1/_index/names.json',
  '/public/api/v1/_index/search/kar.json',
  '/public/api/v1/_index/postal/602.json',
  '/public/api/v1/LICENSE-DATA.txt',
  '/public/api/v1/changes.json',
  '/public/api/v1/stats.json',
], { query: '?raw', import: 'default', eager: true })
const file = (path: string) => {
  const body = committed[`/public/api/v1/${path}`]
  if (body === undefined) throw new Error(`public/api/v1/${path} is not committed`)
  return body
}

const sourcesOnDisk = import.meta.glob<string>('/data/wilayah/*', { query: '?raw', import: 'default', eager: true })
const source = (name: string) => sourcesOnDisk[`/data/wilayah/${name}`]
const haveSources = ['wilayah.sql', 'wilayah_kodepos.sql', 'wilayah_luas.sql', 'wilayah_penduduk.sql', 'wilayah.LICENSE', 'wilayah_kodepos.LICENSE'].every(name => source(name) !== undefined)

describe('committed region files', () => {
  it('count every level as the source does', () => {
    expect(JSON.parse(file('version.json')).counts).toEqual({ province: 38, regency: 514, district: 7285, village: 83762, postal_codes: 10632 })
    const exported = JSON.parse(file('export/districts.json')) as { districts: [string, string, string[]][] }
    expect(exported.districts).toHaveLength(7285)
    expect(exported.districts.reduce((sum, [, , postal]) => sum + postal.length, 0)).toBe(11580)
  })

  it('export every desa of a provinsi with its postal code', () => {
    const exported = JSON.parse(file('export/villages/35.json')) as { province: string[]; villages: [string, string, string][] }
    expect(exported.province).toEqual(['35', 'Jawa Timur'])
    expect(exported.villages.filter(([code]) => code.startsWith('35.78.01.'))).toEqual(
      JSON.parse(file('villages/35.78.01.json')).data.map((v: { code: string; name: string; postal_code: string }) => [v.code, v.name, v.postal_code]))
    expect(exported.villages.every(([code, , postal]) => code.startsWith('35.') && /^\d{5}$/.test(postal))).toBe(true)
  })

  it('give Karang Pilang (35.78.01) its parents and postal codes', () => {
    const districts = JSON.parse(file('districts/35.78.json'))
    expect(districts.data[0]).toEqual({ code: '35.78.01', name: 'Karang Pilang', postal_codes: ['60221', '60222', '60223'] })
    expect(districts.meta.parents).toEqual([
      { code: '35', name: 'Jawa Timur', level: 'province' }, { code: '35.78', name: 'Kota Surabaya', level: 'regency' },
    ])
    expect(JSON.parse(file('_index/postal/602.json'))['60221'].filter((code: string) => code.startsWith('35.78.01.'))).toHaveLength(2)
    expect(JSON.parse(file('_index/search/kar.json'))).toContainEqual(['35.78.01', 'Karang Pilang'])
  })

  it('list the published data version in the changelog', () => {
    const { version } = JSON.parse(file('version.json'))
    expect(JSON.parse(file('changes.json')).data[0].version).toBe(version)
  })

  it('match the schemas of the OpenAPI document', () => {
    for (const path of Object.keys(committed)) {
      const relative = path.slice('/public/api/v1/'.length)
      const operation = fileOperation(relative)
      if (!operation) continue
      const parsed = operation.schema.safeParse(JSON.parse(file(relative)))
      expect(parsed.success, `${relative}: ${parsed.error?.message}`).toBe(true)
    }
  })

  it('give every provinsi and kabupaten/kota its area and population, adding up to Indonesia', () => {
    const stats = JSON.parse(file('stats.json')) as { indonesia: unknown; data: (string | number | null)[][] }
    expect(stats.data).toHaveLength(552)
    expect(stats.data.every(row => !row.includes(null))).toBe(true)
    expect(stats.indonesia).toEqual({ area_km2: 1890179.784, population: { male: 143863392, female: 141110251, total: 284973643 } })
    // The source's `11.1`, repaired by name.
    expect(stats.data.find(row => row[0] === '11.10')).toEqual(['11.10', 'Kabupaten Aceh Singkil', 1851.615, 70857, 69604, 140461])
    expect(file('LICENSE-DATA.txt')).toContain('Luas wilayah: Badan Informasi Geospasial')
  })

  it('carry both copyright notices', () => {
    expect(file('LICENSE-DATA.txt')).toContain('Copyright (c) 2017-2025 Cahya DSN')
    expect(file('LICENSE-DATA.txt')).toContain('Copyright (c) 2024 Cahya DSN')
  })
})

describe.skipIf(!haveSources)('regenerating from data/wilayah/', () => {
  it('gives the committed files byte for byte', () => {
    const { files } = generate({
      regions: parseRegions(source('wilayah.sql')),
      postal: parsePostalCodes(source('wilayah_kodepos.sql')),
      areas: parseAreas(source('wilayah_luas.sql')),
      population: parsePopulation(source('wilayah_penduduk.sql')),
      sources: {
        wilayah: { repository: sources.wilayah.repository, commit: sources.wilayah.commit },
        wilayah_kodepos: { repository: sources.wilayah_kodepos.repository, commit: sources.wilayah_kodepos.commit },
      },
      licenses: { wilayah: source('wilayah.LICENSE'), wilayah_kodepos: source('wilayah_kodepos.LICENSE') },
    })
    expect(files.size).toBe(11542) // 11,142, 361 typo dictionary files, 38 village exports, stats.json; the changelog files come from build.ts
    const villages = [...files].filter(([path]) => path.startsWith('export/villages/'))
    expect(villages).toHaveLength(38)
    expect(villages.reduce((sum, [, body]) => sum + JSON.parse(body).villages.length, 0)).toBe(83762)
    for (const path of Object.keys(committed)) {
      const relative = path.slice('/public/api/v1/'.length)
      if (relative === 'changes.json') continue
      expect(files.get(relative), relative).toBe(committed[path])
    }
    // Every public file, not only the committed samples above, has the shape the OpenAPI document gives it.
    for (const [path, body] of files) {
      const operation = fileOperation(path)
      if (!operation) continue
      const parsed = operation.schema.safeParse(JSON.parse(body))
      if (!parsed.success) expect.fail(`${path}: ${parsed.error.message}`)
    }
  })
})
