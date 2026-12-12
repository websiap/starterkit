// Ramadhan nights and qurban (docs/mizwala/SPEC.md, "Content"): the shapes the snapshot carries, the pure rules the TV
// uses to pick what shows (the spreadsheet reader is in lib/officers-csv.ts). A night's `date` is the evening of its tarawih: night 1
// is the evening before 1 Ramadhan.
import { addDays, isoDate, parseIsoDate } from './prayer'

export const RAMADHAN_NIGHTS = 30
export const TAKJIL_MAX = 120
export type RamadhanNight = { night: number; date: string; imam: string; bilal: string; kultum: string; takjil: string }
export type RamadhanNames = Omit<RamadhanNight, 'date'>

export const QURBAN_KINDS = {
  group: { label: 'Sapi patungan (7 orang)', short: 'Sapi patungan', seats: 7 },
  cow: { label: 'Sapi (1 orang)', short: 'Sapi', seats: 1 },
  goat: { label: 'Kambing', short: 'Kambing', seats: 1 },
} as const
export type QurbanKind = keyof typeof QURBAN_KINDS
export type QurbanShare = { name: string; paid: boolean }
export type QurbanAnimal = { id: number; kind: QurbanKind; label: string; shares: QurbanShare[] }
export const QURBAN_LABEL_MAX = 40
export const QURBAN_MAX = 200

/** The 30 tarawih evenings from the first one, with the names each night number had before (so a start moved after
 * the isbat keeps every night's officers). */
export function generateNights(start: string, previous: RamadhanNight[]): RamadhanNight[] {
  const first = parseIsoDate(start)!
  return Array.from({ length: RAMADHAN_NIGHTS }, (_, i) => {
    const old = previous.find(n => n.night === i + 1)
    return { night: i + 1, date: isoDate(addDays(first, i)), imam: old?.imam ?? '', bilal: old?.bilal ?? '', kultum: old?.kultum ?? '', takjil: old?.takjil ?? '' }
  })
}

/** Tonight's night, else the coming one (nights already past are not shown). */
export function nightFor(nights: RamadhanNight[], date: string): RamadhanNight | null {
  return [...nights].sort((a, b) => a.date.localeCompare(b.date)).find(n => n.date >= date) ?? null
}

/** Whether this evening has tarawih: a night is listed for it, or tomorrow is in Ramadhan by the Hijri calendar. */
export function tarawihTonight(nights: RamadhanNight[], date: string, tomorrowHijriMonth: number): boolean {
  return tomorrowHijriMonth === 9 || nights.some(n => n.date === date)
}

export const hasNames = (n: RamadhanNames) => [n.imam, n.bilal, n.kultum, n.takjil].some(name => name.trim() !== '')

/** Seats still open: empty names. */
export const openSeats = (animal: QurbanAnimal) => animal.shares.filter(share => !share.name).length

/** One page of animals for the qurban slide, turning with `turn` (a slide shows `perPage` at a time). */
export function qurbanPage(animals: QurbanAnimal[], turn: number, perPage = 6): QurbanAnimal[] {
  const pages = Math.max(1, Math.ceil(animals.length / perPage))
  const page = ((turn % pages) + pages) % pages
  return animals.slice(page * perPage, page * perPage + perPage)
}
