// The days of the calendar's views (docs/armada/SPEC.md 10), in the office's zone. Pure. `monthGrid` follows
// usecase/ruangtim (app/schedule.ts).
import { addDays, DAY, dayOf, dayStart } from './time'

/** The Monday-first week that holds `day`. */
export function weekOf(day: string): string[] {
  const monday = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index))
}

/** The whole weeks that show `month` (`2027-03`). */
export function monthGrid(month: string): string[] {
  const days: string[] = []
  for (let week = weekOf(`${month}-01`); week[0]!.slice(0, 7) <= month; week = weekOf(addDays(week[6]!, 1))) days.push(...week)
  return days
}

export const daysOfMonth = (month: string) => monthGrid(month).filter((day) => day.startsWith(month))

/** The part of a booking that falls on one day: `from` and `to` are instants within it. */
export type Piece<T> = { entry: T; from: number; to: number }

/** Each entry on every one of `days` it touches. One that ends at 00.00 is not on the day that then begins. */
export function byDay<T extends { starts_at: string; held_until: string }>(entries: T[], days: string[], timeZone: string): Map<string, Piece<T>[]> {
  const pieces = new Map<string, Piece<T>[]>(days.map((day) => [day, []]))
  for (const entry of entries) {
    const start = Date.parse(entry.starts_at), end = Math.max(Date.parse(entry.held_until), start)
    for (let day = dayOf(start, timeZone); ; day = addDays(day, 1)) {
      const begins = dayStart(day, timeZone)
      if (begins >= end && begins > start) break
      pieces.get(day)?.push({ entry, from: Math.max(start, begins), to: Math.min(end, begins + DAY) })
      if (begins + DAY >= end) break
    }
  }
  return pieces
}
