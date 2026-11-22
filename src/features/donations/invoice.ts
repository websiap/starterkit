// The private invoice (docs/donations/DESIGN.md §4.6, §6; the prototype's pub-invoice.html). A donation is opened
// either through its invoice capability — the token the checkout minted, exchanged once for an invoice-scoped
// cookie — or by its logged-in owner or an assigned member of staff. The capability is stored only as a hash, has
// an explicit expiry (30 days from checkout) and can be revoked; a leaked link is a private-data disclosure, so
// revocation is its own action. Everything a donor reports here (a transfer proof, a "sudah transfer" report) is
// evidence only: nothing in this file changes a donation's payment status — that is the settlement function's alone.
import { actorOf } from './accounts'
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import { organizationNumber } from './codes'
import { reportTransferInput, type DomainError, type ExchangedCapability, type InvoiceProof, type InvoiceView } from './contract'
import { formatAmount, fromSqlMoney, displayAmount } from './money'
import { taskForProof } from './tasks'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** The cookie the exchange installs: HttpOnly, SameSite=Lax, secure on https. Its value is the capability token
 *  itself — one cookie per browser, so the latest exchange wins, and the token only ever opens its own donation. */
export const INVOICE_COOKIE = 'donasi_invoice'
/** How long the cookie lives at most: the capability's own default lifetime. */
export const COOKIE_TTL = 30 * 24 * 60 * 60 * 1000

export { CAPABILITY_TTL, CAPABILITY_TEST, hashToken } from './capability'
import { hashToken, CAPABILITY_TEST } from './capability'

const badInput = (error: string): DomainError => ({ error, status: 400 })
const missing: DomainError = { error: 'Invoice tidak ditemukan.', status: 404 }
const refused: DomainError = { error: 'Tautan tidak valid atau sudah kedaluwarsa.', status: 403 }
const conflict = (error: string): DomainError => ({ error, status: 409 })

/** How a request may touch one donation. `capability` is the exchanged link; `owner` the logged-in donor's own
 *  session; `staff` an administrator or the CS member the donation was assigned to. */
export type Access = { donationId: number; view: 'capability' | 'owner' | 'staff' }

type DonationRow = {
  id: number; invoice: string; user_id: number | null; assigned_cs: number | null; status: 'pending' | 'expired' | 'paid' | 'reversed'
  currency: 'IDR' | 'MYR'; principal: string; unique_code: number | null; payable: string
  bank_label: string | null; bank_number: string | null; bank_holder: string | null
  name: string; created_at: number; paid_at: number | null
  campaign_id: number; campaign_title: string; campaign_slug: string
}

const donationOf = (sql: SqlStorage, invoice: string): DonationRow | null =>
  sql.exec<DonationRow>(
    `SELECT d.id, d.invoice, d.user_id, d.assigned_cs, d.status, d.currency, d.principal, d.unique_code, d.payable,
       d.bank_label, d.bank_number, d.bank_holder, d.name, d.created_at, d.paid_at,
       c.id AS campaign_id, c.title AS campaign_title, c.slug AS campaign_slug
     FROM donations_donations AS d JOIN donations_campaigns AS c ON c.id = d.campaign_id
     WHERE d.invoice = ?`, invoice).toArray()[0] ?? null

/**
 * Resolves what the caller may do with this invoice. A valid capability (right hash, not revoked, not expired) or
 * an owner/staff session opens it; anything else finds nothing — an unknown invoice and a refused one look alike.
 */
export function accessOf(sql: SqlStorage, invoice: string, tokenHash: string | null, userId: number | null): Access | null {
  const row = donationOf(sql, invoice)
  if (!row) return null
  if (userId !== null) {
    const actor = actorOf(sql, userId)
    if (actor) {
      if (row.user_id === userId) return { donationId: row.id, view: 'owner' }
      if (actor.role === 'admin' || row.assigned_cs === userId) return { donationId: row.id, view: 'staff' }
    }
  }
  if (tokenHash && sql.exec<{ id: number }>(
    `SELECT id FROM donations_invoice_capabilities
     WHERE donation_id = ? AND token_hash = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`,
    row.id, tokenHash, Date.now()).toArray().length) return { donationId: row.id, view: 'capability' }
  return null
}

