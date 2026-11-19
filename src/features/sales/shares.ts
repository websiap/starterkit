// Public links to invoices and estimates (S8): an unguessable token per document, a read of the shared document for
// the public page, and the marks that sharing leaves. Runs inside the Db Durable Object.
import { businessProfile } from '@/features/ledger/profile-server'
import { LedgerError } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import { SHARE_TOKEN, type PublicDocument, type ShareKind, type ShareState } from './contract'
import { getEstimate } from './estimates'
import { getInvoice } from './invoices'

const TABLE: Record<ShareKind, string> = { invoice: 'invoices', estimate: 'estimates' }
const NOUN: Record<ShareKind, string> = { invoice: 'Faktur', estimate: 'Penawaran' }

/** 32 random bytes as base64url (43 characters). */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Manages a document's public link. `get` returns the live token, making one first when there is none; `renew`
 * replaces it, so the old link stops working; `stop` removes it. Making a link marks the document as sent (an invoice's
 * `sent_at`; an estimate that was a draft becomes `sent`). A draft invoice cannot be shared. Throws LedgerError.
 */
export function shareDocument(sql: SqlStorage, kind: ShareKind, id: number, mode: 'get' | 'renew' | 'stop'): ShareState {
  const table = TABLE[kind]
  const row = sql.exec<{ share_token: string | null; status: string }>(`SELECT share_token, status FROM ${table} WHERE id = ?`, id).toArray()[0]
  if (!row) throw new LedgerError(`${NOUN[kind]} tidak ditemukan.`, undefined, 404)
  if (mode === 'stop') {
    sql.exec(`UPDATE ${table} SET share_token = NULL WHERE id = ?`, id)
    return { token: null }
  }
  if (kind === 'invoice' && row.status === 'draft') throw new LedgerError('Faktur draf belum bisa dibagikan. Simpan fakturnya dulu.', undefined, 409)
  const token = mode === 'get' && row.share_token ? row.share_token : newToken()
  sql.exec(`UPDATE ${table} SET share_token = ? WHERE id = ?`, token, id)
  if (kind === 'invoice') sql.exec("UPDATE invoices SET sent_at = coalesce(sent_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id = ?", id)
  else sql.exec("UPDATE estimates SET sent_at = coalesce(sent_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END, version = version + (status = 'draft') WHERE id = ?", id)
  return { token }
}

/**
 * The document behind a token for the public page, or null (no such token, a revoked one, a draft invoice). Only the
 * document, the business profile, and the customer's address come out. Opening it marks `viewed_at`, at most once a minute.
 */
export function publicDocument(sql: SqlStorage, kind: ShareKind, token: string): PublicDocument | null {
  if (!SHARE_TOKEN.test(token)) return null
  const table = TABLE[kind]
  const row = sql.exec<{ id: number; contact_id: number; status: string }>(`SELECT id, contact_id, status FROM ${table} WHERE share_token = ?`, token).toArray()[0]
  if (!row || (kind === 'invoice' && row.status === 'draft')) return null
  sql.exec(`UPDATE ${table} SET viewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND (viewed_at IS NULL OR viewed_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 minute'))`, row.id)
  const contact = sql.exec<{ billing_address: string; npwp: string; phone: string }>('SELECT billing_address, npwp, phone FROM contacts WHERE id = ?', row.contact_id).one()
  const books = getBooks(sql)
  const decimals = books ? sql.exec<{ precision: number }>('SELECT precision FROM currencies WHERE code = ?', books.base_currency).one().precision : 0
  const common = { profile: businessProfile(sql), customer: { address: contact.billing_address, npwp: contact.npwp, phone: contact.phone }, decimals }
  if (kind === 'invoice') return { ...common, kind, invoice: getInvoice(sql, row.id)! }
  return { ...common, kind, estimate: getEstimate(sql, row.id)! }
}
