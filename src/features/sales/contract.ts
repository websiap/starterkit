// Shapes and validation shared by the sales plugin's server, routes, and pages. Pure.
import { isDate, type FieldError } from '@/features/ledger/contract'
import { parseDocumentBody, type DiscountKind, type DocumentBody, type DocumentTotals } from '@/features/ledger/documents'

/** The accounts sales documents post to besides each line's own. A null id means "not chosen": the fallback is used. */
export type SalesAccounts = {
  discountAccountId: number | null
  writeOffAccountId: number | null
  /** The template account (`4-10200`, `6-10900`) used while nothing is chosen, or null when there is none to use. */
  discountFallbackId: number | null
  writeOffFallbackId: number | null
}
export type SalesAccountsInput = { discountAccountId: number | null; writeOffAccountId: number | null }

/** Which sales account: the document discount (a contra-income account) or the bad-debt write-off (an expense). */
export type SalesAccountKind = 'discount' | 'writeOff'

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function parseSalesAccounts(value: unknown): SalesAccountsInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { discountAccountId, writeOffAccountId } = value as Record<string, unknown>
  if (discountAccountId !== null && !positiveId(discountAccountId)) return { error: 'Akun diskon tidak valid.', field: 'discountAccountId' }
  if (writeOffAccountId !== null && !positiveId(writeOffAccountId)) return { error: 'Akun penghapusan piutang tidak valid.', field: 'writeOffAccountId' }
  return { discountAccountId: discountAccountId as number | null, writeOffAccountId: writeOffAccountId as number | null }
}

// ---- Invoices ----

/** `draft` has no entries. The others follow what has been paid, credited, and written off against the total. */
export type InvoiceStatus = 'draft' | 'unpaid' | 'partial' | 'paid'

export type InvoiceSummary = {
  id: number
  number: string
  contact_id: number
  contact_name: string
  date: string
  due_date: string
  reference: string
  total: number
  /** What was written off as a bad debt; with all of the total written off the invoice is shown as such. */
  written_off_total: number
  /** `total - paid - credited - written off`, never below zero. */
  balance: number
  status: InvoiceStatus
  /** Unpaid or partly paid, and past the due date today. */
  overdue: boolean
  sent_at: string | null
}

/** What the invoice list's tabs and header show, over every invoice (not just the filtered page). Balances in the base currency. */
export type InvoiceCounts = { all: number; draft: number; open: number; overdue: number; paid: number; openBalance: number; overdueBalance: number }

/** The totals block of a stored document: tax per rate and the amounts around it. */
export type DocumentTotalsBlock = Pick<DocumentTotals, 'groups' | 'netTotal' | 'taxTotal' | 'discountTotal' | 'subtotal' | 'total' | 'adjustment'>

/** A line of an invoice, estimate, or sales receipt. */
export type DocumentLine = {
  line_no: number
  item_id: number | null
  item_name: string | null
  description: string
  account_id: number
  account_code: string
  account_name: string
  quantity: number
  unit_price: number
  discount_rate: number
  tax_rate_id: number | null
  tax_name: string | null
  /** The rate (hundredths of a percent) the line was saved with; later changes to the tax rate do not touch it. */
  tax_rate: number
  amount: number
}

export type Invoice = InvoiceSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  terms: string
  prices_include_tax: boolean
  discount_kind: DiscountKind
  discount_value: number
  subtotal: number
  discount_total: number
  adjustment: number
  tax_total: number
  paid_total: number
  credited_total: number
  written_off_total: number
  /** Whether a public link is live (S8), and when it was last opened. */
  shared: boolean
  viewed_at: string | null
  estimate_id: number | null
  /** The number of the estimate it was made from. */
  estimate_number: string | null
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: DocumentLine[]
  /** The payments allocated to it, newest first. */
  payments: InvoicePayment[]
  credits: InvoiceCredit[]
  write_offs: InvoiceWriteOff[]
  /** The totals block: tax per rate and the amounts around it, computed from the lines as saved. */
  totals: DocumentTotalsBlock
}

/** What the invoice form sends. `posted` writes entries; `draft` does not. */
export type InvoiceInput = DocumentBody & {
  number: string
  contactId: number
  date: string
  /** Empty: the date plus the customer's payment terms. */
  dueDate: string | null
  reference: string
  notes: string
  terms: string
  status: 'draft' | 'posted'
  /** A new invoice made from this estimate: the estimate becomes `converted` in the same write. Ignored when updating. */
  estimateId?: number
  version?: number
}

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value) ? value.trim() : null)

