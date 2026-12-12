import { describe, expect, it } from 'vitest'
import { DEFAULT_OPTIONS, dayTimes, hhmm, hhmmss, mosqueDate, mosqueSeconds, nextPrayer, parseHhmm, PRAYER_ORDER, type Place, type TimesOptions } from './lib/prayer'

const JAKARTA: Place = { latitude: -6.1754, longitude: 106.8272, utcOffsetMin: 420 }
const MAKASSAR: Place = { latitude: -5.1477, longitude: 119.4327, utcOffsetMin: 480 }
const JAYAPURA: Place = { latitude: -2.5337, longitude: 140.7181, utcOffsetMin: 540 }
const DEC_12 = { year: 2026, month: 12, day: 12 }
const show = (place: Place, date = DEC_12) => {
  const times = dayTimes(date, place)
  return Object.fromEntries(PRAYER_ORDER.map(key => [key, hhmm(times[key])]))
}

describe('prayer times (KEMENAG RI, ihtiyat 2 minutes)', () => {
  // Regression values from this implementation, checked by hand to be plausible against published December schedules.
  // TODO(phase 2): compare with an official Kemenag (Bimas Islam) table once the user provides one.
  it('gives the same times as when they were checked', () => {
    expect(show(JAKARTA)).toEqual({ imsak: '03:59', subuh: '04:09', terbit: '05:30', dzuhur: '11:49', ashar: '15:16', maghrib: '18:03', isya: '19:19' })
    expect(show(MAKASSAR)).toEqual({ imsak: '04:11', subuh: '04:21', terbit: '05:42', dzuhur: '11:58', ashar: '15:25', maghrib: '18:11', isya: '19:27' })
    expect(show(JAYAPURA)).toEqual({ imsak: '03:51', subuh: '04:01', terbit: '05:21', dzuhur: '11:33', ashar: '15:00', maghrib: '17:41', isya: '18:56' })
    expect(show(JAKARTA, { year: 2026, month: 6, day: 15 })).toEqual({ imsak: '04:29', subuh: '04:39', terbit: '05:59', dzuhur: '11:56', ashar: '15:18', maghrib: '17:49', isya: '19:04' })
  })

  it('keeps the times in order and Imsak 10 minutes before Subuh', () => {
    for (const place of [JAKARTA, MAKASSAR, JAYAPURA]) {
      const times = dayTimes(DEC_12, place)
      const values = PRAYER_ORDER.map(key => times[key])
      expect([...values].sort((a, b) => a - b)).toEqual(values)
      expect(times.subuh - times.imsak).toBe(10)
    }
  })

  it('adds ihtiyat to the prayers and takes it from Terbit', () => {
    const two = dayTimes(DEC_12, JAKARTA, DEFAULT_OPTIONS)
    const five = dayTimes(DEC_12, JAKARTA, { ...DEFAULT_OPTIONS, ihtiyatMin: 5 })
    for (const key of ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'] as const) expect(five[key] - two[key]).toBe(3)
    expect(two.terbit - five.terbit).toBe(3)
  })
})

describe('methods, corrections, and the manual schedule', () => {
  const options = (patch: Partial<TimesOptions>): TimesOptions => ({ ...DEFAULT_OPTIONS, ...patch })
  it('gives a later Subuh and an earlier Isya with smaller angles (Muhammadiyah 18° vs KEMENAG 20°)', () => {
    const kemenag = dayTimes(DEC_12, JAKARTA)
    const muhammadiyah = dayTimes(DEC_12, JAKARTA, options({ method: 'muhammadiyah' }))
    expect(muhammadiyah.subuh).toBeGreaterThan(kemenag.subuh)
    expect(muhammadiyah.isya).toBe(kemenag.isya)
    expect(muhammadiyah.dzuhur).toBe(kemenag.dzuhur)
  })
  it('computes every method without failing', () => {
    for (const method of ['kemenag', 'muhammadiyah', 'mabims', 'ummalqura', 'mwl', 'isna', 'egypt', 'karachi'] as const) {
      const times = dayTimes(DEC_12, JAKARTA, options({ method }))
      expect(PRAYER_ORDER.every(key => Number.isInteger(times[key]))).toBe(true)
    }
  })
  it('shifts only the corrected prayer', () => {
    const base = dayTimes(DEC_12, JAKARTA)
    const corrected = dayTimes(DEC_12, JAKARTA, options({ corrections: { ...DEFAULT_OPTIONS.corrections, maghrib: 3, subuh: -2 } }))
    expect(corrected.maghrib - base.maghrib).toBe(3)
    expect(corrected.subuh - base.subuh).toBe(-2)
    expect(corrected.imsak - base.imsak).toBe(-2)
    expect(corrected.dzuhur).toBe(base.dzuhur)
  })
  it('takes manual times as they are, and keeps Imsak 10 minutes before a manual Subuh', () => {
    const times = dayTimes(DEC_12, JAKARTA, DEFAULT_OPTIONS, { subuh: 4 * 60, dzuhur: 12 * 60 })
    expect([times.subuh, times.dzuhur, times.imsak]).toEqual([240, 720, 230])
    expect(times.maghrib).toBe(dayTimes(DEC_12, JAKARTA).maghrib)
    expect(dayTimes(DEC_12, JAKARTA, DEFAULT_OPTIONS, { subuh: 240, imsak: 228 }).imsak).toBe(228)
  })
  it('reads HH:MM and HH.MM', () => {
    expect([parseHhmm('04:09'), parseHhmm('4.09'), parseHhmm('24:00'), parseHhmm('12:60'), parseHhmm('')]).toEqual([249, 249, null, null, null])
  })
})

describe('mosque time zone', () => {
  it('takes the date and time from the mosque offset, not the device', () => {
    const lateEvening = Date.UTC(2026, 11, 11, 17, 30, 15) // 00:30:15 on 12 December in WIB
    expect(mosqueDate(lateEvening, 420)).toEqual(DEC_12)
    expect(mosqueDate(lateEvening, 0)).toEqual({ year: 2026, month: 12, day: 11 })
    expect(hhmmss(mosqueSeconds(lateEvening, 420))).toBe('00:30:15')
  })
})

describe('next prayer', () => {
  const today = dayTimes(DEC_12, JAKARTA)
  const tomorrow = dayTimes({ year: 2026, month: 12, day: 13 }, JAKARTA)
  it('points at the next obligatory prayer, skipping Terbit', () => {
    expect(nextPrayer(today, tomorrow, today.subuh * 60 + 1).key).toBe('dzuhur')
    expect(nextPrayer(today, tomorrow, today.dzuhur * 60 - 90)).toEqual({ key: 'dzuhur', inSeconds: 90 })
  })
  it('points at tomorrow Subuh after Isya', () => {
    const at = today.isya * 60 + 60
    expect(nextPrayer(today, tomorrow, at)).toEqual({ key: 'subuh', inSeconds: 86_400 - at + tomorrow.subuh * 60 })
  })
})
