// The Hijri date, computed on the device. Pure.
//
// Base: the tabular (arithmetical) Islamic calendar, shifted by a global correction in days. Over it, the starts of
// months the mosque declares after the government's isbat ("1 Ramadhan 1448 = 2027-02-08"): a declared start wins for
// the 30 days after it, or until the next declared start, and the days before it belong to the month before even when
// the calculation has already begun the new one.
import { addDays, isoDate, type MosqueDate } from './prayer'

export type HijriDate = { year: number; month: number; day: number }
/** A declared month start: `start` is the Gregorian date (YYYY-MM-DD) of day 1. */
export type MonthStart = { year: number; month: number; start: string }

export const HIJRI_MONTHS = ['Muharram', 'Safar', 'Rabiul Awal', 'Rabiul Akhir', 'Jumadil Awal', 'Jumadil Akhir', 'Rajab', 'Syaban', 'Ramadhan', 'Syawal', 'Zulkaidah', 'Zulhijah']

/** Islamic holidays by Hijri date, shown on the TV and in the admin's calendar. */
export const HOLIDAYS: { month: number; day: number; name: string }[] = [
  { month: 1, day: 1, name: 'Tahun Baru Islam' },
  { month: 1, day: 10, name: 'Hari Asyura' },
  { month: 3, day: 12, name: 'Maulid Nabi Muhammad SAW' },
  { month: 7, day: 27, name: "Isra Mi'raj" },
  { month: 8, day: 15, name: 'Nisfu Syaban' },
  { month: 9, day: 1, name: 'Awal Ramadhan' },
  { month: 9, day: 17, name: 'Nuzulul Quran' },
  { month: 10, day: 1, name: 'Idul Fitri' },
  { month: 12, day: 9, name: 'Hari Arafah' },
  { month: 12, day: 10, name: 'Idul Adha' },
]

const EPOCH = 1948439.5
const UNIX_JD = 2440587.5
const DAY_MS = 86_400_000

const toJd = ({ year, month, day }: MosqueDate) => Date.UTC(year, month - 1, day) / DAY_MS + UNIX_JD
function fromJd(jd: number): MosqueDate {
  const date = new Date(Math.round((jd - UNIX_JD) * DAY_MS))
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}
const islamicToJd = (year: number, month: number, day: number) =>
  day + Math.ceil(29.5 * (month - 1)) + (year - 1) * 354 + Math.floor((3 + 11 * year) / 30) + EPOCH - 1

function jdToIslamic(jd: number): HijriDate {
  const j = Math.floor(jd) + 0.5
  const year = Math.floor((30 * (j - EPOCH) + 10646) / 10631)
  const month = Math.min(12, Math.ceil((j - (29 + islamicToJd(year, 1, 1))) / 29.5) + 1)
  return { year, month, day: j - islamicToJd(year, month, 1) + 1 }
}

/** The tabular calendar's Gregorian date for day 1 of a Hijri month, before any correction. */
export const tabularStart = (year: number, month: number): MosqueDate => fromJd(islamicToJd(year, month, 1))

const daysBetween = (from: MosqueDate, to: MosqueDate) => Math.round(toJd(to) - toJd(from))
const parse = (iso: string): MosqueDate => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) })

export function hijriDate(date: MosqueDate, globalCorrectionDays = 0, starts: MonthStart[] = []): HijriDate {
  const iso = isoDate(date)
  const declared = starts.filter(start => start.start <= iso).sort((a, b) => (a.start < b.start ? 1 : -1))[0]
  if (declared) {
    const elapsed = daysBetween(parse(declared.start), date)
    if (elapsed < 30) return { year: declared.year, month: declared.month, day: elapsed + 1 }
  }
  const calculated = jdToIslamic(toJd(addDays(date, globalCorrectionDays)))
  // The calculation has begun a month whose declared start is still ahead: the date is the end of the month before.
  const pending = starts.find(start => start.year === calculated.year && start.month === calculated.month && start.start > iso)
  if (!pending) return calculated
  const previous = calculated.month === 1 ? { year: calculated.year - 1, month: 12 } : { year: calculated.year, month: calculated.month - 1 }
  const previousDeclared = starts.find(start => start.year === previous.year && start.month === previous.month)
  const previousStart = previousDeclared ? parse(previousDeclared.start) : addDays(tabularStart(previous.year, previous.month), -globalCorrectionDays)
  return { ...previous, day: Math.min(30, daysBetween(previousStart, date) + 1) }
}

/**
 * Why a declared start is refused, or null. It must be a real date within 3 days of the tabular estimate (with the
 * global correction), so a typo in the year or month cannot move the whole calendar.
 */
export function monthStartProblem(start: MonthStart, globalCorrectionDays = 0): string | null {
  if (!Number.isInteger(start.year) || start.year < 1400 || start.year > 1600) return 'Tahun Hijriah tidak valid.'
  if (!Number.isInteger(start.month) || start.month < 1 || start.month > 12) return 'Bulan Hijriah tidak valid.'
  const estimate = addDays(tabularStart(start.year, start.month), -globalCorrectionDays)
  if (Math.abs(daysBetween(estimate, parse(start.start))) > 3) {
    return `Terlalu jauh dari perkiraan (${isoDate(estimate)}). Periksa tahun, bulan, dan tanggalnya.`
  }
  return null
}

export const hijriLabel = (date: HijriDate) => `${date.day} ${HIJRI_MONTHS[date.month - 1]} ${date.year} H`
export const holidayOn = (date: HijriDate) => HOLIDAYS.find(holiday => holiday.month === date.month && holiday.day === date.day)?.name ?? null

const BIG_DAYS = [{ month: 9, day: 1, name: 'Ramadhan' }, { month: 10, day: 1, name: 'Idul Fitri' }, { month: 12, day: 10, name: 'Idul Adha' }]
const BIG_DAY_WITHIN = 60

/**
 * The next big day within 60 days, not today, by the same calendar as `hijriDate`. It is the first date that reaches
 * the day, since after a declared month the calculation may skip a day number.
 */
export function nextBigDay(date: MosqueDate, globalCorrectionDays = 0, starts: MonthStart[] = []): { name: string; days: number } | null {
  const reached = (at: HijriDate) => BIG_DAYS.find(big => at.month === big.month && at.day >= big.day)
  let before = reached(hijriDate(date, globalCorrectionDays, starts))
  for (let days = 1; days <= BIG_DAY_WITHIN; days++) {
    const now = reached(hijriDate(addDays(date, days), globalCorrectionDays, starts))
    if (now && now !== before) return { name: now.name, days }
    before = now
  }
  return null
}
