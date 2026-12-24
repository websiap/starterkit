// Prayer times for one mosque day, computed on the device (TV and admin preview alike; no network). Pure: callers
// pass the date, the place, and the options. Wall-clock values are minutes after the mosque's midnight, in the mosque's
// time zone, never the device's.
import { CalculationMethod, CalculationParameters, Coordinates, PrayerTimes, Rounding } from 'adhan'
import type { MethodId } from './methods'

export type Place = { latitude: number; longitude: number; utcOffsetMin: number }
export type MosqueDate = { year: number; month: number; day: number }
export type PrayerKey = 'imsak' | 'subuh' | 'terbit' | 'dzuhur' | 'ashar' | 'maghrib' | 'isya'
export type Obligatory = 'subuh' | 'dzuhur' | 'ashar' | 'maghrib' | 'isya'
export type DayTimes = Record<PrayerKey, number>
/** Times from the manual schedule (CSV) for one date, minutes after midnight. They replace the computed ones as they are. */
export type ManualDay = Partial<Record<PrayerKey, number>>

export const PRAYER_LABELS: Record<PrayerKey, string> = {
  imsak: 'Imsak', subuh: 'Subuh', terbit: 'Terbit', dzuhur: 'Dzuhur', ashar: 'Ashar', maghrib: 'Maghrib', isya: 'Isya',
}
export const PRAYER_ORDER: PrayerKey[] = ['imsak', 'subuh', 'terbit', 'dzuhur', 'ashar', 'maghrib', 'isya']
/** The five prayers a countdown points at (Imsak and Terbit are shown, not counted down to). */
export const OBLIGATORY: Obligatory[] = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya']


/** `highland`: Kemenag's rule for a high district (KEMENAG method only); see `kemenagTimes`. */
export type TimesOptions = { method: MethodId; highland: boolean; ihtiyatMin: number; corrections: Record<Obligatory, number> }
export const DEFAULT_OPTIONS: TimesOptions = { method: 'kemenag', highland: false, ihtiyatMin: 2, corrections: { subuh: 0, dzuhur: 0, ashar: 0, maghrib: 0, isya: 0 } }

const IMSAK_BEFORE_SUBUH_MIN = 10

function baseParameters(method: MethodId): CalculationParameters {
  switch (method) {
    case 'kemenag': return new CalculationParameters(null, 20, 18)
    case 'muhammadiyah': return new CalculationParameters(null, 18, 18)
    case 'mabims': return CalculationMethod.Singapore()
    case 'ummalqura': return CalculationMethod.UmmAlQura()
    case 'mwl': return CalculationMethod.MuslimWorldLeague()
    case 'isna': return CalculationMethod.NorthAmerica()
    case 'egypt': return CalculationMethod.Egyptian()
    case 'karachi': return CalculationMethod.Karachi()
  }
}

/** The method's angles, then ihtiyat added to every prayer (taken from Terbit) and the per-prayer corrections, rounded up. */
function parameters({ method, ihtiyatMin, corrections }: TimesOptions) {
  const params = baseParameters(method)
  params.rounding = Rounding.Up
  params.adjustments = {
    fajr: ihtiyatMin + corrections.subuh,
    sunrise: -ihtiyatMin,
    dhuhr: ihtiyatMin + corrections.dzuhur,
    asr: ihtiyatMin + corrections.ashar,
    maghrib: ihtiyatMin + corrections.maghrib,
    isha: ihtiyatMin + corrections.isya,
  }
  return params
}

/**
 * The rules behind Kemenag's own tables (SIHAT), found by comparing them with 69 cities over 2027: Dzuhur has one minute
 * more ihtiyat than the other prayers; Maghrib and Terbit are when the sun is 1° below the horizon, 2° in the districts
 * Kemenag counts as highland (about 4 minutes); prayers round up, Terbit rounds down. Which districts are highland does
 * not follow from the coordinates, so the mosque says so.
 */
