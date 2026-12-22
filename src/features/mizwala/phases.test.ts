import { describe, expect, it } from 'vitest'
import { DEFAULT_PHASES, iqomahMinute, nearPrayer, phaseAt, type PhaseSettings } from './lib/phases'
import type { DayTimes } from './lib/prayer'

// Jakarta, 12 December 2026 (KEMENAG, ihtiyat 2): see prayer.test.ts.
const TIMES: DayTimes = { imsak: 239, subuh: 249, terbit: 330, dzuhur: 709, ashar: 916, maghrib: 1083, isya: 1159 }
const at = (hhmm: string, seconds = 0) => { const [h, m] = hhmm.split(':').map(Number); return h * 3600 + m * 60 + seconds }
const phase = (time: string, friday = false, settings: PhaseSettings = DEFAULT_PHASES) => {
  const state = phaseAt(TIMES, at(time), friday, settings)
  return `${state.id}${state.prayer ? `:${state.prayer}` : ''}`
}

describe('worship phases', () => {
  it('walks through Maghrib: 5 min before, adzan 4, iqomah 5, sholat 10', () => {
    expect([phase('17:57'), phase('17:58'), phase('18:02'), phase('18:03'), phase('18:06'), phase('18:07'), phase('18:11'), phase('18:12'), phase('18:21'), phase('18:22')])
      .toEqual(['normal', 'menjelang:maghrib', 'menjelang:maghrib', 'adzan:maghrib', 'adzan:maghrib', 'iqomah:maghrib', 'iqomah:maghrib', 'sholat:maghrib', 'sholat:maghrib', 'normal'])
  })

  it('counts down to the adzan and to the iqomah', () => {
    expect(phaseAt(TIMES, at('18:01', 30), false, DEFAULT_PHASES)).toEqual({ id: 'menjelang', prayer: 'maghrib', endsIn: 90 })
    expect(phaseAt(TIMES, at('18:10'), false, DEFAULT_PHASES)).toEqual({ id: 'iqomah', prayer: 'maghrib', endsIn: 120 })
  })

  it('has khutbah instead of iqomah on Friday Dzuhur, and keeps the other prayers as on other days', () => {
    expect([phase('11:52', true), phase('11:53', true), phase('12:22', true), phase('12:23', true), phase('12:32', true), phase('12:33', true)])
      .toEqual(['adzan:dzuhur', 'khutbah:dzuhur', 'khutbah:dzuhur', 'sholat:dzuhur', 'sholat:dzuhur', 'normal'])
    expect(phase('11:54')).toBe('iqomah:dzuhur')
    expect(phase('15:20', true)).toBe('iqomah:ashar')
  })

  it('shows syuruq for the minutes after sunrise', () => {
    expect([phase('05:29'), phase('05:30'), phase('05:44'), phase('05:45')]).toEqual(['normal', 'syuruq', 'syuruq', 'normal'])
    expect(phase('05:30', false, { ...DEFAULT_PHASES, syuruqMin: 0 })).toBe('normal')
  })

  it('skips a zero wait or warning, and turns off as a whole', () => {
    const settings = { ...DEFAULT_PHASES, beforeAdzanMin: 0, iqomahMin: { ...DEFAULT_PHASES.iqomahMin, subuh: 0 } }
    expect([phase('04:08', false, settings), phase('04:13', false, settings), phase('04:22', false, settings), phase('04:23', false, settings)])
      .toEqual(['normal', 'sholat:subuh', 'sholat:subuh', 'normal'])
    expect(phase('18:03', false, { ...DEFAULT_PHASES, on: false })).toBe('normal')
  })
})

describe('iqomah time (TC-06)', () => {
  const settings = (changes: Partial<PhaseSettings> = {}) => ({ ...DEFAULT_PHASES, ...changes })

  it('is the adzan plus the wait, rounded up to a whole minute', () => {
    expect(iqomahMinute(TIMES, 'maghrib', false, settings())).toBe(TIMES.maghrib + 4 + 5)
    expect(iqomahMinute(TIMES, 'maghrib', false, settings({ adzanSec: { maghrib: 190 } }))).toBe(TIMES.maghrib + 4 + 5)
    expect(iqomahMinute(TIMES, 'dzuhur', false, settings())).toBe(TIMES.dzuhur + 4 + 8)
  })

  it('is absent without phases, without a wait, and on Friday Dzuhur', () => {
    expect(iqomahMinute(TIMES, 'maghrib', false, settings({ on: false }))).toBeNull()
    expect(iqomahMinute(TIMES, 'maghrib', false, settings({ iqomahMin: { ...DEFAULT_PHASES.iqomahMin, maghrib: 0 } }))).toBeNull()
    expect(iqomahMinute(TIMES, 'dzuhur', true, settings())).toBeNull()
    expect(iqomahMinute(TIMES, 'ashar', true, settings())).toBe(TIMES.ashar + 4 + 8)
  })
})

describe('the last minutes before a prayer (TC-07)', () => {
  it('starts 15 minutes before it', () => {
    expect([16 * 60, 15 * 60 + 1, 15 * 60, 60].map(nearPrayer)).toEqual([false, false, true, true])
  })
})
