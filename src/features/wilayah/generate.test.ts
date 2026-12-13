import { describe, expect, it } from 'vitest'
import { DataError, generate, searchKeys, type GenerateInput } from './generate'
import { POSTAL, REGIONS, input } from './fixture'

const json = (files: Map<string, string>, path: string) => {
  const body = files.get(path)
  if (body === undefined) throw new Error(`no file ${path}`)
  return JSON.parse(body)
}

describe('generate', () => {
  const { files, version, counts } = generate(input())

  it('counts each level and the distinct postal codes', () => {
    expect(counts).toEqual({ province: 2, regency: 2, district: 4, village: 8, postal_codes: 6 })
    expect(version).toMatch(/^20260213-[0-9a-f]{8}$/)
    expect(json(files, 'version.json')).toEqual({
      version,
      source: 'Kepmendagri No 300.2.2-2138 Tahun 2025',
      source_edited: { wilayah: '2026-02-13 16:45:21', wilayah_kodepos: '2025-06-30 10:32:27' },
      source_commits: { wilayah: 'cahyadsn/wilayah@aaaa', wilayah_kodepos: 'cahyadsn/wilayah_kodepos@bbbb' },
      counts,
      attribution: 'Data: cahyadsn/wilayah © 2017-2025 Cahya DSN dan cahyadsn/wilayah_kodepos © 2024 Cahya DSN, lisensi MIT.',
    })
  })

  it('writes the wilayah.id list shapes, with parents in meta', () => {
    expect(json(files, 'provinces.json')).toEqual({
      data: [{ code: '11', name: 'Aceh' }, { code: '35', name: 'Jawa Timur' }],
      meta: { version, parents: [] },
    })
    expect(json(files, 'regencies/35.json')).toEqual({
      data: [{ code: '35.78', name: 'Kota Surabaya' }],
      meta: { version, parents: [{ code: '35', name: 'Jawa Timur', level: 'province' }] },
    })
    expect(json(files, 'districts/35.78.json')).toEqual({
      data: [
        { code: '35.78.01', name: 'Karang Pilang', postal_codes: ['60221', '60222', '60223'] },
        { code: '35.78.02', name: 'Jambangan', postal_codes: ['60232'] },
      ],
      meta: {
        version,
        parents: [{ code: '35', name: 'Jawa Timur', level: 'province' }, { code: '35.78', name: 'Kota Surabaya', level: 'regency' }],
      },
    })
    const villages = json(files, 'villages/35.78.01.json')
    expect(villages.data[0]).toEqual({ code: '35.78.01.1001', name: 'Karang Pilang', postal_code: '60221' })
    expect(villages.data).toHaveLength(4)
    expect(villages.meta.parents.at(-1)).toEqual({ code: '35.78.01', name: 'Karang Pilang', level: 'district' })
  })

  it('collapses stray whitespace in names', () => {
    expect(json(files, 'districts/35.78.json').data[0].name).toBe('Karang Pilang')
  })

  it('keeps every file in the shape donations\' wilayah.id parser accepts (commit 7171c1388)', () => {
    // Copied from usecase/donations src/features/donations/wilayah.ts at 7171c1388 (parse).
    const parse = (body: string) => {
      const parsed = JSON.parse(body) as { data?: unknown }
      if (!Array.isArray(parsed.data)) return null
      for (const entry of parsed.data) {
        const { code, name } = entry as Record<string, unknown>
        if (typeof code !== 'string' || !/^\d{2}(\.\d{2,4}){0,3}$/.test(code)) return null
        if (typeof name !== 'string' || !name.trim() || name.length > 120) return null
      }
      return parsed.data
    }
    for (const path of ['provinces.json', 'regencies/35.json', 'districts/35.78.json', 'villages/35.78.01.json']) {
      expect(parse(files.get(path)!), path).not.toBeNull()
    }
  })

  it('writes the village-level export, one file per provinsi, with each desa\'s postal code', () => {
    expect(json(files, 'export/villages/35.json')).toEqual({
      version,
      source: 'Kepmendagri No 300.2.2-2138 Tahun 2025',
      attribution: json(files, 'version.json').attribution,
      province: ['35', 'Jawa Timur'],
      villages: [
        ['35.78.01.1001', 'Karang Pilang', '60221'],
        ['35.78.01.1002', 'Kebraon', '60222'],
        ['35.78.01.1003', 'Kedurus', '60223'],
        ['35.78.01.1004', 'Waru Gunung', '60221'],
        ['35.78.02.1001', 'Jambangan', '60232'],
      ],
    })
    expect(json(files, 'export/villages/11.json').villages).toHaveLength(3)
    expect([...files.keys()].filter(path => path.startsWith('export/villages/'))).toEqual(['export/villages/11.json', 'export/villages/35.json'])
  })

  it('writes a compact export of every level down to kecamatan, with postal codes', () => {
    expect(json(files, 'export/districts.json')).toEqual({
      version,
      source: 'Kepmendagri No 300.2.2-2138 Tahun 2025',
      attribution: json(files, 'version.json').attribution,
      provinces: [['11', 'Aceh'], ['35', 'Jawa Timur']],
      regencies: [['11.01', 'Kabupaten Aceh Selatan'], ['35.78', 'Kota Surabaya']],
      districts: [
        ['11.01.01', 'Bakongan', ['23773']],
        ['11.01.02', 'Kluet Utara', ['23771']],
        ['35.78.01', 'Karang Pilang', ['60221', '60222', '60223']],
        ['35.78.02', 'Jambangan', ['60232']],
      ],
    })
  })

  it('writes the internal indexes: names, search shards, postal shards', () => {
    expect(json(files, '_index/names.json')).toEqual({
      '11': 'Aceh', '11.01': 'Kabupaten Aceh Selatan', '11.01.01': 'Bakongan', '11.01.02': 'Kluet Utara',
      '35': 'Jawa Timur', '35.78': 'Kota Surabaya', '35.78.01': 'Karang Pilang', '35.78.02': 'Jambangan',
    })
    expect(json(files, '_index/search/kar.json')).toEqual([['35.78.01', 'Karang Pilang'], ['35.78.01.1001', 'Karang Pilang']])
    expect(json(files, '_index/search/kot.json')).toEqual([['35.78', 'Kota Surabaya']])
    expect(json(files, '_index/search/tu.json')).toEqual([['11.01.02.2019', 'Tu']])
    expect(json(files, '_index/search/bau.json')).toEqual([['11.01.02.2018', "Pasi Kuala Ba'u"]])
    expect(json(files, '_index/postal/602.json')).toEqual({
      '60221': ['35.78.01.1001', '35.78.01.1004'], '60222': ['35.78.01.1002'], '60223': ['35.78.01.1003'], '60232': ['35.78.02.1001'],
    })
  })

  it('writes the word dictionary for typo correction, by first letter and length, with how many regions use each word', () => {
    // Karang Pilang (kecamatan and desa) and Kota Surabaya; every word of every name, normalized.
    expect(json(files, '_index/words/k6.json')).toEqual([['karang', 2]])
    expect(json(files, '_index/words/p6.json')).toEqual([['pilang', 2]])
    expect(json(files, '_index/words/s8.json')).toEqual([['surabaya', 1]])
    expect(json(files, '_index/words/k7.json')).toEqual([['kebraon', 1], ['kedurus', 1]])
    expect(json(files, '_index/words/b3.json')).toEqual([['bau', 1]])
    expect(files.has('_index/words/t2.json')).toBe(true) // "Tu": short words are kept, though never corrected
  })

  it('credits both sources with their license texts', () => {
    const notice = files.get('LICENSE-DATA.txt')!
    expect(notice).toContain('Copyright (c) 2017-2025 Cahya DSN')
    expect(notice).toContain('Copyright (c) 2024 Cahya DSN')
    expect(notice).toContain('https://github.com/cahyadsn/wilayah/tree/aaaa')
  })

  it('is deterministic, whatever the input order', () => {
    const shuffled = generate(input({
      regions: { ...input().regions, rows: [...REGIONS].reverse() },
      postal: { ...input().postal, rows: [...POSTAL].reverse() },
    }))
    expect([...shuffled.files]).toEqual([...files])
    expect([...generate(input()).files]).toEqual([...files])
  })

  it('changes the version when the data changes', () => {
    const renamed = generate(input({ regions: { ...input().regions, rows: REGIONS.map(([c, n]) => [c, c === '35.78.02' ? 'Jambangan Baru' : n]) } }))
    expect(renamed.version).not.toBe(version)
  })
})

