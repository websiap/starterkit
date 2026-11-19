// Shapes and validation shared by the purchases plugin's server, routes, and pages. Pure.
import { isDate, type FieldError } from '@/features/ledger/contract'
import { parseDocumentBody, type DiscountKind, type DocumentBody, type DocumentLine, type DocumentTotalsBlock } from '@/features/ledger/documents'
export type { DocumentLine, DocumentTotalsBlock } from '@/features/ledger/documents'

/** The account a bill's document discount posts to. A null id means "not chosen": the fallback is used. */
export type PurchasesAccounts = {
  discountAccountId: number | null
  /** The template account (`5-10100`) used while nothing is chosen, or null when there is none to use. */
  discountFallbackId: number | null
}
export type PurchasesAccountsInput = { discountAccountId: number | null }

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function parsePurchasesAccounts(value: unknown): PurchasesAccountsInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { discountAccountId } = value as Record<string, unknown>
  if (discountAccountId !== null && !positiveId(discountAccountId)) return { error: 'Akun diskon tidak valid.', field: 'discountAccountId' }
  return { discountAccountId: discountAccountId as number | null }
}

// ---- Bills ----

/** `draft` has no entries. The others follow what has been paid and credited against the total. */
export type BillStatus = 'draft' | 'unpaid' | 'partial' | 'paid'

export type BillSummary = {
  id: number
  number: string
  contact_id: number
  contact_name: string
  /** The vendor's own invoice number. */
  vendor_reference: string
  date: string
  due_date: string
  total: number
  /** `total - paid - credited`, never below zero. */
  balance: number
  status: BillStatus
  /** Unpaid or partly paid, and past the due date today. */
  overdue: boolean
}

/** What the bill list's tabs and header show, over every bill (not just the filtered page). Balances in the base currency. */
export type BillCounts = { all: number; draft: number; open: number; overdue: number; paid: number; openBalance: number; overdueBalance: number }

/** A payment made that was allocated to a bill. */
export type BillPayment = { payment_id: number; number: string; date: string; amount: number }
/** A vendor credit that was applied to a bill. */
export type BillCredit = { vendor_credit_id: number; number: string; date: string; amount: number }

export type Bill = BillSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  prices_include_tax: boolean
  discount_kind: DiscountKind
  discount_value: number
  subtotal: number
  discount_total: number
  adjustment: number
  tax_total: number
  paid_total: number
  credited_total: number
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: DocumentLine[]
  /** The payments made allocated to it, newest first. */
  payments: BillPayment[]
  credits: BillCredit[]
  /** The totals block: tax per rate and the amounts around it, computed from the lines as saved. */
  totals: DocumentTotalsBlock
}

/** What the bill form sends. `posted` writes entries; `draft` does not. */
export type BillInput = DocumentBody & {
  number: string
  contactId: number
  date: string
  /** Empty: the date plus the vendor's payment terms. */
  dueDate: string | null
  vendorReference: string
  notes: string
  status: 'draft' | 'posted'
  /** The user has seen that the vendor's invoice number is already on another bill and wants this one anyway. */
  confirmDuplicate?: boolean
  version?: number
}

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value) ? value.trim() : null)

/** Validates a bill form's shape. Existence of the vendor, accounts, items, and tax rates, the totals, and dates are checked on the server. */
export function parseBill(value: unknown): BillInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const input = value as Record<string, unknown>
  const { number = '', contactId, date, dueDate = null, vendorReference = '', notes = '', status, version, confirmDuplicate } = input
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1) return { error: 'Pilih pemasok.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (dueDate !== null && dueDate !== '' && !isDate(dueDate)) return { error: 'Tanggal jatuh tempo tidak valid.', field: 'dueDate' }
  const referenceText = text(vendorReference, 100)
  if (referenceText === null) return { error: 'Nomor faktur pemasok maks. 100 karakter.', field: 'vendorReference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  if (status !== 'draft' && status !== 'posted') return { error: 'Status tidak valid.', field: 'status' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  if (confirmDuplicate !== undefined && typeof confirmDuplicate !== 'boolean') return { error: 'Data tidak valid.', field: 'confirmDuplicate' }
  const body = parseDocumentBody(input)
  if ('error' in body) return body
  return { ...body, number: numberText, contactId, date, dueDate: dueDate || null, vendorReference: referenceText, notes: notesText, status, ...(confirmDuplicate === undefined ? {} : { confirmDuplicate }), ...(version === undefined ? {} : { version: version as number }) }
}
