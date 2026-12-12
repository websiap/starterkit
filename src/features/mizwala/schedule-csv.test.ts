import { describe, expect, it } from 'vitest'
import { manualDay, parseScheduleCsv, SCHEDULE_MAX_ROWS, scheduleCsv } from './lib/schedule-csv'

const HEADER = 'tanggal,imsak,subuh,terbit,dzuhur,ashar,maghrib,isya'
const ROW = { date: '2026-12-12', imsak: 239, subuh: 249, terbit: 330, dzuhur: 709, ashar: 916, maghrib: 1083, isya: 1159 }

describe('manual schedule CSV', () => {
  it('reads a comma file and writes it back the same', () => {
    const csv = scheduleCsv([ROW])
    expect(csv).toBe(`${HEADER}\r\n2026-12-12,03:59,04:09,05:30,11:49,15:16,18:03,19:19\r\n`)
    expect(parseScheduleCsv(csv)).toEqual({ rows: [ROW], errors: [] })
  })

  it('reads semicolons, DD/MM/YYYY, HH.MM, a BOM, quotes, any column order, and empty Imsak and Terbit', () => {
    const csv = '﻿Subuh;Tanggal;Dzuhur;Ashar;Maghrib;Isya;Imsak;Terbit\n"04.09";12/12/2026;11:49;15:16;18:03;19:19;;\n'
    expect(parseScheduleCsv(csv)).toEqual({ rows: [{ ...ROW, imsak: null, terbit: null }], errors: [] })
  })

  it('refuses the whole file and names each wrong line', () => {
    const csv = [HEADER, '2026-02-30,,04:09,,11:49,15:16,18:03,19:19', '2026-12-12,,04:09,,11:49,15:16,18:03,7:19', '2026-12-13,,04:09,,25:00,15:16,18:03,19:19',
      '2026-12-14,,04:09,,11:49,15:16,18:03,19:19', '2026-12-14,,04:09,,11:49,15:16,18:03,19:19'].join('\n')
    const { rows, errors } = parseScheduleCsv(csv)
    expect(rows).toEqual([])
    expect(errors).toEqual([
      'Baris 2: tanggal "2026-02-30" tidak valid.',
      'Baris 3: urutan jam tidak benar.',
      'Baris 4: jam dzuhur "25:00" tidak valid (pakai JJ:MM).',
      'Baris 6: tanggal 2026-12-14 muncul lebih dari sekali.',
    ])
  })

  it('needs the required columns, at least one row, and at most the row limit', () => {
    expect(parseScheduleCsv('tanggal,subuh\n2026-12-12,04:09').errors[0]).toMatch(/Kolom wajib tidak ada: dzuhur, ashar, maghrib, isya/)
    expect(parseScheduleCsv(`${HEADER}\n`).errors).toEqual(['Tidak ada baris jadwal.'])
    expect(parseScheduleCsv('').errors).toEqual(['File kosong.'])
    const many = [HEADER, ...Array.from({ length: SCHEDULE_MAX_ROWS + 1 }, () => '2026-12-12,,04:09,,11:49,15:16,18:03,19:19')].join('\n')
    expect(parseScheduleCsv(many).errors[0]).toMatch(/Maksimal/)
  })

  it('turns a saved row into the times that replace the computed ones', () => {
    expect(manualDay({ ...ROW, imsak: null })).toEqual({ subuh: 249, terbit: 330, dzuhur: 709, ashar: 916, maghrib: 1083, isya: 1159 })
    expect(manualDay(undefined)).toBeNull()
  })
})
