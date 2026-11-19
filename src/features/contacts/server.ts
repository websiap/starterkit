// Runs inside the Db Durable Object. Customers and vendors of the shared books.
import type { ListPage } from '@/features/list/contract'
import type { ImportIssue, Refusal } from '@/features/ledger/contract'
import { parseNumber } from '@/ui/number'
import { LedgerError } from '@/features/ledger/posting'
import { getBooks, openingBalances, saveOpeningBalances } from '@/features/ledger/server'
import { todayIn } from '@/ui/period'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { parseContact, type Contact, type ContactEntries, type ContactEntry, type ContactHit, type ContactImportRecord, type ContactInput, type ContactKind, type ContactSummary, type ContactUpdate } from './contract'

type ContactRow = Omit<Contact, 'active' | 'pair_name'> & { active: number; pair_name: string | null }

// What the contact owes (customer, receivable accounts) or is owed (vendor, payable accounts), from the entries.
const balanceOf = (where = '1') => `coalesce((SELECT sum(CASE c.kind WHEN 'customer' THEN e.debit - e.credit ELSE e.credit - e.debit END)
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE e.contact_id = c.id AND ${where} AND a.type = CASE c.kind WHEN 'customer' THEN 'accounts-receivable' ELSE 'accounts-payable' END), 0)`
const BALANCE = balanceOf()

// Documents that mention a contact make it "used". Later plugins (sales, purchases) add their tables here.
const USED = `((SELECT count(*) FROM ledger_entries e WHERE e.contact_id = c.id) + (SELECT count(*) FROM journal_lines l WHERE l.contact_id = c.id) + (SELECT count(*) FROM invoices v WHERE v.contact_id = c.id) + (SELECT count(*) FROM payments_received r WHERE r.contact_id = c.id) + (SELECT count(*) FROM estimates q WHERE q.contact_id = c.id) + (SELECT count(*) FROM sales_receipts k WHERE k.contact_id = c.id) + (SELECT count(*) FROM credit_notes n WHERE n.contact_id = c.id) + (SELECT count(*) FROM bills bl WHERE bl.contact_id = c.id) + (SELECT count(*) FROM payments_made pm WHERE pm.contact_id = c.id) + (SELECT count(*) FROM vendor_credits vc WHERE vc.contact_id = c.id) + (SELECT count(*) FROM expenses ex WHERE ex.contact_id = c.id) + (SELECT count(*) FROM bank_transactions bt WHERE bt.contact_id = c.id) + (SELECT count(*) FROM bank_rules br WHERE br.contact_id = c.id))`

// What a customer owes us on invoices, or we owe a vendor on bills, past their due date (open ones only). `today` is a date from todayIn, never user text.
const overdueOf = (today: string) => `coalesce(CASE c.kind
    WHEN 'customer' THEN (SELECT sum(i.total - i.paid_total - i.credited_total - i.written_off_total) FROM invoices i WHERE i.contact_id = c.id AND i.status IN ('unpaid', 'partial') AND i.due_date < '${today}')
    ELSE (SELECT sum(b.total - b.paid_total - b.credited_total) FROM bills b WHERE b.contact_id = c.id AND b.status IN ('unpaid', 'partial') AND b.due_date < '${today}') END, 0)`
const todayOf = (sql: SqlStorage) => { const books = getBooks(sql); return books ? todayIn(books.timezone) : '0000-00-00' }

const summary = (today: string) => `SELECT c.id, c.kind, c.display_name, c.company_name, c.phone, c.email, c.active, ${BALANCE} AS balance, ${overdueOf(today)} AS overdue FROM contacts c`
const full = (today: string) => `SELECT c.id, c.kind, c.display_name, c.company_name, c.person_name, c.phone, c.whatsapp, c.email, c.npwp, c.billing_address, c.shipping_address,
    c.payment_terms_days, c.currency_code, c.credit_limit, c.notes, c.active, c.pair_id, p.display_name AS pair_name, c.version, c.created_at, c.updated_at,
    ${BALANCE} AS balance, ${overdueOf(today)} AS overdue, ${balanceOf("e.source_type = 'opening'")} AS opening_balance, ${USED} AS used,
    (SELECT max(e.date) FROM ledger_entries e WHERE e.contact_id = c.id) AS last_activity
  FROM contacts c LEFT JOIN contacts p ON p.id = c.pair_id`

