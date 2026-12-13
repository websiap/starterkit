// Area and population joined to the regions (stats.ts): code repair, sums, Indonesia, regions without figures.
import { describe, expect, it } from 'vitest'
import type { AreaRow, PopulationRow } from './parse'
import { statsOf } from './stats'

const names = new Map([
  ['11', 'Aceh'], ['11.01', 'Kabupaten Aceh Selatan'], ['11.10', 'Kabupaten Aceh Singkil'], ['11.01.01', 'Bakongan'],
  ['31', 'Daerah Khusus Ibukota Jakarta'], ['31.71', 'Kota Administrasi Jakarta Pusat'],
])
const meta = { note: null, lastEdit: null }
const AREAS: AreaRow[] = [['11', 'Aceh', 300.5], ['11.01', 'Kab Aceh Selatan', 100.25], ['11.1', 'Kabupaten Aceh Singkil', 200.25],
  ['31.0', 'Daerah Khusus Ibukota Jakarta', 48.13], ['31.71', 'Kota Administrasi Jakarta Pusat', 48.13]]
const PEOPLE: PopulationRow[] = [['0', 'INDONESIA', 60, 40, 100], ['11', 'Aceh', 40, 30, 70], ['11.01', 'Kabupaten Aceh Selatan', 25, 20, 45],
  ['11.10', 'Kabupaten Aceh Singkil', 15, 10, 25], ['31', 'DKI Jakarta', 20, 10, 30], ['31.71', 'Kota Administrasi Jakarta Pusat', 20, 10, 30]]

function run(areas = AREAS, people = PEOPLE) {
  const problems: string[] = []
  const stats = statsOf(names, { meta, rows: areas }, { meta, rows: people }, line => problems.push(line))
  return { stats, problems }
}

describe('statsOf', () => {
  it('joins both files to every provinsi and kabupaten/kota, repairing codes that lost a trailing zero', () => {
    const { stats, problems } = run()
    expect(problems).toEqual([])
    expect(stats.rows).toEqual([
      ['11', 'Aceh', 300.5, 40, 30, 70],
      ['11.01', 'Kabupaten Aceh Selatan', 100.25, 25, 20, 45],
      ['11.10', 'Kabupaten Aceh Singkil', 200.25, 15, 10, 25],
      ['31', 'Daerah Khusus Ibukota Jakarta', 48.13, 20, 10, 30],
      ['31.71', 'Kota Administrasi Jakarta Pusat', 48.13, 20, 10, 30],
    ])
    expect(stats.notes).toEqual([
      'wilayah_luas: kode 11.1 (Kabupaten Aceh Singkil) dibaca sebagai 11.10.',
      'wilayah_luas: kode 31.0 (Daerah Khusus Ibukota Jakarta) dibaca sebagai 31.',
    ])
    expect(stats.indonesia).toEqual({ area_km2: 348.63, population: { male: 60, female: 40, total: 100 } })
  })

  it('repairs only when the digits and the name both agree with exactly one region', () => {
    const { problems } = run([...AREAS.slice(0, 2), ['11.1', 'Kabupaten Aceh Tamiang', 200.25], ...AREAS.slice(3)])
    expect(problems).toEqual(['wilayah_luas: kode 11.1 (Kabupaten Aceh Tamiang) bukan provinsi atau kabupaten/kota yang dikenal.'])
    expect(run(AREAS, [...PEOPLE, ['11.01.01', 'Bakongan', 1, 1, 2]]).problems)
      .toEqual(['wilayah_penduduk: kode 11.01.01 (Bakongan) bukan provinsi atau kabupaten/kota yang dikenal.'])
  })

  it('refuses rows that repeat or do not add up, and sums that differ from their parts', () => {
    expect(run([...AREAS, ['11.01', 'Kabupaten Aceh Selatan', 1]]).problems).toEqual(['wilayah_luas: 11.01 muncul dua kali.'])
    expect(run(AREAS, PEOPLE.map(row => row[0] === '11.01' ? ['11.01', row[1], 25, 21, 45] : row)).problems)
      .toEqual(['wilayah_penduduk: 11.01 pria + wanita (46) bukan total (45).'])
    expect(run(AREAS.map(row => row[0] === '11' ? ['11', 'Aceh', 301] : row)).problems)
      .toEqual(['wilayah_luas: 11 301 km², jumlah kabupaten/kotanya 300.5 km².'])
    expect(run(AREAS.map(row => row[0] === '11' ? ['11', 'Aceh', 300.509] : row)).problems).toEqual([])
    expect(run(AREAS, PEOPLE.map(row => row[0] === '11' ? ['11', 'Aceh', 40, 31, 71] : row)).problems)
      .toEqual(['wilayah_penduduk: 11 71 jiwa, jumlah kabupaten/kotanya 70.', 'wilayah_penduduk: Indonesia 100 jiwa, jumlah provinsinya 101.'])
  })

  it('leaves a region without figures empty, skips the sums it is part of, and says so', () => {
    const { stats, problems } = run(AREAS.filter(row => row[0] !== '11.1'), PEOPLE.filter(row => row[0] !== '0'))
    expect(problems).toEqual([])
    expect(stats.rows[2]).toEqual(['11.10', 'Kabupaten Aceh Singkil', null, 15, 10, 25])
    expect(stats.notes).toContain('Tanpa luas atau penduduk: 11.10.')
    // Without the Indonesia row, Indonesia is the sum of the provinsi.
    expect(stats.indonesia).toEqual({ area_km2: 348.63, population: { male: 60, female: 40, total: 100 } })
    expect(run(AREAS.filter(row => row[0] !== '31.0')).stats.indonesia.area_km2).toBeNull()
  })
})
