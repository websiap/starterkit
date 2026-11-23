// Shapes and validation shared by the purchases plugin's server, routes, and pages. Pure.
import type { AgingAmounts, AgingBucket } from '@/features/ledger/aging'
import { isDate, parseBankFee, type FieldError } from '@/features/ledger/contract'
import { DOCUMENT_MAX_LINES, parseDocumentBody, type DiscountKind, type DocumentBody, type DocumentLine, type DocumentTotalsBlock } from '@/features/ledger/documents'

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
  /** How many payments have money allocated to it (more than one is an installment plan). */
  payment_count: number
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

// ---- Payments made ----

/** One row of the payments made list. `unapplied` is what is left of the payment after its allocations: a credit we still have with the vendor. */
export type PaymentMadeSummary = {
  id: number
  number: string
  contact_id: number
  contact_name: string
  date: string
  payment_account_id: number
  payment_account_name: string
  reference: string
  amount: number
  unapplied: number
}

/** Where part of a payment went: a bill, or (`bill_id` null) the vendor's opening balance. */
export type PaymentMadeAllocation = { bill_id: number | null; bill_number: string | null; amount: number }

export type PaymentMade = PaymentMadeSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  /** What the bank charged on this payment (0 for none), and the expense account it went to. */
  fee: number
  fee_account_id: number | null
  fee_account_name: string | null
  allocations: PaymentMadeAllocation[]
}

export type PaymentMadeInput = {
  number: string
  contactId: number
  date: string
  paymentAccountId: number
  amount: number
  reference: string
  notes: string
  /** The bank's charge, 0 for none; `feeAccountId` is needed when there is one. */
  fee: number
  feeAccountId: number | null
  /** `billId` null is the vendor's opening balance. */
  allocations: { billId: number | null; amount: number }[]
  version?: number
}

/** What we owe a vendor that a payment can be allocated to: open bills, the opening balance, and credit already unapplied. */
export type OpenBills = {
  bills: { id: number; number: string; date: string; due_date: string; total: number; /** Left to pay now, plus what this payment already allocates to it. */ available: number; /** What this payment allocates to it now. */ allocated: number }[]
  /** The opening balance still open, plus what this payment already allocates to it. */
  opening: { available: number; allocated: number }
  /** Unapplied credit from other payments made to this vendor. */
  credit: number
}

const MAX_ALLOCATIONS = 500

export type BillAllocationInput = { billId: number | null; amount: number }

/** Validates a list of allocations: each to a bill (or, null, the vendor's opening balance) for an amount above zero. */
export function parseBillAllocations(value: unknown): BillAllocationInput[] | FieldError {
  if (!Array.isArray(value) || value.length > MAX_ALLOCATIONS) return { error: `Maks. ${MAX_ALLOCATIONS} alokasi.`, field: 'allocations' }
  const parsed: BillAllocationInput[] = []
  for (const [index, allocation] of value.entries()) {
    if (!allocation || typeof allocation !== 'object') return { error: 'Alokasi tidak valid.', field: `allocations.${index}` }
    const { billId = null, amount: part } = allocation as Record<string, unknown>
    if (billId !== null && (typeof billId !== 'number' || !Number.isSafeInteger(billId) || billId < 1)) return { error: 'Tagihan tidak valid.', field: `allocations.${index}.billId` }
    if (typeof part !== 'number' || !Number.isSafeInteger(part) || part < 1) return { error: 'Jumlah alokasi harus lebih dari nol.', field: `allocations.${index}.amount` }
    parsed.push({ billId: billId as number | null, amount: part })
  }
  return parsed
}

/** Validates a payment made form's shape. The vendor, accounts, bills, and the amounts against their balances are checked on the server. */
export function parsePaymentMade(value: unknown): PaymentMadeInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { number = '', contactId, date, paymentAccountId, amount, fee, feeAccountId, reference = '', notes = '', allocations = [], version } = value as Record<string, unknown>
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1) return { error: 'Pilih pemasok.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof paymentAccountId !== 'number' || !Number.isSafeInteger(paymentAccountId) || paymentAccountId < 1) return { error: 'Pilih rekening pembayaran.', field: 'paymentAccountId' }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah pembayaran harus lebih dari nol.', field: 'amount' }
  const bankFee = parseBankFee(fee, feeAccountId)
  if ('error' in bankFee) return bankFee
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const parsed = parseBillAllocations(allocations)
  if ('error' in parsed) return parsed
  return { number: numberText, contactId, date, paymentAccountId, amount, ...bankFee, reference: referenceText, notes: notesText, allocations: parsed, ...(version === undefined ? {} : { version: version as number }) }
}

