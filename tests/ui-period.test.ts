import { describe, expect, it } from 'vitest'
import { detectPreset, formatRange, presetRange, todayIn } from '@/ui/period'

describe('presetRange', () => {
  const today = '2026-11-19'

  it('computes calendar presets', () => {
    expect(presetRange('today', today)).toEqual({ from: '2026-11-19', to: '2026-11-19' })
    expect(presetRange('this_month', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(presetRange('last_month', today)).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(presetRange('this_quarter', today)).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(presetRange('last_quarter', today)).toEqual({ from: '2026-07-01', to: '2026-09-30' })
    expect(presetRange('this_year', today)).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(presetRange('last_year', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(presetRange('year_to_date', today)).toEqual({ from: '2026-01-01', to: '2026-11-19' })
  })

  it('handles month ends and year boundaries', () => {
    expect(presetRange('last_month', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(presetRange('this_month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(presetRange('last_month', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(presetRange('last_quarter', '2026-02-01')).toEqual({ from: '2025-10-01', to: '2025-12-31' })
  })

  it('shifts years and quarters to a fiscal year that starts in another month', () => {
    // Fiscal year from July: 19 Nov 2026 is in FY Jul 2026 – Jun 2027, quarter Oct–Dec.
    expect(presetRange('this_year', '2026-11-19', 7)).toEqual({ from: '2026-07-01', to: '2027-06-30' })
    expect(presetRange('last_year', '2026-11-19', 7)).toEqual({ from: '2025-07-01', to: '2026-06-30' })
    expect(presetRange('year_to_date', '2026-03-05', 7)).toEqual({ from: '2025-07-01', to: '2026-03-05' })
    expect(presetRange('this_quarter', '2026-08-19', 7)).toEqual({ from: '2026-07-01', to: '2026-09-30' })
    expect(presetRange('this_quarter', '2026-11-19', 4)).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(presetRange('this_quarter', '2026-03-19', 2)).toEqual({ from: '2026-02-01', to: '2026-04-30' })
  })
})

describe('detectPreset', () => {
  it('names the preset a range equals, or custom', () => {
    expect(detectPreset({ from: '2026-11-01', to: '2026-11-30' }, '2026-11-19')).toBe('this_month')
    expect(detectPreset({ from: '2026-07-01', to: '2027-06-30' }, '2026-11-19', 7)).toBe('this_year')
    expect(detectPreset({ from: '2026-11-02', to: '2026-11-30' }, '2026-11-19')).toBe('custom')
  })
})

describe('todayIn', () => {
  it('gives the date in a time zone', () => {
    const instant = new Date('2026-11-19T18:30:00Z')
    expect(todayIn('Asia/Jakarta', instant)).toBe('2026-11-20')
    expect(todayIn('UTC', instant)).toBe('2026-11-19')
  })
})

describe('formatRange', () => {
  it('writes a range in short Indonesian', () => {
    expect(formatRange({ from: '2026-11-01', to: '2026-11-30' })).toBe('1–30 Nov 2026')
    expect(formatRange({ from: '2026-10-01', to: '2026-12-31' })).toBe('1 Okt – 31 Des 2026')
    expect(formatRange({ from: '2025-07-01', to: '2026-06-30' })).toBe('1 Jul 2025 – 30 Jun 2026')
    expect(formatRange({ from: '2026-11-19', to: '2026-11-19' })).toBe('19 Nov 2026')
  })
})
