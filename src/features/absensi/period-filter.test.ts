import { describe, expect, it } from 'vitest'
import { periodPresets } from '@/features/common/PeriodFilter'

const shown = (today: string, endDay: number) => periodPresets(today, endDay).map(({ label, range }) => `${label}: ${range.from} ${range.to}`)

describe('periodPresets', () => {
  it('offers this and the previous period when they are no calendar months', () => {
    expect(shown('2026-12-24', 24)).toEqual([
      'Hari ini: 2026-12-24 2026-12-24', 'Periode ini: 2026-11-25 2026-12-24', 'Periode lalu: 2026-10-25 2026-11-24',
      'Bulan ini: 2026-12-01 2026-12-31', 'Bulan lalu: 2026-11-01 2026-11-30', 'Tahun ini: 2026-01-01 2026-12-31',
    ])
    // The day after closing, across the new year.
    expect(shown('2026-12-25', 24).slice(1, 3)).toEqual(['Periode ini: 2026-12-25 2027-01-24', 'Periode lalu: 2026-11-25 2026-12-24'])
  })

  it('keeps to the calendar months without an end day', () => {
    expect(shown('2026-12-24', 0).map((line) => line.split(':')[0])).toEqual(['Hari ini', 'Bulan ini', 'Bulan lalu', 'Tahun ini'])
  })
})