describe('generate refuses inconsistent data', () => {
  const problems = (overrides: Partial<GenerateInput>) => {
    try {
      generate(input(overrides))
    } catch (error) {
      if (error instanceof DataError) return error.problems
      throw error
    }
    return []
  }
  const withRegions = (rows: [string, string][]) => ({ regions: { ...input().regions, rows } })
  const withPostal = (rows: [string, string][]) => ({ postal: { ...input().postal, rows } })

  it('a code whose parent is missing', () => {
    expect(problems(withRegions(REGIONS.filter(([c]) => c !== '35.78.02')))).toContain('35.78.02.1001: induk 35.78.02 tidak ada.')
  })

  it('a duplicate code, a bad code shape, a bad name', () => {
    expect(problems(withRegions([...REGIONS, ['35', 'Jatim']]))).toContain('35: kode muncul dua kali.')
    expect(problems(withRegions([...REGIONS, ['35.7', 'X']]))).toContain('35.7: bentuk kode tidak dikenal.')
    expect(problems(withRegions([...REGIONS, ['35.78.03', ' ']]))).toContain('35.78.03: nama kosong atau terlalu panjang.')
  })

  it('a desa without postal code, and postal codes that do not fit', () => {
    expect(problems(withPostal(POSTAL.filter(([c]) => c !== '35.78.02.1001')))).toContain('35.78.02.1001: desa tanpa kode pos.')
    expect(problems(withPostal([...POSTAL, ['35.78.09.1001', '60299']]))).toContain('35.78.09.1001: kode pos untuk desa yang tidak ada.')
    expect(problems(withPostal([...POSTAL, ['35.78.01', '60221']]))).toContain('35.78.01: kode pos untuk desa yang tidak ada.')
    expect(problems(withPostal(POSTAL.map(([c, p]) => [c, c === '35.78.02.1001' ? '6023' : p])))).toContain('35.78.02.1001: kode pos 6023 tidak valid.')
    expect(problems(withPostal([...POSTAL, ['35.78.02.1001', '60232']]))).toContain('35.78.02.1001: kode pos muncul dua kali.')
  })
})

