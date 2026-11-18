/** Orders that keep their units: paid or free, waiting for payment, or reserved and not yet expired (`?` = now, ISO). */
export const HOLDS = `(o.status IN ('awaiting_payment', 'awaiting_transfer', 'completed') OR (o.status = 'reserved' AND o.reserved_until > ?))`