// ---- Vendor credits ----

/** A vendor credit lowers what we owe a vendor. `balance` is what is left of it: `total - applied_total - refunded_total`. */
export type VendorCreditSummary = {
  id: number
  number: string
  contact_id: number
  contact_name: string
  date: string
  /** The vendor's own credit note number. */
  reference: string
  total: number
  applied_total: number
  refunded_total: number
  balance: number
}

/** Where part of a vendor credit was applied: a bill, or (`bill_id` null) the vendor's opening balance. */
export type VendorCreditAllocation = { bill_id: number | null; bill_number: string | null; amount: number; date: string }
/** Money the vendor paid back for a credit. */
export type VendorCreditRefund = { id: number; date: string; account_id: number; account_name: string; amount: number; reference: string }

export type VendorCredit = VendorCreditSummary & {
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
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: DocumentLine[]
  totals: DocumentTotalsBlock
  allocations: VendorCreditAllocation[]
  refunds: VendorCreditRefund[]
}

export type VendorCreditInput = DocumentBody & {
  number: string
  contactId: number
  date: string
  reference: string
  notes: string
  version?: number
}

/** What a vendor credit can still be applied to, with the most it can apply (`limit`: its total less what was refunded). */
export type CreditOpenBills = { bills: OpenBills['bills']; opening: OpenBills['opening']; limit: number }

export type VendorRefundInput = { date: string; accountId: number; amount: number; reference: string }

export function parseVendorCredit(value: unknown): VendorCreditInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const input = value as Record<string, unknown>
  const { number = '', contactId, date, reference = '', notes = '', version } = input
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1) return { error: 'Pilih pemasok.', field: 'contactId' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Nomor nota kredit pemasok maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const body = parseDocumentBody(input)
  if ('error' in body) return body
  return { ...body, number: numberText, contactId, date, reference: referenceText, notes: notesText, ...(version === undefined ? {} : { version: version as number }) }
}

/** `{ allocations }`: the whole application of a vendor credit (an empty list takes it all back). */
export function parseVendorCreditApplication(value: unknown): { allocations: BillAllocationInput[]; version?: number } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const version = (value as Record<string, unknown>).version
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  const parsed = parseBillAllocations((value as Record<string, unknown>).allocations ?? [])
  return 'error' in parsed ? parsed : { allocations: parsed, ...(version === undefined ? {} : { version: version as number }) }
}

export function parseVendorRefund(value: unknown): VendorRefundInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { date, accountId, amount, reference = '' } = value as Record<string, unknown>
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof accountId !== 'number' || !Number.isSafeInteger(accountId) || accountId < 1) return { error: 'Pilih akun kas atau bank.', field: 'accountId' }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah pengembalian harus lebih dari nol.', field: 'amount' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  return { date, accountId, amount, reference: referenceText }
}

// ---- Expenses ----

/** One row of the expenses list. An expense is paid at once from a cash or bank account; nothing is owed afterwards. */
export type ExpenseSummary = {
  id: number
  number: string
  /** The payee, when one is named (a vendor). */
  contact_id: number | null
  contact_name: string | null
  date: string
  payment_account_id: number
  payment_account_name: string
  reference: string
  total: number
}

export type Expense = ExpenseSummary & {
  currency_code: string
  exchange_rate: string
  notes: string
  prices_include_tax: boolean
  subtotal: number
  tax_total: number
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  /** The lines as saved: `amount` is what was typed (with the tax inside when prices include tax). */
  lines: DocumentLine[]
  totals: DocumentTotalsBlock
}

/** A line of the expense form: where it goes, what it was for, how much, and the tax on it. */
export type ExpenseLineInput = { accountId: number; description: string; amount: number; taxRateId: number | null }

export type ExpenseInput = {
  number: string
  date: string
  paymentAccountId: number
  contactId: number | null
  reference: string
  notes: string
  pricesIncludeTax: boolean
  lines: ExpenseLineInput[]
  version?: number
}

