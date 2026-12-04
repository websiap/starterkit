import { getSetting } from '@/features/settings/read'
import { periodOf, renderNumber } from './numbers'

// Transaction numbers (SPEC 6.6). The counter is keyed by scope, format and period: changing the format starts a new
// sequence, going back to an old one continues it, and a number already used in the scope's table is skipped.

export type Scope = 'payment' | 'savings'
const FORMAT = { payment: 'schoolpay.paymentNumberFormat', savings: 'schoolpay.savingsNumberFormat' } as const
const TABLE = { payment: 'schoolpay_transactions', savings: 'schoolpay_savings' } as const

/** The next number of `scope` for a transaction dated `date`. Call inside the write that inserts the row. */
export function nextNumber(sql: SqlStorage, scope: Scope, date: string): string {
  const format = getSetting(sql, FORMAT[scope])
  const period = periodOf(format, date)
  for (;;) {
    const last = sql.exec<{ last: number }>(`INSERT INTO schoolpay_counters (scope, format, period, last) VALUES (?, ?, ?, 1)
      ON CONFLICT(scope, format, period) DO UPDATE SET last = last + 1 RETURNING last`, scope, format, period).one().last
    const number = renderNumber(format, date, last)
    if (!sql.exec(`SELECT 1 FROM ${TABLE[scope]} WHERE number = ?`, number).toArray().length) return number
  }
}

/** A random 22-character token for a public receipt link (128 bits, base64url). */
export function receiptToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
