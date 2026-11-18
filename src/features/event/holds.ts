/**
 * Orders that keep their units (`?` = now, ISO): completed ones, and ones still within their time (reserved during
 * checkout, waiting for a Duitku payment, or waiting for a transfer). Past `reserved_until` they release their units at
 * once, before the alarm marks them expired.
 */
export const HOLDS = `(o.status = 'completed' OR (o.status IN ('reserved', 'awaiting_payment', 'awaiting_transfer') AND o.reserved_until > ?))`

/** The statuses that wait for something until `reserved_until`. */
export const WAITING = ['reserved', 'awaiting_payment', 'awaiting_transfer'] as const