const toContact = (row: ContactRow): Contact => ({ ...row, active: row.active === 1 })
const missing: Refusal = { error: 'Kontak tidak ditemukan.', status: 404 }

const CONTACT_LIST: ListSpec = {
  search: "display_name || ' ' || company_name || ' ' || phone || ' ' || email",
  sort: { name: 'display_name COLLATE NOCASE', balance: 'balance', overdue: 'overdue' },
  defaultSort: 'name',
  facets: {
    kind: { column: 'kind', values: { customer: 'customer', vendor: 'vendor' } },
    status: { column: 'active', values: { active: 1, inactive: 0 } },
  },
}

/** Contacts, one page: `?q=&kind=&status=&sort=&page=&size=`. `kind` fixes the kind (the customers and vendors pages). */
export function listContacts(sql: SqlStorage, search: string, kind: ContactKind | null = null): ListPage<ContactSummary> {
  const page = listPage<Omit<ContactSummary, 'active'> & { active: number }>(sql, `(${summary(todayOf(sql))})`, '*', CONTACT_LIST, parseListQuery(new URLSearchParams(search), CONTACT_LIST),
    kind ? { where: 'kind = ?', params: [kind] } : undefined)
  return { total: page.total, items: page.items.map((row) => ({ ...row, active: row.active === 1 })) }
}

export function getContact(sql: SqlStorage, id: number): Contact | null {
  const row = sql.exec<ContactRow>(`${full(todayOf(sql))} WHERE c.id = ?`, id).toArray()[0]
  return row ? toContact(row) : null
}

function contactRefusal(sql: SqlStorage, input: ContactInput, existing: Contact | null): Refusal | null {
  if (existing && existing.kind !== input.kind) return { error: 'Jenis kontak tidak bisa diubah.', field: 'kind', status: 400 }
  const taken = sql.exec('SELECT 1 FROM contacts WHERE kind = ? AND display_name = ? COLLATE NOCASE AND id IS NOT ?', input.kind, input.displayName, existing?.id ?? null).toArray()
  if (taken.length) return { error: 'Nama tampilan sudah dipakai kontak lain.', field: 'displayName', status: 409 }
  if (input.currencyCode && !sql.exec('SELECT 1 FROM currencies WHERE code = ?', input.currencyCode).toArray().length) return { error: 'Mata uang tidak dikenal.', field: 'currencyCode', status: 400 }
  if (input.pairId !== null) {
    const pair = sql.exec<{ kind: string; pair_id: number | null }>('SELECT kind, pair_id FROM contacts WHERE id = ?', input.pairId).toArray()[0]
    if (!pair) return { error: 'Kontak pasangan tidak ditemukan.', field: 'pairId', status: 400 }
    if (pair.kind === input.kind) return { error: 'Pasangan harus berjenis lain (pelanggan dengan pemasok).', field: 'pairId', status: 400 }
    if (pair.pair_id !== null && pair.pair_id !== (existing?.id ?? null)) return { error: 'Kontak itu sudah berpasangan dengan kontak lain.', field: 'pairId', status: 409 }
  }
  return null
}

/** Links `id` and `pairId` both ways (or unlinks), releasing the partners they had before. */
function setPair(sql: SqlStorage, id: number, pairId: number | null) {
  sql.exec('UPDATE contacts SET pair_id = NULL WHERE pair_id = ? AND id IS NOT ?', id, pairId)
  sql.exec('UPDATE contacts SET pair_id = ? WHERE id = ?', pairId, id)
  if (pairId !== null) sql.exec('UPDATE contacts SET pair_id = ? WHERE id = ?', id, pairId)
}

