// Everybody's calendar and the figures of the home page (docs/armada/SPEC.md 10, 11). Runs only inside the Durable Object.
import { getSetting } from '@/features/settings/read'
import { ownOpenBookings, waitingCount } from './bookings'
import { invalid, type Calendar, type CalendarEntry, type Failure, type Figures, type Home } from './contract'
import { MAX_DAYS } from './overlap'
import { nameOf, viewerOf } from './people'
import { shownStatus, type Status } from './status'
import { addDays, DAY, dayStart, isDay, iso, MINUTE } from './time'

export const CALENDAR_DAYS = 62

/**
 * The bookings that touch the days `from` to `to` (both included, in the office's zone): waiting, approved, and
 * finished ones. It names a booking's car, time, booker, purpose, and status, and nothing else, whoever asks.
 */
export function calendar(sql: SqlStorage, userId: number, range: { from: string; to: string; car: number | null }, at = Date.now()): Calendar | Failure {
  if (!isDay(range.from) || !isDay(range.to) || range.to < range.from) return invalid('Rentang tidak valid.')
  if (addDays(range.from, CALENDAR_DAYS - 1) < range.to) return invalid('Rentang terlalu panjang.')
  const zone = getSetting(sql, 'armada.timezone'), viewer = viewerOf(sql, userId), now = iso(at)
  const start = dayStart(range.from, zone), end = dayStart(addDays(range.to, 1), zone)
  type Row = { id: number; user_id: number; username: string; display_name: string | null; car_id: number; car_name: string; starts_at: string; ends_at: string; held_until: string; purpose: CalendarEntry['purpose']; status: Status }
  const rows = sql.exec<Row>(`SELECT b.id, b.user_id, u.username, u.display_name, b.car_id, c.name AS car_name, b.starts_at, b.ends_at, b.held_until, b.purpose, b.status
    FROM armada_bookings b JOIN users u ON u.id = b.user_id JOIN armada_cars c ON c.id = b.car_id
    WHERE b.starts_at < ? AND b.starts_at > ? AND b.held_until > ? AND (b.status IN ('approved', 'finished') OR (b.status = 'pending' AND b.ends_at > ?)) ${range.car === null ? '' : 'AND b.car_id = ?'}
    ORDER BY b.starts_at, b.id`, iso(end), iso(start - MAX_DAYS * DAY), iso(start), now, ...(range.car === null ? [] : [range.car])).toArray()
  return {
    entries: rows.map((row) => ({
      id: row.id, car: { id: row.car_id, name: row.car_name }, booker: nameOf({ ...row, id: row.user_id }, viewer), own: row.user_id === userId,
      starts_at: row.starts_at, held_until: row.held_until, purpose: row.purpose, shown: shownStatus(row, now),
    })),
    cars: sql.exec<{ id: number; name: string }>('SELECT id, name FROM armada_cars ORDER BY name COLLATE NOCASE, id').toArray(),
  }
}

// Figures: worked out at most once a minute, and again after every write of the plugin (plugin.ts).
const cache = new WeakMap<SqlStorage, { at: number; figures: Figures }>()
export const forgetFigures = (sql: SqlStorage) => { cache.delete(sql) }

function figures(sql: SqlStorage, at: number): Figures {
  const known = cache.get(sql)
  if (known && at >= known.at && at - known.at < MINUTE) return known.figures
  const now = iso(at), recent = "b.status IN ('approved', 'finished') AND b.starts_at <= ? AND b.starts_at > ?", month = [now, iso(at - 30 * DAY)]
  const fresh: Figures = {
    ...sql.exec<{ cars: number; in_use: number; free: number }>(`SELECT count(*) AS cars, coalesce(sum(used), 0) AS in_use, coalesce(sum(available AND NOT used), 0) AS free FROM (
      SELECT c.available, EXISTS (SELECT 1 FROM armada_bookings b WHERE b.car_id = c.id AND b.status = 'approved' AND b.starts_at <= ? AND b.starts_at > ? AND b.ends_at > ?) AS used FROM armada_cars c)`, now, iso(at - MAX_DAYS * DAY), now).one(),
    upcoming: sql.exec<{ n: number }>("SELECT count(*) AS n FROM armada_bookings b WHERE b.status IN ('pending', 'approved') AND b.starts_at > ?", now).one().n,
    average_minutes: sql.exec<{ minutes: number | null }>(`SELECT round(avg(unixepoch(b.held_until) - unixepoch(b.starts_at)) / 60) AS minutes FROM armada_bookings b WHERE ${recent}`, ...month).one().minutes,
    popular: sql.exec<{ name: string; plate: string; bookings: number }>(`SELECT c.name, c.plate, count(*) AS bookings FROM armada_bookings b JOIN armada_cars c ON c.id = b.car_id
      WHERE ${recent} GROUP BY c.id ORDER BY bookings DESC, c.name COLLATE NOCASE, c.id LIMIT 5`, ...month).toArray(),
  }
  cache.set(sql, { at, figures: fresh })
  return fresh
}

export const home = (sql: SqlStorage, userId: number, at = Date.now()): Home => ({
  own: ownOpenBookings(sql, userId, at), waiting: viewerOf(sql, userId).admin ? waitingCount(sql, at) : null, figures: figures(sql, at),
})