function kemenagTimes(coordinates: Coordinates, date: Date, options: TimesOptions) {
  const params = parameters(options)
  params.rounding = Rounding.None
  params.maghribAngle = options.highland ? 2 : 1
  params.adjustments.dhuhr += 1
  const times = new PrayerTimes(coordinates, date, params)
  // adhan cuts its times to whole seconds: the added second keeps a prayer from rounding to a minute too early.
  const up = (d: Date) => new Date(Math.ceil((d.getTime() + 1000) / 60_000) * 60_000)
  // How long the sun takes from adhan's sunset to that angle; before sunrise it takes as long. (`sunset` has no adjustment.)
  const belowHorizonMs = times.maghrib.getTime() - params.adjustments.maghrib * 60_000 - times.sunset.getTime()
  return {
    fajr: up(times.fajr), sunrise: new Date(times.sunrise.getTime() - belowHorizonMs), dhuhr: up(times.dhuhr),
    asr: up(times.asr), maghrib: up(times.maghrib), isha: up(times.isha),
  }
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

export const isoDate = ({ year, month, day }: MosqueDate) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
export function parseIsoDate(text: string): MosqueDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return null
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
  return isoDate(addDays(date, 0)) === text ? date : null
}
export function addDays({ year, month, day }: MosqueDate, days: number): MosqueDate {
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

export function dayTimes(date: MosqueDate, place: Place, options: TimesOptions = DEFAULT_OPTIONS, manual?: ManualDay | null): DayTimes {
  // adhan reads the date's local year, month and day; a local-midnight Date carries exactly those in any time zone.
  const coordinates = new Coordinates(place.latitude, place.longitude)
  const day = new Date(date.year, date.month - 1, date.day)
  const times = options.method === 'kemenag' ? kemenagTimes(coordinates, day, options) : new PrayerTimes(coordinates, day, parameters(options))
  const wall = (d: Date) => wallMinutes(d, place.utcOffsetMin)
  const { imsak, ...manualRest } = manual ?? {}
  const merged = {
    subuh: wall(times.fajr),
    terbit: wall(times.sunrise),
    dzuhur: wall(times.dhuhr),
    ashar: wall(times.asr),
    maghrib: wall(times.maghrib),
    isya: wall(times.isha),
    ...manualRest,
  }
  return { imsak: imsak ?? merged.subuh - IMSAK_BEFORE_SUBUH_MIN, ...merged }
}

/** The next obligatory prayer after `seconds` (seconds after midnight); after Isya it is tomorrow's Subuh. */
export function nextPrayer(today: DayTimes, tomorrow: DayTimes, seconds: number): { key: PrayerKey; inSeconds: number } {
  for (const key of OBLIGATORY) {
    if (today[key] * 60 > seconds) return { key, inSeconds: today[key] * 60 - seconds }
  }
  return { key: 'subuh', inSeconds: 86_400 - seconds + tomorrow.subuh * 60 }
}

/** Seconds since the adzan before `next`. Before Subuh that was yesterday's Isya, taken from today's (a minute apart at most). */
export function sincePrevious(today: DayTimes, next: Obligatory, seconds: number): number {
  const previous = OBLIGATORY[(OBLIGATORY.indexOf(next) + OBLIGATORY.length - 1) % OBLIGATORY.length]
  return (seconds - today[previous] * 60 + 86_400) % 86_400
}

const pad = (n: number) => String(Math.floor(n)).padStart(2, '0')
export const hhmm = (minutes: number) => `${pad(minutes / 60)}:${pad(minutes % 60)}`
export const hhmmss = (seconds: number) => `${pad(seconds / 3600)}:${pad((seconds % 3600) / 60)}:${pad(seconds % 60)}`
/** `HH:MM` (or `HH.MM`) to minutes after midnight, or null. */
export function parseHhmm(text: string): number | null {
  const match = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(text.trim())
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}