const COLUMNS = `display_name, company_name, person_name, email, phone, whatsapp, npwp, billing_address, shipping_address, payment_terms_days, currency_code, credit_limit, notes`
const values = (input: ContactInput) => [input.displayName, input.companyName, input.personName, input.email, input.phone, input.whatsapp, input.npwp,
  input.billingAddress, input.shippingAddress, input.paymentTermsDays, input.currencyCode, input.creditLimit, input.notes]

export function createContact(sql: SqlStorage, input: ContactInput): { contact: Contact } | Refusal {
  const refusal = contactRefusal(sql, input, null)
  if (refusal) return refusal
  const { id } = sql.exec<{ id: number }>(`INSERT INTO contacts (kind, ${COLUMNS}) VALUES (?, ${values(input).map(() => '?').join(', ')}) RETURNING id`, input.kind, ...values(input)).one()
  setPair(sql, id, input.pairId)
  return { contact: getContact(sql, id)! }
}

/**
 * Sets the opening balance of contacts: each one's line on the opening balance journal (the system receivable account
 * for a customer, payable for a vendor) is replaced, or removed for an amount of 0. Throws LedgerError (field
 * `openingBalance`); run it inside `posting(...)`.
 */
export function setOpeningBalances(sql: SqlStorage, userId: number, changes: readonly { contactId: number; kind: ContactKind; amount: number }[]): void {
  if (changes.length === 0) return
  try {
    const opening = openingBalances(sql)
    if (!opening) throw new LedgerError('Pembukuan belum disiapkan.', undefined, 409)
    const ids = new Set(changes.map((change) => change.contactId))
    const lines = opening.lines.filter((line) => line.contactId === null || !ids.has(line.contactId))
    for (const change of changes) {
      if (change.amount === 0) continue
      const key = change.kind === 'customer' ? 'receivable' : 'payable'
      const account = sql.exec<{ id: number }>('SELECT id FROM accounts WHERE system_key = ?', key).toArray()[0]
      if (!account) throw new LedgerError('Akun piutang atau hutang usaha tidak ditemukan.')
      lines.push({ accountId: account.id, contactId: change.contactId, debit: change.kind === 'customer' ? change.amount : 0, credit: change.kind === 'customer' ? 0 : change.amount })
    }
    saveOpeningBalances(sql, userId, { version: opening.version, lines })
  } catch (error) {
    if (error instanceof LedgerError) throw new LedgerError(error.message, 'openingBalance', error.status)
    throw error
  }
}

/** Creates a contact and, when the form has an opening balance, posts it. Run inside `posting(...)`: a refusal of the balance undoes the contact. */
export function createContactWithOpening(sql: SqlStorage, userId: number, input: ContactInput): { contact: Contact } | Refusal {
  const result = createContact(sql, input)
  if ('error' in result || !input.openingBalance) return result
  setOpeningBalances(sql, userId, [{ contactId: result.contact.id, kind: result.contact.kind, amount: input.openingBalance }])
  return { contact: getContact(sql, result.contact.id)! }
}

/** Saves a contact and, when the form's opening balance differs from the stored one, posts it. Run inside `posting(...)`. */
export function updateContactWithOpening(sql: SqlStorage, userId: number, id: number, input: ContactUpdate): { contact: Contact } | Refusal {
  const result = updateContact(sql, id, input)
  if ('error' in result || input.openingBalance === null || input.openingBalance === undefined || input.openingBalance === result.contact.opening_balance) return result
  setOpeningBalances(sql, userId, [{ contactId: id, kind: result.contact.kind, amount: input.openingBalance }])
  return { contact: getContact(sql, id)! }
}

