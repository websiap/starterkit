/**
 * Orders that keep their units (an item holds `quantity - cancelled`) (`?` = now, ISO): completed ones, and ones still within their time (reserved during
 * checkout, waiting for a Duitku payment, or waiting for a transfer). Past `reserved_until` they release their units at
 * once, before the alarm marks them expired.
 */
export const HOLDS = `(o.status = 'completed' OR (o.status IN ('reserved', 'awaiting_payment', 'awaiting_transfer') AND o.reserved_until > ?))`

/** The statuses that wait for something until `reserved_until`. */
export const WAITING = ['reserved', 'awaiting_payment', 'awaiting_transfer'] as const

/** An order's status as it stands now, in SQL over `o` (a waiting order past its time reads as expired). */
export const STATUS_NOW = `(CASE WHEN o.status IN ('reserved', 'awaiting_payment', 'awaiting_transfer') AND o.reserved_until <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN 'expired' ELSE o.status END)`

/** Orders the organizer lists: all but checkouts the buyer left before choosing how to pay (cancelled or expired). */
export const LISTED = `NOT (o.payment_method IS NULL AND ${STATUS_NOW} IN ('cancelled', 'expired'))`
