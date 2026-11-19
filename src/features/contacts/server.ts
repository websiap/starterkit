// Runs inside the Db Durable Object. Customers and vendors of the shared books.
import type { ListPage } from '@/features/list/contract'
import type { ImportIssue, Refusal } from '@/features/ledger/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { parseContact, type Contact, type ContactEntries, type ContactEntry, type ContactHit, type ContactImportRecord, type ContactInput, type ContactKind, type ContactSummary, type ContactUpdate } from './contract'

type ContactRow = Omit<Contact, 'active' | 'pair_name'> & { active: number; pair_name: string | null }

// What the contact owes (customer, receivable accounts) or is owed (vendor, payable accounts), from the entries.
const BALANCE = `coalesce((SELECT sum(CASE c.kind WHEN 'customer' THEN e.debit - e.credit ELSE e.credit - e.debit END)
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE e.contact_id = c.id AND a.type = CASE c.kind WHEN 'customer' THEN 'accounts-receivable' ELSE 'accounts-payable' END), 0)`

// Documents that mention a contact make it "used". Later plugins (sales, purchases) add their tables here.
const USED = `((SELECT count(*) FROM ledger_entries e WHERE e.contact_id = c.id) + (SELECT count(*) FROM journal_lines l WHERE l.contact_id = c.id))`

const SUMMARY = `SELECT c.id, c.kind, c.display_name, c.company_name, c.phone, c.email, c.active, ${BALANCE} AS balance FROM contacts c`
const FULL = `SELECT c.id, c.kind, c.display_name, c.company_name, c.person_name, c.phone, c.whatsapp, c.email, c.npwp, c.billing_address, c.shipping_address,
    c.payment_terms_days, c.currency_code, c.credit_limit, c.notes, c.active, c.pair_id, p.display_name AS pair_name, c.version, c.created_at, c.updated_at,
    ${BALANCE} AS balance, ${USED} AS used,
    (SELECT max(e.date) FROM ledger_entries e WHERE e.contact_id = c.id) AS last_activity
  FROM contacts c LEFT JOIN contacts p ON p.id = c.pair_id`

const toContact = (row: ContactRow): Contact => ({ ...row, active: row.active === 1 })
const missing: Refusal = { error: 'Kontak tidak ditemukan.', status: 404 }

const CONTACT_LIST: ListSpec = {
  search: "display_name || ' ' || company_name || ' ' || phone || ' ' || email",
  sort: { name: 'display_name COLLATE NOCASE', balance: 'balance' },
  defaultSort: 'name',
  facets: {
    kind: { column: 'kind', values: { customer: 'customer', vendor: 'vendor' } },
    status: { column: 'active', values: { active: 1, inactive: 0 } },
  },
}

/** Contacts, one page: `?q=&kind=&status=&sort=&page=&size=`. `kind` fixes the kind (the customers and vendors pages). */
export function listContacts(sql: SqlStorage, search: string, kind: ContactKind | null = null): ListPage<ContactSummary> {
  const page = listPage<Omit<ContactSummary, 'active'> & { active: number }>(sql, `(${SUMMARY})`, '*', CONTACT_LIST, parseListQuery(new URLSearchParams(search), CONTACT_LIST),
    kind ? { where: 'kind = ?', params: [kind] } : undefined)
  return { total: page.total, items: page.items.map((row) => ({ ...row, active: row.active === 1 })) }
}

export function getContact(sql: SqlStorage, id: number): Contact | null {
  const row = sql.exec<ContactRow>(`${FULL} WHERE c.id = ?`, id).toArray()[0]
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

const IMPORT_FIELD: Record<string, string> = { displayName: 'name', companyName: 'company', email: 'email', phone: 'phone', npwp: 'npwp', billingAddress: 'address', paymentTermsDays: 'terms' }

/**
 * Checks pasted contacts one by one with the form's own rules, and against the existing names of that kind and each
 * other (names compare ignoring case). Only new contacts. A blank terms cell is 0 days.
 */
function planContactsImport(sql: SqlStorage, kind: ContactKind, records: readonly ContactImportRecord[]): { issues: ImportIssue[]; inputs: ContactInput[] } {
  const issues: ImportIssue[] = []
  const inputs: ContactInput[] = []
  const names = new Map(sql.exec<{ display_name: string }>('SELECT display_name FROM contacts WHERE kind = ?', kind).toArray().map((c) => [c.display_name.toLowerCase(), 0]))
  records.forEach((record, row) => {
    const terms = record.terms.trim()
    const days = terms === '' ? 0 : /^\d{1,3}$/.test(terms) ? Number(terms) : Number.NaN
    const parsed = parseContact({ kind, displayName: record.name, companyName: record.company, email: record.email, phone: record.phone, npwp: record.npwp, billingAddress: record.address, paymentTermsDays: days })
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

/** Adds every pasted contact, or none when any row has an issue (400 with the issues). */
export function commitContactsImport(storage: DurableObjectStorage, kind: ContactKind, records: readonly ContactImportRecord[]): { created: number } | Refusal & { issues: ImportIssue[] } {
  const sql = storage.sql
  const { issues, inputs } = planContactsImport(sql, kind, records)
  if (issues.length) return { error: 'Perbaiki baris yang ditandai, lalu impor lagi.', status: 400, issues }
  storage.transactionSync(() => {
    for (const input of inputs) sql.exec(`INSERT INTO contacts (kind, ${COLUMNS}) VALUES (?, ${values(input).map(() => '?').join(', ')})`, input.kind, ...values(input))
  })
  return { created: inputs.length }
}
