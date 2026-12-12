import { describe, expect, it } from 'vitest'
import { parentOf, parseRegionExport, searchText } from './region-data'
import { SAMPLE } from './region-data.sample'


describe('region export', () => {
  it('reads the export, giving each region its parent and full label', () => {
    const parsed = parseRegionExport(SAMPLE)
    if ('error' in parsed) throw new Error(parsed.error)
    expect(parsed.version).toBe('20260213-2cd4808e')
    expect(parsed.regions.find((r) => r.code === '35.78.01')).toEqual({
      code: '35.78.01', level: 3, name: 'Karang Pilang', parent: '35.78', label: 'Karang Pilang, Kota Surabaya, Jawa Timur',
      search: 'karang pilang kota surabaya jawa timur',
    })
    expect(parsed.regions.find((r) => r.code === '35.78')).toMatchObject({ level: 2, parent: '35', label: 'Kota Surabaya, Jawa Timur' })
    expect(parsed.regions.find((r) => r.code === '35')).toMatchObject({ level: 1, parent: null, label: 'Jawa Timur' })
    expect(parsed.postalCodes).toContainEqual(['35.78.01', '60222'])
    expect(parsed.postalCodes).toHaveLength(5)
  })

  it('refuses a file that is not the export', () => {
    const bad = (patch: Record<string, unknown>) => parseRegionExport({ ...SAMPLE, ...patch })
    expect(bad({ version: '' })).toEqual({ error: expect.stringContaining('versi') })
    expect(bad({ districts: [['35.99.01', 'Hilang', ['60000']]] })).toEqual({ error: 'Kecamatan 35.99.01 tidak punya kabupaten/kota.' })
    expect(bad({ districts: [['35.78.01', 'Karang Pilang', ['6022']]] })).toEqual({ error: expect.stringContaining('35.78.01') })
    expect(bad({ regencies: [['35.78', '']] })).toEqual({ error: expect.stringContaining('35.78') })
    expect(bad({ provinces: [['35', 'Jawa Timur'], ['35', 'Lagi']] })).toEqual({ error: 'Kode 35 muncul dua kali.' })
    expect(parseRegionExport('halo')).toEqual({ error: expect.any(String) })
  })

  it('normalizes text for search and finds parents', () => {
    expect(searchText('Kota  Bau-Bau, Sulawesi Tenggara')).toBe('kota bau bau sulawesi tenggara')
    expect(searchText('Pondok Gedé')).toBe('pondok gede')
    expect(parentOf('35.78.01')).toBe('35.78')
    expect(parentOf('35')).toBeNull()
  })
})
