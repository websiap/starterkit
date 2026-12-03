// A fixed-window counter per key (the approach of `usecase/event`). Keys always include the product id. `fb_rate` is
// rowless (left out of backups), but counting is still a write.

/** Counts one call under `key`. False once `limit` calls were counted in the window. */
export function rateAllowed(sql: SqlStorage, key: string, limit: number, windowMs: number, nowMs = Date.now()): boolean {
  sql.exec('DELETE FROM fb_rate WHERE reset_at <= ?', nowMs)
  const row = sql.exec<{ count: number }>('SELECT count FROM fb_rate WHERE key = ?', key).toArray()[0]
  if (row && row.count >= limit) return false
  sql.exec('INSERT INTO fb_rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1', key, nowMs + windowMs)
  return true
}