/** Validates an invoice form's shape. Existence of the customer, accounts, items, and tax rates, the totals, and dates are checked on the server. */
export function parseInvoice(value: unknown): InvoiceInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const input = value as Record<string, unknown>
  const { number = '', contactId, date, dueDate = null, reference = '', notes = '', terms = '', status, version } = input
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1) return { error: 'Pilih pelanggan.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (dueDate !== null && dueDate !== '' && !isDate(dueDate)) return { error: 'Tanggal jatuh tempo tidak valid.', field: 'dueDate' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  const termsText = text(terms, 1000)
  if (termsText === null) return { error: 'Syarat maks. 1.000 karakter.', field: 'terms' }
  if (status !== 'draft' && status !== 'posted') return { error: 'Status tidak valid.', field: 'status' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const body = parseDocumentBody(input)
  if ('error' in body) return body
  const { estimateId } = input
  if (estimateId !== undefined && (typeof estimateId !== 'number' || !Number.isSafeInteger(estimateId) || estimateId < 1)) return { error: 'Penawaran tidak valid.', field: 'estimateId' }
  return { ...body, number: numberText, contactId, date, dueDate: dueDate || null, reference: referenceText, notes: notesText, terms: termsText, status, ...(estimateId === undefined ? {} : { estimateId: estimateId as number }), ...(version === undefined ? {} : { version: version as number }) }
}

// ---- Payments received ----

/** One row of the payments list. `unapplied` is what is left of the payment after its allocations: a credit the customer still has. */
export type PaymentSummary = {
  id: number
  number: string
  contact_id: number
  contact_name: string
  date: string
  deposit_account_id: number
  deposit_account_name: string
  reference: string
  amount: number
  unapplied: number
}

/** Where part of a payment went: an invoice, or (`invoice_id` null) the customer's opening balance. */
export type PaymentAllocation = { invoice_id: number | null; invoice_number: string | null; amount: number }

export type Payment = PaymentSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  allocations: PaymentAllocation[]
}

export type PaymentInput = {
  number: string
  contactId: number
  date: string
  depositAccountId: number
  amount: number
  reference: string
  notes: string
  /** `invoiceId` null is the customer's opening balance. */
  allocations: { invoiceId: number | null; amount: number }[]
  version?: number
}

/** What a customer owes that a payment can be allocated to: open invoices, the opening balance, and credit already unapplied. */
export type OpenItems = {
  invoices: { id: number; number: string; date: string; due_date: string; total: number; /** Left to pay now, plus what this payment already allocates to it. */ available: number; /** What this payment allocates to it now. */ allocated: number }[]
  /** The opening balance still open, plus what this payment already allocates to it. */
  opening: { available: number; allocated: number }
  /** Unapplied credit from other payments of this customer. */
  credit: number
}

/** An invoice's payments, newest first, for its drawer. */
export type InvoicePayment = { payment_id: number; number: string; date: string; amount: number }
/** A bad debt written off against an invoice: the receivable is cleared into an expense account. */
export type InvoiceWriteOff = { id: number; date: string; account_id: number; account_name: string; amount: number; memo: string }
/** The credit notes applied to an invoice, newest first. */
export type InvoiceCredit = { credit_note_id: number; number: string; date: string; amount: number }

const MAX_ALLOCATIONS = 500

export type AllocationInput = { invoiceId: number | null; amount: number }

/** Validates a list of allocations: each to an invoice (or, null, the customer's opening balance) for an amount above zero. */
export function parseAllocations(value: unknown): AllocationInput[] | FieldError {
  if (!Array.isArray(value) || value.length > MAX_ALLOCATIONS) return { error: `Maks. ${MAX_ALLOCATIONS} alokasi.`, field: 'allocations' }
  const parsed: AllocationInput[] = []
  for (const [index, allocation] of value.entries()) {
    if (!allocation || typeof allocation !== 'object') return { error: 'Alokasi tidak valid.', field: `allocations.${index}` }
    const { invoiceId = null, amount: part } = allocation as Record<string, unknown>
    if (invoiceId !== null && (typeof invoiceId !== 'number' || !Number.isSafeInteger(invoiceId) || invoiceId < 1)) return { error: 'Faktur tidak valid.', field: `allocations.${index}.invoiceId` }
    if (typeof part !== 'number' || !Number.isSafeInteger(part) || part < 1) return { error: 'Jumlah alokasi harus lebih dari nol.', field: `allocations.${index}.amount` }
    parsed.push({ invoiceId: invoiceId as number | null, amount: part })
  }
  return parsed
}