/** Validates an expense form's shape. The accounts, the payee, the tax rates, the totals, and the dates are checked on the server. */
export function parseExpense(value: unknown): ExpenseInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { number = '', date, paymentAccountId, contactId = null, reference = '', notes = '', pricesIncludeTax = false, lines, version } = value as Record<string, unknown>
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof paymentAccountId !== 'number' || !Number.isSafeInteger(paymentAccountId) || paymentAccountId < 1) return { error: 'Pilih rekening pembayaran.', field: 'paymentAccountId' }
  if (contactId !== null && (typeof contactId !== 'number' || !Number.isSafeInteger(contactId) || contactId < 1)) return { error: 'Penerima tidak valid.', field: 'contactId' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const notesText = text(notes, 1000)
  if (notesText === null) return { error: 'Catatan maks. 1.000 karakter.', field: 'notes' }
  if (typeof pricesIncludeTax !== 'boolean') return { error: 'Data tidak valid.', field: 'pricesIncludeTax' }
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)) return { error: 'Versi tidak valid.', field: 'version' }
  if (!Array.isArray(lines) || lines.length === 0) return { error: 'Isi minimal satu baris.', field: 'lines' }
  if (lines.length > DOCUMENT_MAX_LINES) return { error: `Maks. ${DOCUMENT_MAX_LINES} baris.`, field: 'lines' }
  const parsed: ExpenseLineInput[] = []
  for (const [index, line] of lines.entries()) {
    const at = `lines.${index}`
    if (!line || typeof line !== 'object') return { error: 'Baris tidak valid.', field: at }
    const { accountId, description = '', amount, taxRateId = null } = line as Record<string, unknown>
    if (typeof accountId !== 'number' || !Number.isSafeInteger(accountId) || accountId < 1) return { error: 'Pilih akun.', field: `${at}.accountId` }
    const descriptionText = text(description, 500)
    if (descriptionText === null) return { error: 'Uraian maks. 500 karakter.', field: `${at}.description` }
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah harus lebih dari nol.', field: `${at}.amount` }
    if (taxRateId !== null && (typeof taxRateId !== 'number' || !Number.isSafeInteger(taxRateId) || taxRateId < 1)) return { error: 'Tarif pajak tidak valid.', field: `${at}.taxRateId` }
    parsed.push({ accountId, description: descriptionText, amount, taxRateId: taxRateId as number | null })
  }
  return { number: numberText, date, paymentAccountId, contactId: contactId as number | null, reference: referenceText, notes: notesText, pricesIncludeTax, lines: parsed, ...(version === undefined ? {} : { version: version as number }) }
}

// ---- Payables reports (F4 S6) ----

/**
 * One thing we owe a vendor or are owed by it at the date: a bill's open balance, the opening balance still open (due
 * date null, always in over90), or credit we have with the vendor and have not used (a payment's `unapplied`, a vendor
 * credit's balance), which is negative and in the `credit` column.
 */
export type PayablesLine = {
  kind: 'bill' | 'opening' | 'payment' | 'vendor_credit'
  /** The document's id (null for the opening balance). */
  id: number | null
  number: string
  date: string
  due_date: string | null
  bucket: AgingBucket | 'credit'
  amount: number
}
export type AgingVendor = { contact_id: number; name: string; amounts: AgingAmounts; total: number; lines: PayablesLine[] }
/** Umur hutang as of `date`. `total` equals the payable account's balance, and each vendor's total their balance (AC-F4-01). */
export type ApAging = { date: string; vendors: AgingVendor[]; amounts: AgingAmounts; total: number }

/** Ringkasan saldo pemasok: each vendor's payable before the period, what grew and shrank it, and what is left. */
export type VendorBalances = {
  from: string
  to: string
  rows: { contact_id: number; name: string; opening: number; increase: number; decrease: number; closing: number }[]
}

/** An entry on a vendor's payable: `increase` is what we owe more (a bill), `decrease` what we owe less (a payment, a credit). */
export type VendorStatementLine = { date: string; source_type: string; source_id: number; number: string | null; memo: string; increase: number; decrease: number; balance: number }
/** The vendor's payable over a period: every entry on it, with a running balance, and what is still open at the end. */
export type VendorStatement = {
  from: string
  to: string
  vendor: { id: number; name: string; address: string; phone: string; npwp: string }
  opening: number
  lines: VendorStatementLine[]
  increase: number
  decrease: number
  closing: number
  /** What makes up the closing balance (null when we owe nothing and have no credit). */
  open: AgingVendor | null
}

// ---- Home and palette (F4 S7) ----

/** What the home page shows of the payables: today's totals and the bills most overdue. */
export type PayablesHome = {
  today: string
  /** What we owe vendors today (the aging's total: credit we have with vendors is subtracted). */
  total: number
  openCount: number
  openBalance: number
  overdueCount: number
  overdueBalance: number
  /** The oldest overdue bills, a few. */
  overdue: { id: number; number: string; contact_name: string; due_date: string; balance: number }[]
}

export type PurchasesHitKind = 'bill' | 'payment' | 'vendor_credit' | 'expense'
/** A purchase document the command palette found. */
export type PurchasesHit = { kind: PurchasesHitKind; id: number; label: string; description: string }
