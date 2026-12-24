// The monthly usage of each car (docs/armada/SPEC.md 13). Runs only inside the Durable Object. The table and the CSV
// come from the same lines, so their totals agree.
import { getSetting } from '@/features/settings/read'
import { invalid, isFailure, type Failure, type Purpose, type Report, type ReportRow, type UsageLine } from './contract'
import { MAX_DAYS } from './overlap'
import { nameOf, viewerOf } from './people'
import { shownStatus, type Status } from './status'
import { DAY, floorMinute, isMonth, iso, MINUTE, monthRange } from './time'

/**
 * One line per booking counted in `month` (`2027-03`, in the office's zone): approved or finished, begun, and either
 * started in that month or on the road during it. Minutes run from the start to `held_until`, for one under way to the
 * current minute, and only within the month. Its distance counts where it started.
 */
export function usage(sql: SqlStorage, userId: number, month: string, at = Date.now()): { lines: UsageLine[]; zone: string } | Failure {
  if (!isMonth(month)) return invalid('Bulan tidak valid.')
  const zone = getSetting(sql, 'armada.timezone'), { start, end } = monthRange(month, zone), now = iso(at), viewer = viewerOf(sql, userId)
  type Row = { id: number; car_id: number; car: string; plate: string; user_id: number; username: string; display_name: string | null; purpose: Purpose; destination: string; distance_km: number | null; starts_at: string; ends_at: string; held_until: string; status: Status }
  const lines = sql.exec<Row>(`SELECT b.id, b.car_id, c.name AS car, c.plate, b.user_id, u.username, u.display_name, b.purpose, b.destination, b.distance_km, b.starts_at, b.ends_at, b.held_until, b.status
    FROM armada_bookings b JOIN users u ON u.id = b.user_id JOIN armada_cars c ON c.id = b.car_id
    WHERE b.status IN ('approved', 'finished') AND b.starts_at <= ? AND b.starts_at < ? AND b.starts_at > ? AND (b.starts_at >= ? OR b.held_until > ?)
    ORDER BY b.starts_at, b.id`, now, iso(end), iso(start - MAX_DAYS * DAY), iso(start), iso(start)).toArray().map((row) => {
    const from = Date.parse(row.starts_at), until = Math.min(Date.parse(row.held_until), floorMinute(at)), here = from >= start
    return {
      car: { id: row.car_id, name: row.car, plate: row.plate }, booker: nameOf({ ...row, id: row.user_id }, viewer), purpose: row.purpose, destination: row.destination,
      starts_at: row.starts_at, held_until: row.held_until, shown: shownStatus(row, now), started_here: here,
      minutes: Math.max(0, Math.min(until, end) - Math.max(from, start)) / MINUTE, distance_km: here ? row.distance_km : null,
    }
  })
  return { lines, zone }
}

/** A row for every car, those without use included, and their total. */
export function report(sql: SqlStorage, userId: number, month: string, at = Date.now()): Report | Failure {
  const counted = usage(sql, userId, month, at)
  if (isFailure(counted)) return counted
  const empty = () => ({ bookings: 0, dinas: 0, pribadi: 0, km: 0 })
  const cars: ReportRow[] = sql.exec<{ id: number; name: string; plate: string }>('SELECT id, name, plate FROM armada_cars ORDER BY name COLLATE NOCASE, id').toArray().map((car) => ({ car, ...empty() }))
  const byId = new Map(cars.map((row) => [row.car.id, row])), total = empty()
  for (const line of counted.lines) for (const sum of [byId.get(line.car.id)!, total]) {
    if (line.started_here) sum.bookings++
    sum[line.purpose] += line.minutes
    sum.km += line.distance_km ?? 0
  }
  return { cars, total }
}