/** Saves a contact form. A stale `version` (someone else saved first) answers 409; the kind cannot change. */
export function updateContact(sql: SqlStorage, id: number, input: ContactUpdate): { contact: Contact } | Refusal {
  const existing = getContact(sql, id)
  if (!existing) return missing
  if (existing.version !== input.version) return { error: 'Kontak ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', status: 409 }
  const refusal = contactRefusal(sql, input, existing)
  if (refusal) return refusal
  sql.exec(`UPDATE contacts SET ${COLUMNS.split(', ').map((column) => `${column} = ?`).join(', ')}, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, ...values(input), id)
  if (existing.pair_id !== input.pairId) setPair(sql, id, input.pairId)
  return { contact: getContact(sql, id)! }
}

/** Activates or deactivates a contact. Deactivating one with a balance other than zero is refused with `confirm: true` until confirmed. */
export function setContactActive(sql: SqlStorage, id: number, active: boolean, confirmed: boolean): { contact: Contact } | Refusal {
  const contact = getContact(sql, id)
  if (!contact) return missing
  if (!active && contact.balance !== 0 && !confirmed) return { error: 'Kontak ini masih punya saldo. Tetap nonaktifkan?', status: 409, confirm: true }
  sql.exec(`UPDATE contacts SET active = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, active ? 1 : 0, id)
  return { contact: getContact(sql, id)! }
}

/** Deletes a contact no journal or document mentions; a used one can only be deactivated. */
export function deleteContact(sql: SqlStorage, id: number): { deleted: true } | Refusal {
  const contact = getContact(sql, id)
  if (!contact) return missing
  if (contact.used > 0) return { error: 'Kontak yang sudah punya transaksi tidak bisa dihapus. Nonaktifkan saja.', status: 400 }
  sql.exec('UPDATE contacts SET pair_id = NULL WHERE pair_id = ?', id)
  sql.exec('DELETE FROM contacts WHERE id = ?', id)
  return { deleted: true }
}

/** Contacts by name, company, phone, or email for pickers and the command palette: active ones first. */
export function searchContacts(sql: SqlStorage, query: string, kind: string | null = null): ContactHit[] {
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  return sql.exec<{ id: number; kind: 'customer' | 'vendor'; display_name: string; company_name: string; phone: string; active: number }>(
    `SELECT id, kind, display_name, company_name, phone, active FROM contacts
     WHERE (display_name LIKE ?1 ESCAPE '\\' OR company_name LIKE ?1 ESCAPE '\\' OR phone LIKE ?1 ESCAPE '\\' OR email LIKE ?1 ESCAPE '\\') AND (?2 IS NULL OR kind = ?2)
     ORDER BY active DESC, display_name COLLATE NOCASE LIMIT 8`, like, kind).toArray()
    .map((row) => ({ id: row.id, kind: row.kind, label: row.display_name, description: [row.kind === 'customer' ? 'Pelanggan' : 'Pemasok', row.company_name, row.phone, row.active ? '' : 'nonaktif'].filter(Boolean).join(' · ') }))
}

/** The newest entries that mention a contact (up to 100), with their account and source. */
export function contactEntries(sql: SqlStorage, id: number): ContactEntries | Refusal {
  if (!sql.exec('SELECT 1 FROM contacts WHERE id = ?', id).toArray().length) return missing
  const items = sql.exec<ContactEntry>(`SELECT e.id, e.date, e.source_type, e.source_id, e.memo, a.code AS account_code, a.name AS account_name, e.debit, e.credit
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE e.contact_id = ? ORDER BY e.date DESC, e.id DESC LIMIT 100`, id).toArray()
  const { total } = sql.exec<{ total: number }>('SELECT count(*) AS total FROM ledger_entries WHERE contact_id = ?', id).one()
  return { items, total }
}

// ---- Paste import ----

const IMPORT_FIELD: Record<string, string> = { displayName: 'name', companyName: 'company', email: 'email', phone: 'phone', npwp: 'npwp', billingAddress: 'address', paymentTermsDays: 'terms', openingBalance: 'opening' }