/**
 * Exchanges a capability token for the cookie (DESIGN §6): the page reads the token from the URL fragment — which
 * never reaches the server in a referrer or a log — and posts it here. A valid, unrevoked, unexpired token answers
 * the invoice it opens; the route installs the cookie. Attempts are counted per client, so the endpoint cannot be
 * used to probe tokens in bulk.
 */
export async function exchangeCapability(storage: Storage, token: unknown, clientKey: string): Promise<ExchangedCapability | DomainError> {
  if (typeof token !== 'string' || !CAPABILITY_TEST.test(token)) return refused
  const tokenHash = await hashToken(token)
  return storage.transactionSync(() => {
    const limited = reserveAttemptKeys(storage.sql, [`invoice-token:${clientKey}`])
    if (limited) return limited as DomainError
    const row = storage.sql.exec<{ invoice: string; expires_at: number | null }>(
      `SELECT d.invoice AS invoice, cap.expires_at AS expires_at
       FROM donations_invoice_capabilities AS cap JOIN donations_donations AS d ON d.id = cap.donation_id
       WHERE cap.token_hash = ? AND cap.revoked_at IS NULL AND (cap.expires_at IS NULL OR cap.expires_at > ?)`,
      tokenHash, Date.now()).toArray()[0]
    if (!row) return refused
    return { invoice: row.invoice, expiresAt: row.expires_at }
  })
}

const toProof = (row: { id: number; asset_key: string | null; note: string; source: 'donor' | 'cs'; created_at: number }, invoice: string): InvoiceProof =>
  ({ id: row.id, hasFile: row.asset_key !== null, path: row.asset_key ? proofPath(invoice, row.id) : null, note: row.note, source: row.source, createdAt: row.created_at })

/** The page's data (the prototype's states render from it). Runs for an access the caller has already resolved. */
export function invoiceView(sql: SqlStorage, invoice: string, access: Access, tokenHash: string | null): InvoiceView | DomainError {
  const row = donationOf(sql, invoice)
  if (!row || row.id !== access.donationId) return missing
  const items = sql.exec<{ label: string; qty: number; unit: string; total: string }>(
    'SELECT label, qty, unit, total FROM donations_donation_items WHERE donation_id = ? ORDER BY id', row.id).toArray()
    .map(item => ({ label: item.label, qty: item.qty, unit: formatAmount(fromSqlMoney(item.unit)!, row.currency), total: formatAmount(fromSqlMoney(item.total)!, row.currency) }))
  const proofs = sql.exec<{ id: number; asset_key: string | null; note: string; source: 'donor' | 'cs'; created_at: number }>(
    `SELECT p.id, a.object_key AS asset_key, p.note, p.source, p.created_at
     FROM donations_donation_proofs AS p LEFT JOIN donations_assets AS a ON a.id = p.asset_id
     WHERE p.donation_id = ? ORDER BY p.id`, row.id).toArray().map(proof => toProof(proof, invoice))
  const allocation = sql.exec<{ expires_at: number }>(
    'SELECT expires_at FROM donations_unique_allocations WHERE donation_id = ? AND released_at IS NULL ORDER BY id DESC', row.id).toArray()[0]
  const capability = access.view === 'capability' && tokenHash
    ? sql.exec<{ expires_at: number | null }>(
      'SELECT expires_at FROM donations_invoice_capabilities WHERE donation_id = ? AND token_hash = ?', row.id, tokenHash).toArray()[0]
    : null
  return {
    invoice: row.invoice, status: row.status, currency: row.currency,
    principal: formatAmount(fromSqlMoney(row.principal)!, row.currency),
    uniqueCode: row.unique_code,
    payable: formatAmount(fromSqlMoney(row.payable)!, row.currency),
    bank: row.bank_label === null ? null : { label: row.bank_label, number: row.bank_number!, holder: row.bank_holder! },
    items,
    campaign: { id: row.campaign_id, title: row.campaign_title, slug: row.campaign_slug },
    donorName: row.name, createdAt: row.created_at, paidAt: row.paid_at,
    allocationExpiresAt: allocation?.expires_at ?? null,
    proofs,
    support: organizationNumber(sql),
    view: access.view,
    capabilityExpiresAt: capability?.expires_at ?? null,
  }
}