describe('searchKeys', () => {
  it('takes the first three letters of each word, or a short word whole, after normalizing', () => {
    expect(searchKeys("Pasi Kuala Ba'u")).toEqual(['pas', 'kua', 'bau'])
    expect(searchKeys('Na IX-X')).toEqual(['na', 'ix', 'x'])
    expect(searchKeys('Kab. Bandung')).toEqual(['kab', 'ban'])
    expect(searchKeys('Regapu’u')).toEqual(['reg'])
  })
})

describe('area and population', () => {
  it('writes stats.json: every provinsi and kabupaten/kota with its figures, and Indonesia', () => {
    const { files, version } = generate(input())
    expect(JSON.parse(files.get('stats.json')!)).toEqual({
      version,
      sources: { area: 'Badan Informasi Geospasial', population: 'Kepmendagri No 300.2.2-2138 Tahun 2025' },
      source_edited: { area: '2025-07-06 15:09:55', population: '2025-07-04 07:58:13' },
      attribution: JSON.parse(files.get('version.json')!).attribution,
      indonesia: { area_km2: 4524.751, population: { male: 1622041, female: 1637588, total: 3259629 } },
      data: [
        ['11', 'Aceh', 4174.211, 120041, 119588, 239629],
        ['11.01', 'Kabupaten Aceh Selatan', 4174.211, 120041, 119588, 239629],
        ['35', 'Jawa Timur', 350.54, 1502000, 1518000, 3020000],
        ['35.78', 'Kota Surabaya', 350.54, 1502000, 1518000, 3020000],
      ],
    })
    expect(files.get('LICENSE-DATA.txt')).toContain('Luas wilayah: Badan Informasi Geospasial')
  })

  it('makes a new data version when only a figure changes', () => {
    const { version } = generate(input())
    const population = input().population
    const changed = generate(input({ population: { ...population, rows: population.rows.map(row => row[0] === '0' ? ['0', 'INDONESIA', 1622041, 1637589, 3259630] : row[0] === '35' || row[0] === '35.78' ? [row[0], row[1], 1502000, 1518001, 3020001] : row) } }))
    expect(changed.version).not.toBe(version)
    expect(changed.version.slice(0, 8)).toBe(version.slice(0, 8))
  })

  it('refuses figures that do not add up, with the rest of the data problems', () => {
    const areas = input().areas
    expect(() => generate(input({ areas: { ...areas, rows: areas.rows.map(row => row[0] === '35' ? ['35', 'Jawa Timur', 351] : row) } })))
      .toThrow('wilayah_luas: 35 351 km², jumlah kabupaten/kotanya 350.54 km².')
  })
})
