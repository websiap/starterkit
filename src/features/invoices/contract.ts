// Shared by client and server. Mirrors the kriskris external API contract (docs/qris-bridge/SPEC.md).

export type InvoiceStatus = 'pending' | 'paid' | 'expired' | 'cancelled'

/** Invoice as the external API returns it. `amount` is always the total the payer sees (base + unique code). */
export type ApiInvoice = {
  id: string
  status: InvoiceStatus
  amount: number
  base_amount: number
  unique_code: number
  label: string
  qr_payload: string
  expires_at: string
  paid_at: string | null
}

export type InvoiceSource = 'api' | 'dashboard'

/** Invoice row as the dashboard lists it (times in epoch milliseconds). */
export type InvoiceRow = {
  id: string
  created_via: InvoiceSource
  status: InvoiceStatus
  total: number
  base_amount: number
  unique_code: number
  label: string
  created_at: number
  expires_at: number
  paid_at: number | null
}

/** Invoice row in the all-merchants list: the usual row plus whose it is. */
export type InvoiceFeedRow = InvoiceRow & { merchant_id: string; merchant_name: string }

export const INVOICE_RULES = {
  minAmount: 1000,
  /** EMV tag 54 holds at most 13 characters; stay well inside it. */
  maxAmount: 9_999_999_999,
  labelMax: 64,
  codeMin: 10,
  codeCount: 90,
  ttlMs: 15 * 60 * 1000,
  batchMax: 50,
} as const

export const INVOICE_ID = /^inv-[a-z0-9]{6,40}$/

export type InvoiceInput = { amount: number; label: string }

/** 422 business codes of the kriskris contract. */
export type InvoiceErrorCode = 'invalid_amount' | 'duplicate_pending' | 'quota_exceeded' | 'gobiz_offline'

/** Validates a create request. 400-level problems return `error`; an out-of-range amount returns `code`. */
export function parseInvoiceInput(value: unknown): InvoiceInput | { error: string } | { code: 'invalid_amount' } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'invalid_json' }
  const { amount, label = '' } = value as Record<string, unknown>
  if (typeof amount !== 'number' || !Number.isInteger(amount)) return { error: 'amount_required' }
  if (amount < INVOICE_RULES.minAmount || amount > INVOICE_RULES.maxAmount) return { code: 'invalid_amount' }
  if (label !== null && typeof label !== 'string') return { error: 'invalid_label' }
  const text = (label ?? '').trim()
  if (text.length > INVOICE_RULES.labelMax) return { error: 'label_too_long' }
  return { amount, label: text }
}

/** One invoice as its owner sees it in the dashboard. */
export type InvoiceDetail = InvoiceRow & { qr_payload: string; matched_tx_id: string | null }

/** What anyone with a dashboard invoice's pay link sees. No ids of the merchant, outlet, or payment. */
export type PublicInvoice = {
  id: string
  merchant_name: string
  label: string
  amount: number
  status: InvoiceStatus
  expires_at: number
  paid_at: number | null
}
