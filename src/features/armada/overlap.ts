// The one collision rule (docs/armada/SPEC.md 6), used by the free-car list and by every write that takes a car's time.
import { DAY, iso } from './time'

/** The longest booking. It also bounds the query below: one that began earlier cannot reach the new time. */
export const MAX_DAYS = 30

/**
 * SQL that is true when booking `b` holds its car at some moment of `[start, end)`, given in milliseconds. A booking
 * holds its car during `[starts_at, held_until)` while it is waiting, approved, or finished; one finished in the minute
 * it began holds nothing. Touching times do not collide. `except` leaves out the booking being changed. The caller adds
 * which car: `b.car_id = ?`, or a correlated `b.car_id = c.id`.
 */
export const heldDuring = (start: number, end: number, except: number | null = null) => ({
  where: "b.status IN ('pending', 'approved', 'finished') AND b.starts_at < ? AND b.starts_at > ? AND b.held_until > ? AND b.held_until > b.starts_at AND b.id IS NOT ?",
  params: [iso(end), iso(start - MAX_DAYS * DAY), iso(start), except] as SqlStorageValue[],
})

export const isTaken = (sql: SqlStorage, carId: number, start: number, end: number, except: number | null = null): boolean => {
  const held = heldDuring(start, end, except)
  return sql.exec(`SELECT 1 FROM armada_bookings b WHERE b.car_id = ? AND ${held.where} LIMIT 1`, carId, ...held.params).toArray().length > 0
}
