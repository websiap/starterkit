// Settlement (docs/donations/DESIGN.md §4.5, §7): the one path a donation takes from "waiting" to "paid" — and,
// when a payment must be undone, from "paid" to "reversed". Donor proofs and "sudah transfer" reports never
// settle anything; only an authorized member of staff (an administrator, or a CS with `canMarkPaid` on a
// donation assigned to them) moves money here, through money events. The status is derived from the events and
// never edited directly, so the trail shows who did what, when and why. A duplicate confirmation is a no-op
// that still leaves an audit row; a reversal needs an explicit reason and frees the unique-code allocation.
import type { DomainError, InvoiceProof, MoneyEventView, SettlementInput, StaffDonation, StaffDonationDetail } from './contract'
import { settlementInput } from './contract'
import { actorOf } from './accounts'
import { fenceOf, type Fence } from './jobs'
import { enqueueJob } from './jobs'
import { UNIQUE_ALLOCATION_RELEASE } from './payments'
import { taskForSuccess } from './tasks'
import { enqueueConversion } from './tracking'
import { fromSqlMoney, toSqlMoney } from './money'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>
type Env = Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>

const STAFF_PROOF_PREFIX = '/api/operasional/donasi'

export const staffProofPath = (donationId: number, proofId: number): string => `${STAFF_PROOF_PREFIX}/${donationId}/bukti/${proofId}`

const donationRow = (sql: SqlStorage, id: number) =>
  sql.exec<{
    id: number; invoice: string; campaign_id: number; campaign_title: string; status: string
    currency: 'IDR' | 'MYR'; principal: string; unique_code: number | null; payable: string
    name: string; whatsapp: string; anonim: number; created_at: number; paid_at: number | null
    assigned_cs: number | null; assigned_cs_name: string | null; prayer: string
  }>(
    `SELECT d.id, d.invoice, d.campaign_id, c.title AS campaign_title, d.status, d.currency, d.principal,
            d.unique_code, d.payable, d.name, d.whatsapp, d.anonim, d.created_at, d.paid_at,
            d.assigned_cs, coalesce(staff_party.name, nullif(staff.display_name, ''), staff.username) AS assigned_cs_name, d.prayer
     FROM donations_donations AS d
     JOIN donations_campaigns AS c ON c.id = d.campaign_id
     LEFT JOIN users AS staff ON staff.id = d.assigned_cs
     LEFT JOIN donations_parties AS staff_party ON staff_party.user_id = staff.id
     WHERE d.id = ?`, id).toArray()[0]

const staffDonation = (row: NonNullable<ReturnType<typeof donationRow>>, proofs: number): StaffDonation => ({
  id: row.id,
  invoice: row.invoice,
  campaignId: row.campaign_id,
  campaignTitle: row.campaign_title,
  status: row.status as StaffDonation['status'],
  currency: row.currency,
  principal: row.principal,
  uniqueCode: row.unique_code,
  payable: row.payable,
  donorName: row.name,
  whatsapp: row.whatsapp,
  anonim: row.anonim === 1,
  createdAt: row.created_at,
  paidAt: row.paid_at,
  assignedCs: row.assigned_cs,
  assignedCsName: row.assigned_cs_name,
  proofs,
})

const proofCount = (sql: SqlStorage, donationId: number): number =>
  sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM donations_donation_proofs WHERE donation_id = ?', donationId).one().n

/** Who may see and settle this donation: an administrator anywhere, a CS with `canMarkPaid` on the donations
 *  assigned to them. Anyone else — including a CS without the permission — is answered like the record is
 *  missing, exactly as the ownership rule asks. */
const staffAccess = (sql: SqlStorage, userId: number, donation: { assigned_cs: number | null }): 'admin' | 'cs' | null => {
  const actor = actorOf(sql, userId)
  if (!actor) return null
  if (actor.role === 'admin') return 'admin'
  if (actor.cs?.canMarkPaid && donation.assigned_cs === userId) return 'cs'
  return null
}

/** The staff queue: every donation for an administrator, the assigned ones for a CS with `canMarkPaid`.
 *  `status` filters; the queue defaults to the donations still waiting for money. */
export type DonationFilter = { campaignId?: number | null; search?: string }

