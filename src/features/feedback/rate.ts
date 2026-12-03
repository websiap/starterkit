// A fixed-window counter per key (the approach of `usecase/event`). Keys always include the product id. `fb_rate` is
// rowless (left out of backups), but counting is still a write.

export type RateCheck = { key: string; limit: number }

/**
 * Counts one call under every key, or under none: false when any key already reached its limit in the window, so a
 * refused call does not use up the others.
 */
export function rateAllowed(sql: SqlStorage, checks: RateCheck[], windowMs: number, nowMs = Date.now()): boolean {
  sql.exec('DELETE FROM fb_rate WHERE reset_at <= ?', nowMs)
  for (const { key, limit } of checks) {
    const row = sql.exec<{ count: number }>('SELECT count FROM fb_rate WHERE key = ?', key).toArray()[0]
    if (row && row.count >= limit) return false
  }
  for (const { key } of checks) {
    sql.exec('INSERT INTO fb_rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1', key, nowMs + windowMs)
  }
  return true
}
