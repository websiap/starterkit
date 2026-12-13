// A small region dataset (two provinsi, Karang Pilang with four desa, short and quoted names, area and population) for
// the plugin's tests.
import type { GenerateInput } from './generate'

export const REGIONS: [string, string][] = [
  ['11', 'Aceh'],
  ['11.01', 'Kabupaten Aceh Selatan'],
  ['11.01.01', 'Bakongan'],
  ['11.01.01.2001', 'Keude Bakongan'],
  ['11.01.02', 'Kluet Utara'],
  ['11.01.02.2018', "Pasi Kuala Ba'u"],
  ['11.01.02.2019', 'Tu'],
  ['35', 'Jawa Timur'],
  ['35.78', 'Kota Surabaya'],
  ['35.78.01', 'Karang  Pilang '],
  ['35.78.01.1001', 'Karang Pilang'],
  ['35.78.01.1002', 'Kebraon'],
  ['35.78.01.1003', 'Kedurus'],
  ['35.78.01.1004', 'Waru Gunung'],
  ['35.78.02', 'Jambangan'],
  ['35.78.02.1001', 'Jambangan'],
]
export const POSTAL: [string, string][] = [
  ['11.01.01.2001', '23773'],
  ['11.01.02.2018', '23771'],
  ['11.01.02.2019', '23771'],
  ['35.78.01.1001', '60221'],
  ['35.78.01.1002', '60222'],
  ['35.78.01.1003', '60223'],
  ['35.78.01.1004', '60221'],
  ['35.78.02.1001', '60232'],
]

export const AREAS: [string, string, number][] = [
  ['11', 'Aceh', 4174.211],
  ['11.01', 'Kab Aceh Selatan', 4174.211],
  ['35', 'Jawa Timur', 350.54],
  ['35.78', 'Kota Surabaya', 350.54],
]
export const POPULATION: [string, string, number, number, number][] = [
  ['0', 'INDONESIA', 1622041, 1637588, 3259629],
  ['11', 'Aceh', 120041, 119588, 239629],
  ['11.01', 'Kabupaten Aceh Selatan', 120041, 119588, 239629],
  ['35', 'Jawa Timur', 1502000, 1518000, 3020000],
  ['35.78', 'Kota Surabaya', 1502000, 1518000, 3020000],
]

/** For a test with its own regions: no area or population rows, which would name the fixture's codes. */
export const NO_STATS = {
  areas: { meta: { note: null, lastEdit: null }, rows: [] },
  population: { meta: { note: null, lastEdit: null }, rows: [] },
} satisfies Partial<GenerateInput>

export const input = (overrides: Partial<GenerateInput> = {}): GenerateInput => ({
  regions: { meta: { note: 'Data Kode Wilayah sesuai Kepmendagri No 300.2.2-2138 Tahun 2025', lastEdit: '2026-02-13 16:45:21' }, rows: REGIONS },
  postal: { meta: { note: 'kodepos vd kode wilayah', lastEdit: '2025-06-30 10:32:27' }, rows: POSTAL },
  areas: {
    meta: { note: 'Data Kode Wilayah sesuai Kepmendagri No 300.2.2-2138 Tahun 2025 Data Luas Wilaah berdasar dari Badan Informasi Geospasial', lastEdit: '2025-07-06 15:09:55' },
    rows: AREAS,
  },
  population: { meta: { note: 'Data jumlah penduduk sesuai Kepmendagri No 300.2.2-2138 Tahun 2025', lastEdit: '2025-07-04 07:58:13' }, rows: POPULATION },
  sources: {
    wilayah: { repository: 'cahyadsn/wilayah', commit: 'aaaa' },
    wilayah_kodepos: { repository: 'cahyadsn/wilayah_kodepos', commit: 'bbbb' },
  },
  licenses: { wilayah: 'MIT License\n\nCopyright (c) 2017-2025 Cahya DSN\n', wilayah_kodepos: 'MIT License\n\nCopyright (c) 2024 Cahya DSN\n' },
  ...overrides,
})
