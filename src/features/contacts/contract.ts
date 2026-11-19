// Shared by client and server: no React, Hono, or database imports.
import { IMPORT_MAX_ROWS, type FieldError } from '@/features/ledger/contract'

export type ContactKind = 'customer' | 'vendor'
export const CONTACT_KINDS: Record<ContactKind, { label: string; plural: string }> = {
  customer: { label: 'Pelanggan', plural: 'Pelanggan' },
  vendor: { label: 'Pemasok', plural: 'Pemasok' },
}

/** One row of the contacts list. `balance` is what the contact owes us (customer) or what we owe it (vendor), base currency. */
export type ContactSummary = {
  id: number
  kind: ContactKind
  display_name: string
  company_name: string
  phone: string
  email: string
  active: boolean
  balance: number
  /** The part of `balance` on invoices (customer) or bills (vendor) past their due date, still open today. */
  overdue: number
}

export type Contact = ContactSummary & {
  person_name: string
  whatsapp: string
  npwp: string
  billing_address: string
  shipping_address: string
  payment_terms_days: number
  currency_code: string | null
  credit_limit: number | null
  notes: string
  /** The same business as the other kind (a customer that is also a vendor). */
  pair_id: number | null
  pair_name: string | null
  /** Journal lines and entries that mention the contact: above 0, the contact can only be deactivated. */
  used: number
  /** Date of the latest entry that mentions the contact. */
  last_activity: string | null
  /** What the contact owed (customer) or was owed (vendor) when the books started, from the opening balance journal. */
  opening_balance: number
  version: number
  created_at: string
  updated_at: string
}

export type ContactInput = {
  kind: ContactKind
  displayName: string
  companyName: string
  personName: string
  email: string
  phone: string
  whatsapp: string
  /** Digits only. */
  npwp: string
  billingAddress: string
  shippingAddress: string
  paymentTermsDays: number
  currencyCode: string | null
  creditLimit: number | null
  notes: string
  pairId: number | null
  /** The opening balance on the contact's receivable (customer) or payable (vendor) account, in the base currency's minor unit; null leaves it as it is. */
  openingBalance?: number | null
}
export type ContactUpdate = ContactInput & { version: number }

