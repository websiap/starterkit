// Prayer times for one mosque day, computed on the TV (no network). Pure: callers pass the date and the place.
// Wall-clock values are minutes after the mosque's midnight, in the mosque's time zone, never the device's.
import { CalculationParameters, Coordinates, PrayerTimes, Rounding } from 'adhan'

export type Place = { latitude: number; longitude: number; utcOffsetMin: number }
export type MosqueDate = { year: number; month: number; day: number }
export type PrayerKey = 'imsak' | 'subuh' | 'terbit' | 'dzuhur' | 'ashar' | 'maghrib' | 'isya'
export type DayTimes = Record<PrayerKey, number>

export const PRAYER_LABELS: Record<PrayerKey, string> = {
  imsak: 'Imsak', subuh: 'Subuh', terbit: 'Terbit', dzuhur: 'Dzuhur', ashar: 'Ashar', maghrib: 'Maghrib', isya: 'Isya',
}
export const PRAYER_ORDER: PrayerKey[] = ['imsak', 'subuh', 'terbit', 'dzuhur', 'ashar', 'maghrib', 'isya']
/** The five prayers a countdown points at (Imsak and Terbit are shown, not counted down to). */
export const OBLIGATORY: PrayerKey[] = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya']

const IMSAK_BEFORE_SUBUH_MIN = 10

/** KEMENAG RI: Subuh 20°, Isya 18°, Asr Shafi'i, ihtiyat added to every time and rounded up to the minute. */
function kemenag(ihtiyatMin: number) {
  const params = new CalculationParameters(null, 20, 18)
  params.rounding = Rounding.Up
  params.adjustments = { fajr: ihtiyatMin, sunrise: -ihtiyatMin, dhuhr: ihtiyatMin, asr: ihtiyatMin, maghrib: ihtiyatMin, isha: ihtiyatMin }
  return params
}

/** Minutes after the mosque's midnight for an instant, in the mosque's time zone. */
export function wallMinutes(instant: Date, utcOffsetMin: number) {
  const shifted = new Date(instant.getTime() + utcOffsetMin * 60_000)
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
}

/** The mosque's calendar date at an instant (the device's own time zone plays no part). */
export function mosqueDate(nowMs: number, utcOffsetMin: number): MosqueDate {
  const shifted = new Date(nowMs + utcOffsetMin * 60_000)
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() }
}

/** Seconds after the mosque's midnight at an instant. */
export function mosqueSeconds(nowMs: number, utcOffsetMin: number) {
  const shifted = new Date(nowMs + utcOffsetMin * 60_000)
  return shifted.getUTCHours() * 3600 + shifted.getUTCMinutes() * 60 + shifted.getUTCSeconds()
}

export function dayTimes(date: MosqueDate, place: Place, ihtiyatMin = 2): DayTimes {
  // adhan reads the date's local year, month and day; a local-midnight Date carries exactly those in any time zone.
  const times = new PrayerTimes(new Coordinates(place.latitude, place.longitude), new Date(date.year, date.month - 1, date.day), kemenag(ihtiyatMin))
  const wall = (d: Date) => wallMinutes(d, place.utcOffsetMin)
  const subuh = wall(times.fajr)
  return {
    imsak: subuh - IMSAK_BEFORE_SUBUH_MIN,
    subuh,
    terbit: wall(times.sunrise),
    dzuhur: wall(times.dhuhr),
    ashar: wall(times.asr),
    maghrib: wall(times.maghrib),
    isya: wall(times.isha),
  }
}

/** The next obligatory prayer after `seconds` (seconds after midnight); after Isya it is tomorrow's Subuh. */
export function nextPrayer(today: DayTimes, tomorrow: DayTimes, seconds: number): { key: PrayerKey; inSeconds: number } {
  for (const key of OBLIGATORY) {
    if (today[key] * 60 > seconds) return { key, inSeconds: today[key] * 60 - seconds }
  }
  return { key: 'subuh', inSeconds: 86_400 - seconds + tomorrow.subuh * 60 }
}

const pad = (n: number) => String(Math.floor(n)).padStart(2, '0')
export const hhmm = (minutes: number) => `${pad(minutes / 60)}:${pad(minutes % 60)}`
export const hhmmss = (seconds: number) => `${pad(seconds / 3600)}:${pad((seconds % 3600) / 60)}:${pad(seconds % 60)}`