/** Validates a payment form's shape. The customer, accounts, invoices, and the amounts against their balances are checked on the server. */
export function parsePayment(value: unknown): PaymentInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { number = '', contactId, date, depositAccountId, amount, reference = '', notes = '', allocations = [], version } = value as Record<string, unknown>
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1) return { error: 'Pilih pelanggan.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof depositAccountId !== 'number' || !Number.isSafeInteger(depositAccountId) || depositAccountId < 1) return { error: 'Pilih rekening penerima.', field: 'depositAccountId' }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah pembayaran harus lebih dari nol.', field: 'amount' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const parsed = parseAllocations(allocations)
  if ('error' in parsed) return parsed
  return { number: numberText, contactId, date, depositAccountId, amount, reference: referenceText, notes: notesText, allocations: parsed, ...(version === undefined ? {} : { version: version as number }) }
}

// ---- Estimates ----

export type EstimateStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'converted'
export const ESTIMATE_STATUSES: Record<EstimateStatus, string> = { draft: 'Draf', sent: 'Terkirim', accepted: 'Diterima', rejected: 'Ditolak', converted: 'Dijadikan faktur' }
/** What a person can set by hand; `converted` comes only from making an invoice of the estimate. */
export const SETTABLE_ESTIMATE_STATUSES = ['draft', 'sent', 'accepted', 'rejected'] as const
/** How many days an estimate is valid when no expiry date is typed. */
export const ESTIMATE_VALID_DAYS = 30

export type EstimateSummary = {
  id: number
  number: string
  contact_id: number
  contact_name: string
  date: string
  expiry_date: string
  reference: string
  total: number
  status: EstimateStatus
  /** Not yet accepted, rejected, or converted, and past its expiry date today. */
  expired: boolean
  converted_invoice_id: number | null
}

export type Estimate = EstimateSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  terms: string
  prices_include_tax: boolean
  discount_kind: DiscountKind
  discount_value: number
  subtotal: number
  discount_total: number
  adjustment: number
  tax_total: number
  sent_at: string | null
  shared: boolean
  viewed_at: string | null
  converted_invoice_number: string | null
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: DocumentLine[]
  totals: DocumentTotalsBlock
}

/** What the estimate form sends. Saving never changes the status (a new estimate is a draft); `setEstimateStatus` does. */
export type EstimateInput = DocumentBody & {
  number: string
  contactId: number
  date: string
  /** Empty: the date plus 30 days. */
  expiryDate: string | null
  reference: string
  notes: string
  terms: string
  version?: number
}

export function parseEstimate(value: unknown): EstimateInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const input = value as Record<string, unknown>
  const { number = '', contactId, date, expiryDate = null, reference = '', notes = '', terms = '', version } = input
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1) return { error: 'Pilih pelanggan.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (expiryDate !== null && expiryDate !== '' && !isDate(expiryDate)) return { error: 'Tanggal kedaluwarsa tidak valid.', field: 'expiryDate' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  const termsText = text(terms, 1000)
  if (termsText === null) return { error: 'Syarat maks. 1.000 karakter.', field: 'terms' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const body = parseDocumentBody(input)
  if ('error' in body) return body
  return { ...body, number: numberText, contactId, date, expiryDate: expiryDate || null, reference: referenceText, notes: notesText, terms: termsText, ...(version === undefined ? {} : { version: version as number }) }
}

// ---- Sales receipts ----

/** A sale paid at once: no receivable, so the customer is optional (a walk-in buyer). */
export type ReceiptSummary = {
  id: number
  number: string
  contact_id: number | null
  contact_name: string | null
  date: string
  deposit_account_id: number
  deposit_account_name: string
  reference: string
  total: number
}

export type Receipt = ReceiptSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  terms: string
  prices_include_tax: boolean
  discount_kind: DiscountKind
  discount_value: number
  subtotal: number
  discount_total: number
  adjustment: number
  tax_total: number
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: DocumentLine[]
  totals: DocumentTotalsBlock
}