export type ContactHit = { id: number; kind: ContactKind; label: string; description: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+?[\d\s\-()]{6,25}$/

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** Validates a contact form. Uniqueness, the currency, and the pair are checked on the server. */
export function parseContact(value: unknown): ContactInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const v = value as Record<string, unknown>
  const text = (key: string) => (typeof v[key] === 'string' ? (v[key] as string).trim() : v[key] === undefined || v[key] === null ? '' : null)
  const kind = v.kind
  if (kind !== 'customer' && kind !== 'vendor') return { error: 'Pilih jenis kontak.', field: 'kind' }
  const displayName = text('displayName')
  if (displayName === null || displayName.length < 1 || displayName.length > 120) return { error: 'Nama tampilan wajib, maks. 120 karakter.', field: 'displayName' }
  const limits: [string, number, string][] = [
    ['companyName', 120, 'Nama perusahaan maks. 120 karakter.'], ['personName', 120, 'Nama kontak maks. 120 karakter.'],
    ['billingAddress', 500, 'Alamat penagihan maks. 500 karakter.'], ['shippingAddress', 500, 'Alamat pengiriman maks. 500 karakter.'],
    ['notes', 1000, 'Catatan maks. 1000 karakter.'],
  ]
  for (const [key, max, message] of limits) {
    const s = text(key)
    if (s === null || s.length > max) return { error: message, field: key }
  }
  const email = text('email')
  if (email === null || (email !== '' && (email.length > 120 || !EMAIL.test(email)))) return { error: 'Format email tidak valid.', field: 'email' }
  const phone = text('phone')
  if (phone === null || (phone !== '' && (!PHONE.test(phone) || phone.replace(/\D/g, '').length < 6))) return { error: 'Nomor telepon tidak valid.', field: 'phone' }
  const whatsapp = text('whatsapp')
  if (whatsapp === null || (whatsapp !== '' && (!PHONE.test(whatsapp) || whatsapp.replace(/\D/g, '').length < 6))) return { error: 'Nomor WhatsApp tidak valid.', field: 'whatsapp' }
  const npwpText = text('npwp')
  const npwp = npwpText === null ? null : npwpText.replace(/[.\-\s]/g, '')
  if (npwp === null || (npwp !== '' && !/^\d{15,16}$/.test(npwp))) return { error: 'NPWP harus 15 atau 16 angka.', field: 'npwp' }
  const terms = v.paymentTermsDays ?? 0
  if (typeof terms !== 'number' || !Number.isInteger(terms) || terms < 0 || terms > 365) return { error: 'Termin pembayaran 0–365 hari.', field: 'paymentTermsDays' }
  const currency = v.currencyCode ?? null
  if (currency !== null && (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))) return { error: 'Mata uang tidak valid.', field: 'currencyCode' }
  const limit = v.creditLimit ?? null
  if (limit !== null && (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0)) return { error: 'Batas kredit tidak valid.', field: 'creditLimit' }
  const pairId = v.pairId ?? null
  if (pairId !== null && !positiveId(pairId)) return { error: 'Kontak pasangan tidak valid.', field: 'pairId' }
  const opening = v.openingBalance ?? null
  if (opening !== null && (typeof opening !== 'number' || !Number.isSafeInteger(opening) || opening < 0)) return { error: 'Saldo awal tidak valid.', field: 'openingBalance' }
  return {
    kind, displayName, companyName: text('companyName')!, personName: text('personName')!, email, phone, whatsapp, npwp,
    billingAddress: text('billingAddress')!, shippingAddress: text('shippingAddress')!, paymentTermsDays: terms,
    currencyCode: currency as string | null, creditLimit: limit as number | null, notes: text('notes')!, pairId: pairId as number | null, openingBalance: opening as number | null,
  }
}

export function parseContactUpdate(value: unknown): ContactUpdate | FieldError {
  const input = parseContact(value)
  if ('error' in input) return input
  const { version } = value as Record<string, unknown>
  if (!positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  return { ...input, version: version as number }
}

/** One entry that mentions a contact: its date, source, account, and amounts (base currency). */
export type ContactEntry = {
  id: number
  date: string
  source_type: string
  source_id: number
  memo: string
  account_code: string
  account_name: string
  debit: number
  credit: number
}
/** The latest entries of a contact (newest first) and how many there are in all. */
export type ContactEntries = { items: ContactEntry[]; total: number }

/** One pasted contact: every cell as text. */
export type ContactImportRecord = { name: string; company: string; email: string; phone: string; npwp: string; address: string; terms: string; opening: string }

/** `{ kind, records: [...] }` of a contacts import: at most 1000 rows of text cells. */
export function parseContactImport(value: unknown): { kind: ContactKind; records: ContactImportRecord[] } | FieldError {
  const { kind, records } = (value && typeof value === 'object' ? value : {}) as { kind?: unknown; records?: unknown }
  if (kind !== 'customer' && kind !== 'vendor') return { error: 'Pilih jenis kontak.', field: 'kind' }
  if (!Array.isArray(records) || records.length === 0) return { error: 'Tidak ada baris untuk diimpor.' }
  if (records.length > IMPORT_MAX_ROWS) return { error: `Paling banyak ${IMPORT_MAX_ROWS} baris sekali impor.` }
  const text = (cell: unknown) => typeof cell === 'string' ? cell : cell === undefined || cell === null ? '' : String(cell)
  const rows: ContactImportRecord[] = []
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return { error: 'Data tidak valid.' }
    const r = record as Record<string, unknown>
    rows.push({ name: text(r.name), company: text(r.company), email: text(r.email), phone: text(r.phone), npwp: text(r.npwp), address: text(r.address), terms: text(r.terms), opening: text(r.opening) })
  }
  return { kind, records: rows }
}