/** Guards a donor action (report or proof) behind the access the request presented, re-read inside the write. */
const donorAccess = (sql: SqlStorage, invoice: string, tokenHash: string | null, userId: number | null): Access | DomainError => {
  const access = accessOf(sql, invoice, tokenHash, userId)
  if (!access || access.view === 'staff') return refused
  return access
}

/**
 * Records the donor's "sudah transfer" report (INVENTORY 4.x): evidence for the CS member who confirms the
 * donation, never a settlement. Rate-limited per donation and client, refused once the donation is no longer
 * waiting (a paid or reversed gift needs no reports).
 */
export function reportTransfer(storage: Storage, invoice: string, tokenHash: string | null, userId: number | null, value: unknown, clientKey: string): { ok: true } | DomainError {
  const input = reportTransferInput(value)
  if (!input) return badInput('Tulis kapan Anda membayar (maks. 500 karakter).')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const access = donorAccess(sql, invoice, tokenHash, userId)
    if ('error' in access) return access
    const status = sql.exec<{ status: string }>('SELECT status FROM donations_donations WHERE id = ?', access.donationId).toArray()[0]?.status
    if (status !== 'pending') return conflict('Donasi ini sudah tidak menunggu pembayaran.')
    const limited = reserveAttemptKeys(sql, [`donation-report:${access.donationId}:${clientKey}`])
    if (limited) return limited as DomainError
    sql.exec(`INSERT INTO donations_donation_proofs (donation_id, asset_id, note, source, reported_by, created_at)
      VALUES (?, NULL, ?, 'donor', NULL, ?)`, access.donationId, input.note, Date.now())
    // A donor report is evidence, never a settlement — but it is work for the queue: a review task appears.
    taskForProof(sql, access.donationId, Date.now())
    return { ok: true }
  })
}

export type ProofFile = { key: string; type: string; size: number; sha256: string }

/**
 * Attaches an uploaded transfer proof: registers the staged private asset, attaches it to the donation and records
 * the proof row, in one transaction. The route has already written the bytes and deletes them again when this
 * refuses (the verification documents' pattern). Never settles anything.
 */
export function attachDonationProof(storage: Storage, invoice: string, tokenHash: string | null, userId: number | null, file: ProofFile, note: string): { ok: true } | DomainError {
  if (note.length > 500) return badInput('Catatan terlalu panjang (maks. 500 karakter).')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const access = donorAccess(sql, invoice, tokenHash, userId)
    if ('error' in access) return access
    const status = sql.exec<{ status: string }>('SELECT status FROM donations_donations WHERE id = ?', access.donationId).toArray()[0]?.status
    if (status !== 'pending') return conflict('Donasi ini sudah tidak menunggu pembayaran.')
    // The route wrote the bytes and hands us their registration: a random private key, a checked type. The row is
    // born attached — the proof references it from its first moment, so no cleanup job can take it away.
    if (!/^private\/[0-9a-f-]{36}$/.test(file.key) || !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) {
      return badInput('Unggahan tidak dikenal. Coba lagi.')
    }
    const now = Date.now()
    const assetId = sql.exec<{ id: number }>(
      `INSERT INTO donations_assets (bucket, object_key, purpose, content_type, size, sha256, state, attached_at, created_at)
       VALUES ('private', ?, 'donation-proof', ?, ?, ?, 'attached', ?, ?) RETURNING id`,
      file.key, file.type, file.size, file.sha256, now, now).one().id
    sql.exec(`INSERT INTO donations_donation_proofs (donation_id, asset_id, note, source, reported_by, created_at)
      VALUES (?, ?, ?, 'donor', NULL, ?)`, access.donationId, assetId, note, now)
    taskForProof(sql, access.donationId, now)
    return { ok: true }
  })
}

