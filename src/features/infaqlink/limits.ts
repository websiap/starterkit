// Limits per visitor, counted in the starter's attempts table (src/features/auth/server.ts: a 15-minute window that
// backups leave out). Many people share one address (a mosque's Wi-Fi, a mobile operator), so payments get a lot of room.
import { reserveAttemptKeys } from '@/features/auth/server';
import { type Sql, now } from './sql';

type Limit = { key: string; max: number };
export const paymentLimit = (clientKey: string): Limit => ({ key: `infaq-payment:${clientKey}`, max: 200 });
/** Counts wrong codes only. */
export const voucherLimit = (clientKey: string): Limit => ({ key: `infaq-voucher:${clientKey}`, max: 20 });

/** Minutes until the visitor may try again, or null when the limit is not reached. */
export function waitMinutes(sql: Sql, limit: Limit, at = now()): number | null {
  const row = sql.exec<{ attempts: number; reset_at: number }>('SELECT attempts, reset_at FROM auth_attempts WHERE key = ? AND reset_at > ?', limit.key, at).toArray()[0];
  return row && row.attempts >= limit.max ? Math.ceil((row.reset_at - at) / 60_000) : null;
}

export function countAttempt(sql: Sql, limit: Limit) {
  reserveAttemptKeys(sql as unknown as SqlStorage, [[limit.key, limit.max]]);
}
