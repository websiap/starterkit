// Mosque information on the TV (docs/mizwala/SPEC.md, "Content"): officers, the cash books, kajian, and quotes, as the
// snapshot carries them, and the pure rules that pick what a slide or a running-text shortcode shows now.
import type { SlideType } from './slides'
import type { Shortcode } from './ticker'
import { nightFor, type QurbanAnimal, type RamadhanNight } from './seasonal'

export const OFFICER_PRAYERS = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'] as const
export type OfficerPrayer = typeof OFFICER_PRAYERS[number]
export const PRAYER_NAMES: Record<OfficerPrayer, string> = { subuh: 'Subuh', dzuhur: 'Dzuhur', ashar: 'Ashar', maghrib: 'Maghrib', isya: 'Isya' }
export const WEEKDAYS = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

export type DailyOfficer = { weekday: number; prayer: OfficerPrayer; imam: string; muadzin: string }
export type FridayOfficers = { date: string; khatib: string; imam: string; muadzin: string }
export type BookLine = { id: number; date: string; kind: 'in' | 'out'; amount: number; note: string }
/** A cash book with its totals; `lines` are the latest first (all of them for the admin, a few for screens). */
export type BookSummary = { id: number; name: string; opening: number; income: number; expense: number; balance: number; lines: BookLine[] }
export type Kajian = { id: number; title: string; speaker: string; date: string; time: string; place: string; mediaId: string | null }
export type Quote = { id: number; text: string; source: string; enabled: boolean }
/** `nights` and `qurban` (phase 8) are missing in snapshots stored by older builds: read with `{ ...EMPTY_INFO, ...info }`. */
export type ScreenInfo = {
  officers: DailyOfficer[]; friday: FridayOfficers[]; books: BookSummary[]; kajian: Kajian[]; quotes: { text: string; source: string }[]
  nights: RamadhanNight[]; qurban: QurbanAnimal[]
}
export const EMPTY_INFO: ScreenInfo = { officers: [], friday: [], books: [], kajian: [], quotes: [], nights: [], qurban: [] }

/** "Rp 1.250.000", "-Rp 50.000". */
export function rupiah(amount: number): string {
  const digits = Math.abs(Math.round(amount)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${amount < 0 ? '-' : ''}Rp ${digits}`
}

/** "Jumat, 18 Desember 2026" (without the weekday when `weekday` is false). */
export function longDate(iso: string, weekday = true): string {
  const [y, m, d] = iso.split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${weekday ? `${WEEKDAYS[day]}, ` : ''}${d} ${MONTHS[m - 1]} ${y}`
}

const named = (officer: { imam: string; muadzin: string }) => officer.imam.trim() !== '' || officer.muadzin.trim() !== ''

/** The officers of a weekday that have a name, in prayer order. */
export function officersOn(officers: DailyOfficer[], weekday: number): DailyOfficer[] {
  return OFFICER_PRAYERS.flatMap(prayer => officers.filter(o => o.weekday === weekday && o.prayer === prayer && named(o)))
}

/** The officers of the first Friday on or after `date`. */
export function upcomingFriday(friday: FridayOfficers[], date: string): FridayOfficers | null {
  return [...friday].sort((a, b) => a.date.localeCompare(b.date)).find(row => row.date >= date) ?? null
}

/** Kajian from `date` on, soonest first. */
export function upcomingKajian(kajian: Kajian[], date: string, limit = 4): Kajian[] {
  return kajian.filter(k => k.date >= date).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, limit)
}

/** The automatic Friday-officers slide shows from Thursday's Maghrib until Friday's Dzuhur. Minutes since midnight. */
export function fridaySlideDue(weekday: number, minute: number, maghrib: number, dzuhur: number): boolean {
  return (weekday === 4 && minute >= maghrib) || (weekday === 5 && minute < dzuhur)
}

/** Whether an information slide has something to show today (a slide with nothing is skipped). Others always do. */
export function slideHasContent(slide: { type: SlideType; ref: number | null }, info: ScreenInfo, date: string, weekday: number): boolean {
  switch (slide.type) {
    case 'quote': return info.quotes.length > 0
    case 'finance': return info.books.some(book => book.id === slide.ref)
    case 'kajian': return upcomingKajian(info.kajian, date).length > 0
    case 'officers': return officersOn(info.officers, weekday).length > 0
    case 'friday': return upcomingFriday(info.friday, date) !== null
    case 'ramadhan': return nightFor(info.nights, date) !== null || info.books.some(book => book.id === slide.ref)
    case 'qurban': return info.qurban.length > 0
    default: return true
  }
}

/** The quote for a turn number (a day, an hour): every quote comes round in order. */
export function quoteAt<T>(quotes: T[], turn: number): T | null {
  return quotes.length ? quotes[((turn % quotes.length) + quotes.length) % quotes.length] : null
}

/** Values of the running-text shortcodes. `next` is the coming prayer of the day (null after Isya). */
export function tickerValues(info: ScreenInfo, at: { date: string; weekday: number; next: OfficerPrayer | null; dayNumber: number }): Partial<Record<Shortcode, string>> {
  const values: Partial<Record<Shortcode, string>> = {}
  const friday = upcomingFriday(info.friday, at.date)
  if (at.next) {
    const jumat = at.weekday === 5 && at.next === 'dzuhur' && friday?.date === at.date ? friday : null
    const daily = info.officers.find(o => o.weekday === at.weekday && o.prayer === at.next)
    values.imam = (jumat?.imam || daily?.imam || '').trim()
    values.muadzin = (jumat?.muadzin || daily?.muadzin || '').trim()
  }
  if (friday) {
    const names = [friday.khatib && `khatib ${friday.khatib}`, friday.imam && `imam ${friday.imam}`, friday.muadzin && `muadzin ${friday.muadzin}`].filter(Boolean)
    if (names.length) values.jumat = `${longDate(friday.date, false)}: ${names.join(', ')}`
  }
  if (info.books[0]) values.kas = rupiah(info.books[0].balance)
  const quote = quoteAt(info.quotes, at.dayNumber)
  if (quote) values.quote = quote.source ? `${quote.text} (${quote.source})` : quote.text
  return values
}
