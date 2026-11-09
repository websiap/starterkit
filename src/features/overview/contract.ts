// Shared by client and server: the admin overview across all users.

export type AttentionReason = 'session_expired' | 'poll_error' | 'callbacks_failed'

export type Attention = {
  merchant_id: string
  merchant_name: string
  owner: string
  reason: AttentionReason
  /** Last GoBiz error, or the number of deliveries that gave up. */
  detail: string
  at: number | null
}

export type BridgeOverview = {
  merchants: { total: number; ready: number; inactive: number }
  sessions: { active: number; expired: number }
  /** Invoices created in the last 24 hours, by outcome; `paid_amount` sums what payers paid (totals). */
  last24h: { created: number; paid: number; expired: number; paid_amount: number }
  pending: number
  callbacks: { failed: number; retrying: number }
  attention: Attention[]
}
