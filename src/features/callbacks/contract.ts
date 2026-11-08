// Shared by client and server. Outgoing callbacks follow the kriskris contract (docs/gobiz-bridge/SPEC.md).

export type CallbackEvent = 'invoice.paid' | 'invoice.expired' | 'test.ping'

/** Waits after a failed send: five retries after the first send, the same `delivery_id` each time. */
export const CALLBACK_BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 12 * 3_600_000] as const
export const CALLBACK_MAX_SENDS = 1 + CALLBACK_BACKOFF_MS.length
/** The merchant's server must answer 2xx within this time. */
export const CALLBACK_TIMEOUT_MS = 10_000

/** One delivery as the dashboard lists it (times in epoch milliseconds). */
export type CallbackDelivery = {
  delivery_id: string
  event: CallbackEvent
  invoice_id: string | null
  attempts: number
  /** HTTP status of the last send; 0 when it never got a response (network error, timeout, no callback URL). */
  last_status: number | null
  delivered_at: number | null
  /** Next retry; null when delivered or after the last retry. */
  next_attempt_at: number | null
  created_at: number
}

export type PingResult = { delivery_id: string; delivered: boolean; status: number }