/** The campaigns the queue's filter offers: every campaign for an administrator, for a CS only those with a donation
 *  assigned to them (the same scope as the list, so a choice never leads to an empty page by permission). */
export function donationCampaigns(sql: SqlStorage, userId: number): { id: number; title: string }[] {
  const actor = actorOf(sql, userId)
  if (!actor || (actor.role !== 'admin' && !actor.cs?.canMarkPaid)) return []
  return actor.role === 'admin'
    ? sql.exec<{ id: number; title: string }>('SELECT id, title FROM donations_campaigns ORDER BY title COLLATE NOCASE').toArray()
    : sql.exec<{ id: number; title: string }>(
      `SELECT DISTINCT c.id, c.title FROM donations_campaigns AS c JOIN donations_donations AS d ON d.campaign_id = c.id
       WHERE d.assigned_cs = ? ORDER BY c.title COLLATE NOCASE`, userId).toArray()
}

export function listDonations(sql: SqlStorage, userId: number, status: 'pending' | 'expired' | 'paid' | 'reversed' | 'open', filter: DonationFilter = {}): StaffDonation[] | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor || (actor.role !== 'admin' && !actor.cs?.canMarkPaid)) {
    return { error: 'Halaman ini khusus petugas.', status: 403 }
  }
  const mine = actor.role === 'admin' ? '' : ' AND d.assigned_cs = ?'
  const args: unknown[] = actor.role === 'admin' ? [] : [userId]
  const where = status === 'open' ? `d.status IN ('pending', 'expired')` : 'd.status = ?'
  if (status !== 'open') args.push(status)
  // Narrowing inside the caller's scope: a CS filtering on a campaign still sees only their own assignments there.
  let narrow = ''
  if (filter.campaignId) { narrow += ' AND d.campaign_id = ?'; args.push(filter.campaignId) }
  const search = filter.search?.trim().slice(0, 100)
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, char => `\\${char}`)}%`
    const digits = search.replace(/\D/g, '')
    narrow += ` AND (d.invoice LIKE ? ESCAPE '\\' OR d.name LIKE ? ESCAPE '\\'${digits.length >= 4 ? ' OR d.whatsapp LIKE ?' : ''})`
    args.push(like, like)
    if (digits.length >= 4) args.push(`%${digits.replace(/^0/, '')}%`)
  }
  return sql.exec<{
    id: number; invoice: string; campaign_id: number; campaign_title: string; status: string
    currency: 'IDR' | 'MYR'; principal: string; unique_code: number | null; payable: string
    name: string; whatsapp: string; anonim: number; created_at: number; paid_at: number | null
    assigned_cs: number | null; assigned_cs_name: string | null; prayer: string; proofs: number
  }>(
    `SELECT d.id, d.invoice, d.campaign_id, c.title AS campaign_title, d.status, d.currency, d.principal,
            d.unique_code, d.payable, d.name, d.whatsapp, d.anonim, d.created_at, d.paid_at,
            d.assigned_cs, coalesce(staff_party.name, nullif(staff.display_name, ''), staff.username) AS assigned_cs_name, d.prayer,
            (SELECT COUNT(*) FROM donations_donation_proofs AS p WHERE p.donation_id = d.id) AS proofs
     FROM donations_donations AS d
     JOIN donations_campaigns AS c ON c.id = d.campaign_id
     LEFT JOIN users AS staff ON staff.id = d.assigned_cs
     LEFT JOIN donations_parties AS staff_party ON staff_party.user_id = staff.id
     WHERE ${where}${mine}${narrow}
     ORDER BY d.created_at DESC LIMIT 200`, ...args).toArray()
    .map(row => staffDonation(row, row.proofs))
}

const eventView = (row: { id: number; kind: string; amount: string; reference: string; reason: string; source: string; actor_name: string; created_at: number }): MoneyEventView => ({
  id: row.id,
  kind: row.kind as MoneyEventView['kind'],
  amount: row.amount,
  reference: row.reference,
  reason: row.reason,
  source: row.source as 'manual',
  actorName: row.actor_name,
  createdAt: row.created_at,
})

/** One donation as the queue's detail shows it: the form's items and answers, the donor's evidence and the
 *  money events that already moved. */
export function donationDetail(sql: SqlStorage, userId: number, id: number): StaffDonationDetail | DomainError {
  const row = donationRow(sql, id)
  if (!row) return { error: 'Donasi tidak ditemukan.', status: 404 }
  if (!staffAccess(sql, userId, row)) return { error: 'Donasi tidak ditemukan.', status: 404 }
  const proofs = sql.exec<{ id: number; has_file: number; note: string; source: string; created_at: number }>(
    `SELECT p.id, a.id IS NOT NULL AS has_file, p.note, p.source, p.created_at
     FROM donations_donation_proofs AS p
     LEFT JOIN donations_assets AS a ON a.id = p.asset_id
     WHERE p.donation_id = ? ORDER BY p.created_at, p.id`, id).toArray()
    .map((p): InvoiceProof => ({
      id: p.id, hasFile: p.has_file === 1, path: p.has_file === 1 ? staffProofPath(id, p.id) : null,
      note: p.note, source: p.source as 'donor' | 'cs', createdAt: p.created_at,
    }))
  return {
    ...staffDonation(row, proofs.length),
    items: sql.exec<{ label: string; qty: number; unit: string; total: string }>(
      'SELECT label, qty, unit, total FROM donations_donation_items WHERE donation_id = ? ORDER BY id', id).toArray()
      .map(line => ({ label: line.label, qty: line.qty, unit: line.unit, total: line.total })),
    answers: sql.exec<{ key: string; value: string }>(
      'SELECT key, value FROM donations_donation_answers WHERE donation_id = ? ORDER BY key', id).toArray()
      .map(a => ({ label: a.key, value: a.value })),
    prayer: row.prayer || null,
    proofs,
    events: sql.exec<{ id: number; kind: string; amount: string; reference: string; reason: string; source: string; actor_name: string; created_at: number }>(
      'SELECT id, kind, amount, reference, reason, source, actor_name, created_at FROM donations_money_events WHERE donation_id = ? ORDER BY created_at, id', id).toArray()
      .map(eventView),
  }
}

const audit = (sql: SqlStorage, actor: { userId: number; name: string }, action: string, subject: string, note = '', now = Date.now()) => {
  sql.exec('INSERT INTO donations_audit (at, actor_user_id, actor_name, action, subject, note) VALUES (?, ?, ?, ?, ?, ?)',
    now, actor.userId, actor.name, action, subject, note)
}

export { audit }

/** The settlement itself (DESIGN §4.5): the only code that writes a money event. A confirmation records one
 *  receipt event and marks the donation paid; a reversal records the negative event, marks it reversed and
 *  frees the unique-code allocation. Both run inside one transaction with the donation's status re-checked
 *  after the write lock is held, so two staff confirming at once cannot double-count: the second becomes a
 *  no-op with an audit row. A donation that expired is still confirmable — the money may genuinely have
 *  arrived late — and the audit row flags it. */
export function settle(storage: Storage, env: Env, userId: number, donationId: number, value: unknown): StaffDonationDetail | DomainError {
  const input = settlementInput(value)
  if (!input) return { error: 'Input penyelesaian tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return { error: 'Masuk untuk melanjutkan.', status: 401 }
    const row = donationRow(sql, donationId)
    if (!row) return { error: 'Donasi tidak ditemukan.', status: 404 }
    const access = staffAccess(sql, userId, row)
    if (!access) return { error: 'Donasi tidak ditemukan.', status: 404 }
    const now = Date.now()
    const me = { userId, name: actor.name }

    if (input.action === 'confirm') {
      if (row.status === 'paid') {
        // Idempotent by design: the second click of a double submit changes nothing, but the attempt is kept.
        audit(sql, me, 'donation.settle-duplicate', `donation:${row.invoice}`, 'Konfirmasi ulang diabaikan; donasi sudah lunas.', now)
        return donationDetail(sql, userId, donationId) as StaffDonationDetail
      }
      if (row.status === 'reversed') return { error: 'Donasi ini sudah dibatalkan.', status: 409 }
      const late = row.status === 'expired'
      sql.exec(
        `INSERT INTO donations_money_events (donation_id, kind, currency, amount, reference, reason, source, actor_user_id, actor_name, created_at)
         VALUES (?, 'receipt', ?, ?, ?, '', 'manual', ?, ?, ?)`,
        donationId, row.currency, toSqlMoney(fromSqlMoney(row.payable)!), input.reference ?? '', userId, actor.name, now)
      sql.exec('UPDATE donations_donations SET status = \'paid\', paid_at = ? WHERE id = ?', now, donationId)
      audit(sql, me, 'donation.settled', `donation:${row.invoice}`,
        late ? 'Dikonfirmasi setelah kedaluwarsa; periksa bukti transfernya.' : 'Dikonfirmasi lunas.', now)
      // The thank-you with the receipt link is born here, in the same transaction; a duplicate confirmation
      // never reaches this line, so one paid donation means one success task.
      taskForSuccess(sql, donationId, now)
      // The conversion is queued here, in the same transaction, so a confirmation that rolls back never sends one and a
      // repeated confirmation (which returns above) cannot send a second.
      enqueueConversion(storage, env, donationId, now)
      return donationDetail(sql, userId, donationId) as StaffDonationDetail
    }

    // A reversal: money that was received is being given back or corrected, so the reason is not optional.
    if (row.status !== 'paid') {
      return { error: row.status === 'reversed' ? 'Donasi ini sudah dibatalkan.' : 'Donasi ini belum lunas.', status: 409 }
    }
    sql.exec(
      `INSERT INTO donations_money_events (donation_id, kind, currency, amount, reference, reason, source, actor_user_id, actor_name, created_at)
       VALUES (?, 'reversal', ?, ?, '', ?, 'manual', ?, ?, ?)`,
      donationId, row.currency, '-' + toSqlMoney(fromSqlMoney(row.payable)!), input.reason ?? '', userId, actor.name, now)
    sql.exec('UPDATE donations_donations SET status = \'reversed\', paid_at = NULL WHERE id = ?', donationId)
    audit(sql, me, 'donation.reversed', `donation:${row.invoice}`, input.reason ?? '', now)
    const allocation = sql.exec<{ id: number }>(
      'SELECT id FROM donations_unique_allocations WHERE donation_id = ? AND released_at IS NULL', donationId).toArray()[0]
    if (allocation) {
      const fence: Fence = fenceOf(sql, env)
      enqueueJob(storage, fence, UNIQUE_ALLOCATION_RELEASE, { key: `ualloc:${allocation.id}`, dueAt: now, entity: String(allocation.id) }, now)
    }
    return donationDetail(sql, userId, donationId) as StaffDonationDetail
  })
}

/** One donor proof's bytes for an authorized member of staff; each opening is logged, like the verification
 *  documents are. */
export function openStaffProof(storage: Storage, userId: number, donationId: number, proofId: number): { key: string; type: string; size: number } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const row = donationRow(sql, donationId)
    if (!row) return { error: 'Donasi tidak ditemukan.', status: 404 }
    if (!staffAccess(sql, userId, row)) return { error: 'Donasi tidak ditemukan.', status: 404 }
    const asset = sql.exec<{ object_key: string; content_type: string; size: number }>(
      `SELECT a.object_key, a.content_type, a.size FROM donations_donation_proofs AS p
       JOIN donations_assets AS a ON a.id = p.asset_id
       WHERE p.id = ? AND p.donation_id = ? AND a.bucket = 'private'`, proofId, donationId).toArray()[0]
    if (!asset) return { error: 'Bukti tidak ditemukan.', status: 404 }
    audit(sql, { userId, name: actorOf(sql, userId)!.name }, 'donation.proof-opened', `donation:${row.invoice}`, `Bukti #${proofId} dibuka`)
    return { key: asset.object_key, type: asset.content_type, size: asset.size }
  })
}

/** The audit log, administrator only — read, never written to from the outside. Newest first. */
export function auditLog(sql: SqlStorage, userId: number): { id: number; at: number; actorName: string; action: string; subject: string; note: string }[] | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor || actor.role !== 'admin') return { error: 'Halaman ini khusus petugas.', status: 403 }
  return sql.exec<{ id: number; at: number; actor_name: string; action: string; subject: string; note: string }>(
    'SELECT id, at, actor_name, action, subject, note FROM donations_audit ORDER BY id DESC LIMIT 200').toArray()
    .map(row => ({ id: row.id, at: row.at, actorName: row.actor_name, action: row.action, subject: row.subject, note: row.note }))
}
