// Recording visits and closing finished days. Runs inside the Db Durable Object. A visit writes two rows: the raw visit
// and the link's day (docs/pintaslink/SPEC.md 9): an index or a table more on that path lowers what the free plan
// carries. The alarm sums up each finished day and then drops raw visits older than a week.
import { getSetting } from '@/features/settings/read'
import type { RpcContext } from '@/server/plugin'
import { addDays, dayOf, dayStart, type Zone } from './contract'
import type { Visit } from './visit'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'getAlarm' | 'setAlarm'>

export const DIMENSIONS = ['country', 'city', 'device', 'browser', 'referrer'] as const
export type Dimension = typeof DIMENSIONS[number]
/** Values kept per link, day and dimension; the rest are summed under OTHER. */
export const TOP_VALUES = 50
export const OTHER = '~other'
export const KEEP_RAW_DAYS = 7

const zoneOf = (sql: SqlStorage) => getSetting(sql, 'pintaslink.timezone') as Zone
/** The last finished day summed up, and the last visit it covers. Days and visit ids only grow, so the two agree. */
export const rolledUp = (sql: SqlStorage) => sql.exec<{ last_day: string; last_id: number }>('SELECT last_day, last_id FROM pintaslink_rollup WHERE id = 1').one()

/**
 * The id and day of the next visit. The day is today, but never before the latest visit's day or a closed one (the
 * owner moved the time zone west), so a closed day never changes. The id is worked out here, past the last one summed
 * up, because SQLite would start again at 1 once old visits are deleted, and AUTOINCREMENT writes a row of its own.
 */
function nextVisit(sql: SqlStorage, now: number): { id: number; day: string } {
  const closed = rolledUp(sql)
  const latest = sql.exec<{ id: number; day: string }>('SELECT id, day FROM pintaslink_visits ORDER BY id DESC LIMIT 1').toArray()[0] ?? { id: 0, day: '' }
  return {
    id: Math.max(latest.id, closed.last_id) + 1,
    day: [dayOf(now, zoneOf(sql)), closed.last_day && addDays(closed.last_day, 1), latest.day].sort().at(-1)!,
  }
}

/** Adds one visit. Returns the rows written, for the test that guards the cost; 0 when the link is gone. */
export function recordVisit(storage: Pick<Storage, 'sql' | 'transactionSync'>, linkId: number, visit: Visit, now: number): number {
  const { sql } = storage
  return storage.transactionSync(() => {
    if (!sql.exec('SELECT 1 FROM pintaslink_links WHERE id = ? AND deleted_at IS NULL', linkId).toArray().length) return 0
    const { id, day } = nextVisit(sql, now)
    const raw = sql.exec(`INSERT INTO pintaslink_visits (id, link_id, at, day, qr, visitor, country, city, device, browser, referrer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, linkId, now, day, visit.qr ? 1 : 0, visit.visitor, visit.country, visit.city, visit.device, visit.browser, visit.referrer)
    const daily = sql.exec(`INSERT INTO pintaslink_daily (link_id, day, clicks, scans) VALUES (?, ?, ?, ?)
      ON CONFLICT (link_id, day) DO UPDATE SET clicks = clicks + excluded.clicks, scans = scans + excluded.scans`, linkId, day, visit.qr ? 0 : 1, visit.qr ? 1 : 0)
    return raw.rowsWritten + daily.rowsWritten
  })
}

/** Five past midnight: the next time there is a finished day. */
export const nextRun = (now: number, zone: Zone) => dayStart(addDays(dayOf(now, zone), 1), zone) + 5 * 60_000

/** Sets the alarm when none is. After a restored backup the next visit does it. */
export async function scheduleRollup(storage: Storage, now: number) {
  if (await storage.getAlarm() === null) await storage.setAlarm(nextRun(now, zoneOf(storage.sql)))
}

/** Sums up the oldest unfinished day before today, in one transaction. False when there is none left. */
export function rollupDay(storage: Pick<Storage, 'sql' | 'transactionSync'>, now: number): boolean {
  const { sql } = storage
  return storage.transactionSync(() => {
    const { last_id } = rolledUp(sql)
    const today = dayOf(now, zoneOf(sql))
    const next = sql.exec<{ day: string; last: number }>('SELECT day, max(id) AS last FROM pintaslink_visits WHERE id > ? AND day < ? GROUP BY day ORDER BY day LIMIT 1', last_id, today).toArray()[0]
    if (!next) return false
    sql.exec(`INSERT INTO pintaslink_daily (link_id, day, visitors)
      SELECT link_id, day, count(DISTINCT visitor) FROM pintaslink_visits WHERE id > ? AND day = ? GROUP BY link_id
      ON CONFLICT (link_id, day) DO UPDATE SET visitors = excluded.visitors`, last_id, next.day)
    for (const dimension of DIMENSIONS) {
      sql.exec(`INSERT OR REPLACE INTO pintaslink_breakdown (link_id, day, dimension, value, visits)
        SELECT link_id, ?1, '${dimension}', CASE WHEN place <= ${TOP_VALUES} THEN value ELSE '${OTHER}' END AS kept, sum(visits) FROM (
          SELECT link_id, ${dimension} AS value, count(*) AS visits, row_number() OVER (PARTITION BY link_id ORDER BY count(*) DESC, ${dimension}) AS place
          FROM pintaslink_visits WHERE id > ?2 AND day = ?1 GROUP BY link_id, ${dimension}
        ) GROUP BY link_id, kept`, next.day, last_id)
    }
    sql.exec('UPDATE pintaslink_rollup SET last_day = ?, last_id = ? WHERE id = 1', next.day, next.last)
    return true
  })
}

/** Deletes raw visits that are summed up and more than a week old. */
export function dropOldVisits(sql: SqlStorage, now: number) {
  sql.exec('DELETE FROM pintaslink_visits WHERE id <= ? AND day < ?', rolledUp(sql).last_id, addDays(dayOf(now, zoneOf(sql)), -KEEP_RAW_DAYS))
}

/** The Durable Object's alarm: one step per day, so a backup never waits long. */
export async function runAlarm({ storage, write }: RpcContext, now = Date.now()) {
  while (await write(() => rollupDay(storage, now))) { /* the next day */ }
  await write(async () => {
    dropOldVisits(storage.sql, now)
    // Raw visits left over still have to be summed up or deleted on a later day.
    if (storage.sql.exec('SELECT 1 FROM pintaslink_visits LIMIT 1').toArray().length) await storage.setAlarm(nextRun(now, zoneOf(storage.sql)))
  })
}