export type ReceiptInput = DocumentBody & {
  number: string
  /** Null: a walk-in customer. */
  contactId: number | null
  date: string
  depositAccountId: number
  reference: string
  notes: string
  terms: string
  version?: number
}

export function parseReceipt(value: unknown): ReceiptInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const input = value as Record<string, unknown>
  const { number = '', contactId = null, date, depositAccountId, reference = '', notes = '', terms = '', version } = input
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (contactId !== null && (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1)) return { error: 'Pelanggan tidak valid.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof depositAccountId !== 'number' || !Number.isSafeInteger(depositAccountId) || depositAccountId < 1) return { error: 'Pilih rekening penerima.', field: 'depositAccountId' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  const termsText = text(terms, 1000)
  if (termsText === null) return { error: 'Syarat maks. 1.000 karakter.', field: 'terms' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const body = parseDocumentBody(input)
  if ('error' in body) return body
  return { ...body, number: numberText, contactId: contactId as number | null, date, depositAccountId, reference: referenceText, notes: notesText, terms: termsText, ...(version === undefined ? {} : { version: version as number }) }
}

// ---- Credit notes ----

/** A credit note lowers what a customer owes. `balance` is what is left of it: `total - applied_total - refunded_total`. */
export type CreditNoteSummary = {
  id: number
  number: string
  contact_id: number
  contact_name: string
  date: string
  reference: string
  total: number
  applied_total: number
  refunded_total: number
  balance: number
}

/** Where part of a credit note was applied: an invoice, or (`invoice_id` null) the customer's opening balance. */
export type CreditNoteAllocation = { invoice_id: number | null; invoice_number: string | null; amount: number; date: string }
export type CreditNoteRefund = { id: number; date: string; account_id: number; account_name: string; amount: number; reference: string }

export type CreditNote = CreditNoteSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  terms: string
  prices_include_tax: boolean
  discount_kind: DiscountKind
  discount_value: number
  subtotal: number
  discount_total: number
  adjustment: number
  tax_total: number
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: DocumentLine[]
  totals: DocumentTotalsBlock
  allocations: CreditNoteAllocation[]
  refunds: CreditNoteRefund[]
}

export type CreditNoteInput = DocumentBody & {
  number: string
  contactId: number
  date: string
  reference: string
  notes: string
  terms: string
  version?: number
}

/** What a credit note can still be applied to, with the most it can apply (`limit`: its total less what was refunded). */
export type CreditOpenItems = { invoices: OpenItems['invoices']; opening: OpenItems['opening']; limit: number }

export type RefundInput = { date: string; accountId: number; amount: number; reference: string }

export function parseCreditNote(value: unknown): CreditNoteInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const input = value as Record<string, unknown>
  const { number = '', contactId, date, reference = '', notes = '', terms = '', version } = input
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1) return { error: 'Pilih pelanggan.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  const termsText = text(terms, 1000)
  if (termsText === null) return { error: 'Syarat maks. 1.000 karakter.', field: 'terms' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const body = parseDocumentBody(input)
  if ('error' in body) return body
  return { ...body, number: numberText, contactId, date, reference: referenceText, notes: notesText, terms: termsText, ...(version === undefined ? {} : { version: version as number }) }
}

/** `{ allocations }`: the whole application of a credit note (an empty list takes it all back). */
export function parseCreditApplication(value: unknown): { allocations: AllocationInput[] } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const parsed = parseAllocations((value as Record<string, unknown>).allocations ?? [])
  return 'error' in parsed ? parsed : { allocations: parsed }
}

export function parseRefund(value: unknown): RefundInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { date, accountId, amount, reference = '' } = value as Record<string, unknown>
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof accountId !== 'number' || !Number.isSafeInteger(accountId) || accountId < 1) return { error: 'Pilih akun kas atau bank.', field: 'accountId' }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah pengembalian harus lebih dari nol.', field: 'amount' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  return { date, accountId, amount, reference: referenceText }
}

// ---- Write-offs ----

/** `accountId` null: the account chosen on the sales settings page. */
export type WriteOffInput = { date: string; accountId: number | null; amount: number; memo: string }

export function parseWriteOff(value: unknown): WriteOffInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { date, accountId = null, amount, memo = '' } = value as Record<string, unknown>
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (accountId !== null && (typeof accountId !== 'number' || !Number.isSafeInteger(accountId) || accountId < 1)) return { error: 'Akun tidak valid.', field: 'accountId' }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah yang dihapus harus lebih dari nol.', field: 'amount' }
  const memoText = text(memo, 200)
  if (memoText === null) return { error: 'Keterangan maks. 200 karakter.', field: 'memo' }
  return { date, accountId: accountId as number | null, amount, memo: memoText }
}

