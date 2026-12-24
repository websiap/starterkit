import { describe, expect, it } from 'vitest'
import { KEMENAG_TABLE } from './kemenag-table.testdata'
import { prayerConfig } from './lib/config'
import { DEFAULT_OPTIONS, dayTimes, hhmm, hhmmss, mosqueDate, mosqueSeconds, nextPrayer, parseHhmm, PRAYER_ORDER, sincePrevious, type Place, type TimesOptions } from './lib/prayer'

const JAKARTA: Place = { latitude: -6.1754, longitude: 106.8272, utcOffsetMin: 420 }
const MAKASSAR: Place = { latitude: -5.1477, longitude: 119.4327, utcOffsetMin: 480 }
const JAYAPURA: Place = { latitude: -2.5337, longitude: 140.7181, utcOffsetMin: 540 }
const DEC_12 = { year: 2026, month: 12, day: 12 }

describe('prayer times (KEMENAG RI, ihtiyat 2 minutes)', () => {
  it("matches Kemenag's official tables, lowland and highland", () => {
    const keys = ['subuh', 'terbit', 'dzuhur', 'ashar', 'maghrib', 'isya'] as const
    const equal = Object.fromEntries(keys.map(key => [key, 0])) as Record<(typeof keys)[number], number>
    let days = 0
    for (const { name, highland, days: rows, ...place } of KEMENAG_TABLE) for (const row of rows) {
      const [date, ...official] = row.split(' ')
      const [month, day] = date.split('-').map(Number)
      const times = dayTimes({ year: 2027, month, day }, place, { ...DEFAULT_OPTIONS, highland })
      days++
      keys.forEach((key, i) => {
        const difference = times[key] - parseHhmm(official[i])!
        expect(Math.abs(difference), `${name} 2027-${date} ${key}`).toBeLessThanOrEqual(1)
        if (difference === 0) equal[key]++
      })
    }
    expect(days).toBe(192)
    for (const key of keys) expect(equal[key] / days, key).toBeGreaterThanOrEqual(0.9)
  })

  it('changes only Maghrib and Terbit in a highland district, and only for the KEMENAG method', () => {
    const low = dayTimes(DEC_12, JAKARTA)
    const high = dayTimes(DEC_12, JAKARTA, { ...DEFAULT_OPTIONS, highland: true })
    expect(high.maghrib - low.maghrib).toBeGreaterThanOrEqual(4)
    expect(low.terbit - high.terbit).toBeGreaterThanOrEqual(4)
    expect({ ...high, maghrib: 0, terbit: 0 }).toEqual({ ...low, maghrib: 0, terbit: 0 })
    const mwl = { ...DEFAULT_OPTIONS, method: 'mwl' as const }
    expect(dayTimes(DEC_12, JAKARTA, { ...mwl, highland: true })).toEqual(dayTimes(DEC_12, JAKARTA, mwl))
  })

  it('reads the highland setting, off when it is missing', () => {
    expect(prayerConfig({}).options.highland).toBe(false)
    expect(prayerConfig({ 'mizwala.highland': true }).options.highland).toBe(true)
  })

  it('keeps the times in order and Imsak 10 minutes before Subuh', () => {
    for (const place of [JAKARTA, MAKASSAR, JAYAPURA]) {
      const times = dayTimes(DEC_12, place)
      const values = PRAYER_ORDER.map(key => times[key])
      expect([...values].sort((a, b) => a - b)).toEqual(values)
      expect(times.subuh - times.imsak).toBe(10)
    }
  })

  it('counts from the previous adzan, across midnight before Subuh', () => {
    const times = dayTimes(DEC_12, JAKARTA)
    expect(sincePrevious(times, 'ashar', times.dzuhur * 60 + 90)).toBe(90)
    expect(sincePrevious(times, 'subuh', times.isya * 60)).toBe(0)
    expect(sincePrevious(times, 'subuh', 60)).toBe((1440 - times.isya + 1) * 60)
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
    expect(muhammadiyah.ashar).toBe(kemenag.ashar)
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