/**
 * Revokes every live capability of a donation (DESIGN §6: a shared link is a disclosure and can be taken back).
 * The owner's session and the staff keep their own access; only the link dies. Idempotent.
 */
export function revokeCapabilities(storage: Storage, userId: number, invoice: string): { ok: true } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const row = donationOf(sql, invoice)
    if (!row) return missing
    const actor = actorOf(sql, userId)
    if (!actor) return { error: 'Silakan login.', status: 403 }
    if (row.user_id !== userId && actor.role !== 'admin' && row.assigned_cs !== userId) return missing
    sql.exec('UPDATE donations_invoice_capabilities SET revoked_at = ? WHERE donation_id = ? AND revoked_at IS NULL', Date.now(), row.id)
    return { ok: true }
  })
}

/**
 * The private bytes of one proof, for the serve route: the caller must still open the invoice itself. The key goes
 * to the route, which fetches it from the private bucket. (Each opening is logged with the settlement slice's
 * audit table.)
 */
export function openDonationProof(sql: SqlStorage, invoice: string, tokenHash: string | null, userId: number | null, proofId: number): { key: string; type: string } | DomainError {
  const access = accessOf(sql, invoice, tokenHash, userId)
  if (!access) return refused
  const row = sql.exec<{ asset_key: string | null; content_type: string }>(
    `SELECT a.object_key AS asset_key, a.content_type FROM donations_donation_proofs AS p
     JOIN donations_assets AS a ON a.id = p.asset_id
     WHERE p.id = ? AND p.donation_id = ? AND a.deleted_at IS NULL`, proofId, access.donationId).toArray()[0]
  if (!row || !row.asset_key) return missing
  return { key: row.asset_key, type: row.content_type }
}

/** The public receipt assertion (DESIGN §6): id, status, amount, campaign — never the donor's contact or the
 *  capability. This is what the printable receipt's QR points at. */
export function receiptAssertion(sql: SqlStorage, invoice: string):
  { invoice: string; status: 'pending' | 'expired' | 'paid' | 'reversed'; amount: string; currency: 'IDR' | 'MYR'; campaign: string; createdAt: number; paidAt: number | null } | null {
  const row = donationOf(sql, invoice)
  if (!row) return null
  return {
    invoice: row.invoice, status: row.status, currency: row.currency,
    amount: displayAmount(fromSqlMoney(row.payable)!, row.currency), campaign: row.campaign_title,
    createdAt: row.created_at, paidAt: row.paid_at,
  }
}

/** What the printable receipt prints besides the assertion: the administrator's own heading and closing note
 *  (settings, PLAN phase 7 item 5). Labels and layout stay code; only text and the QR toggle are configurable, so a
 *  setting can never inject markup into the public page. */
export type ReceiptConfig = { title: string; org: string; address: string; note: string; showQr: boolean }

export function receiptConfig(sql: SqlStorage): ReceiptConfig {
  return {
    title: getSetting(sql, 'donations.receiptTitle'),
    org: getSetting(sql, 'donations.receiptOrg') || getSetting(sql, 'site.title'),
    address: getSetting(sql, 'donations.receiptAddress'),
    note: getSetting(sql, 'donations.receiptNote'),
    showQr: getSetting(sql, 'donations.receiptShowQr'),
  }
}

/** The public receipt's whole payload: the assertion plus the configured text. */
export function receiptView(sql: SqlStorage, invoice: string):
  { assertion: NonNullable<ReturnType<typeof receiptAssertion>>; receipt: ReceiptConfig } | null {
  const assertion = receiptAssertion(sql, invoice)
  return assertion ? { assertion, receipt: receiptConfig(sql) } : null
}

/** The `/api/donasi/invoice/…` path a proof's file is served from (the view carries it for the page). */
export const proofPath = (invoice: string, proofId: number) => `/api/donasi/invoice/${invoice}/bukti/${proofId}`