// ---- Public links ----

export type ShareKind = 'invoice' | 'estimate'
/** What the share endpoints answer: the token of the live link (null once sharing was stopped). The link is `/i/<token>` for an invoice, `/q/<token>` for an estimate. */
export type ShareState = { token: string | null }
export const SHARE_PATH: Record<ShareKind, string> = { invoice: '/i', estimate: '/q' }
/** What a token looks like: 32 random bytes in base64url. */
export const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/

/** A shared document as the public page shows it: only this document, the business, and the customer's address. */
export type PublicDocument = {
  profile: import('@/features/ledger/profile').BusinessProfile
  customer: { address: string; npwp: string; phone: string }
  /** The base currency's decimals, for formatting amounts. */
  decimals: number
} & ({ kind: 'invoice'; invoice: Invoice } | { kind: 'estimate'; estimate: Estimate })

// ---- Receivables reports (F3 S9) ----

/** The age of what is owed, by due date, as of a date: not yet due, then days past due. */
export const AGING_BUCKETS = ['current', 'd30', 'd60', 'd90', 'over90'] as const
export type AgingBucket = typeof AGING_BUCKETS[number]
export const AGING_LABELS: Record<AgingBucket, string> = { current: 'Belum jatuh tempo', d30: '1–30 hari', d60: '31–60 hari', d90: '61–90 hari', over90: 'Lebih dari 90 hari' }

/** The bucket of an amount due on `dueDate`, seen from `asOf`. Due today is not yet late. */
export function agingBucket(dueDate: string, asOf: string): AgingBucket {
  const late = Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000)
  return late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'over90'
}

/**
 * One thing a customer owes or is owed at the date: an invoice's open balance, the opening balance still open (due
 * date null, always in over90), or credit not yet applied (a payment's `unapplied`, a credit note's balance), which
 * is negative and in the `credit` column.
 */
export type AgingLine = {
  kind: 'invoice' | 'opening' | 'payment' | 'credit_note'
  /** The document's id (null for the opening balance). */
  id: number | null
  number: string
  date: string
  due_date: string | null
  bucket: AgingBucket | 'credit'
  amount: number
}
export type AgingAmounts = Record<AgingBucket | 'credit', number>
export type AgingCustomer = { contact_id: number; name: string; amounts: AgingAmounts; total: number; lines: AgingLine[] }
/** Umur piutang as of `date`. `total` equals the receivable account's balance, and each customer's total their balance (AC-F3-05). */
export type ArAging = { date: string; customers: AgingCustomer[]; amounts: AgingAmounts; total: number }

/** Ringkasan saldo pelanggan: each customer's receivable before the period, its debits and credits, and what is left. */
export type CustomerBalances = {
  from: string
  to: string
  rows: { contact_id: number; name: string; opening: number; debit: number; credit: number; closing: number }[]
}

export type StatementLine = { date: string; source_type: string; source_id: number; number: string | null; memo: string; debit: number; credit: number; balance: number }
/** The customer's receivable over a period: every entry on it, with a running balance, and what is still open at the end. */
export type CustomerStatement = {
  from: string
  to: string
  customer: { id: number; name: string; address: string; phone: string; npwp: string }
  opening: number
  lines: StatementLine[]
  debit: number
  credit: number
  closing: number
  /** What makes up the closing balance (null when the customer owes nothing and has no credit). */
  open: AgingCustomer | null
}

// ---- Home and palette (F3 S10) ----

/** What the home page shows of the receivables: today's totals and the invoices most overdue. */
export type ReceivablesHome = {
  today: string
  /** What customers owe today (the aging's total: unapplied credit is subtracted). */
  total: number
  openCount: number
  openBalance: number
  overdueCount: number
  overdueBalance: number
  /** The oldest overdue invoices, a few. */
  overdue: { id: number; number: string; contact_name: string; due_date: string; balance: number }[]
}

export type SalesHitKind = 'invoice' | 'estimate' | 'receipt' | 'payment' | 'credit_note'
/** A sales document the command palette found. */
export type SalesHit = { kind: SalesHitKind; id: number; label: string; description: string }