/**
 * Checks pasted contacts one by one with the form's own rules, and against the existing names of that kind and each
 * other (names compare ignoring case). Only new contacts. A blank terms cell is 0 days.
 */
function planContactsImport(sql: SqlStorage, kind: ContactKind, records: readonly ContactImportRecord[]): { issues: ImportIssue[]; inputs: ContactInput[] } {
  const books = sql.exec<{ precision: number; locked: number }>(`SELECT c.precision, coalesce(b.lock_date >= b.books_start_date, 0) AS locked
    FROM ledger_books b JOIN currencies c ON c.code = b.base_currency WHERE b.id = 1`).toArray()[0]
  const issues: ImportIssue[] = []
  const inputs: ContactInput[] = []
  const names = new Map(sql.exec<{ display_name: string }>('SELECT display_name FROM contacts WHERE kind = ?', kind).toArray().map((c) => [c.display_name.toLowerCase(), 0]))
  records.forEach((record, row) => {
    const terms = record.terms.trim()
    const days = terms === '' ? 0 : /^\d{1,3}$/.test(terms) ? Number(terms) : Number.NaN
    const openingText = record.opening.trim()
    const opening = openingText === '' ? { ok: true as const, value: null } : parseNumber(openingText, { decimals: books?.precision ?? 0 })
    if (!opening.ok) return void issues.push({ row, field: 'opening', message: opening.error })
    if (opening.value !== null && opening.value < 0) return void issues.push({ row, field: 'opening', message: 'Saldo awal tidak boleh negatif.' })
    if (opening.value && !books) return void issues.push({ row, field: 'opening', message: 'Pembukuan belum disiapkan.' })
    if (opening.value && books?.locked) return void issues.push({ row, field: 'opening', message: 'Tanggal mulai pembukuan sudah dikunci, saldo awal tidak bisa diubah.' })
    const parsed = parseContact({ kind, displayName: record.name, companyName: record.company, email: record.email, phone: record.phone, npwp: record.npwp, billingAddress: record.address, paymentTermsDays: days, openingBalance: opening.value })
    if ('error' in parsed) {
      issues.push({ row, field: (parsed.field && IMPORT_FIELD[parsed.field]) || undefined, message: parsed.error })
      return
    }
    const key = parsed.displayName.toLowerCase()
    if (names.has(key)) {
      const first = names.get(key)!
      issues.push({ row, field: 'name', message: first === 0 ? `${parsed.displayName} sudah ada di daftar.` : `${parsed.displayName} dobel dengan baris ${first} tempelan.` })
      return
    }
    names.set(key, row + 1)
    inputs.push(parsed)
  })
  return { issues, inputs }
}

export function previewContactsImport(sql: SqlStorage, kind: ContactKind, records: readonly ContactImportRecord[]): { issues: ImportIssue[] } {
  return { issues: planContactsImport(sql, kind, records).issues }
}

/**
 * Adds every pasted contact and their opening balances (one opening journal update for all), or none when any row has
 * an issue (400 with the issues). Run inside `posting(...)`.
 */
export function commitContactsImport(sql: SqlStorage, userId: number, kind: ContactKind, records: readonly ContactImportRecord[]): { created: number } | Refusal & { issues: ImportIssue[] } {
  const { issues, inputs } = planContactsImport(sql, kind, records)
  if (issues.length) return { error: 'Perbaiki baris yang ditandai, lalu impor lagi.', status: 400, issues }
  const openings: { contactId: number; kind: ContactKind; amount: number }[] = []
  for (const input of inputs) {
    const { id } = sql.exec<{ id: number }>(`INSERT INTO contacts (kind, ${COLUMNS}) VALUES (?, ${values(input).map(() => '?').join(', ')}) RETURNING id`, input.kind, ...values(input)).one()
    if (input.openingBalance) openings.push({ contactId: id, kind, amount: input.openingBalance })
  }
  setOpeningBalances(sql, userId, openings)
  return { created: inputs.length }
}
