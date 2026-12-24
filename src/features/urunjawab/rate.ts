// The daily limits of SPEC section 9: one counter per account and action (the approach of `usecase/feedback`, rate.ts),
// counted in the transaction of the write it limits. `uj_rate` is left out of backups.
import { DAILY, MESSAGES, fail, type DailyAction, type Fail } from './contract'

const DAY = 24 * 60 * 60 * 1000

/** Counts one action, or refuses it when the account reached the limit in the last window. Call it as the last check. */
export function spend(sql: SqlStorage, userId: number, action: DailyAction, now = Date.now()): Fail | null {
  sql.exec('DELETE FROM uj_rate WHERE reset_at <= ?', now)
  const key = `${action}:${userId}`
  const row = sql.exec<{ count: number }>('SELECT count FROM uj_rate WHERE key = ?', key).toArray()[0]
  if (row && row.count >= DAILY[action]) return fail(MESSAGES.daily, 429)
  sql.exec('INSERT INTO uj_rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1', key, now + DAY)
  return null
}
