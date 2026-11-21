// Personal identity verification (docs/donations/DESIGN.md §2): what a fundraiser needs before a payout. A member fills
// the fields and uploads the documents, submits, and an administrator approves, rejects, bans, revokes or unbans with
// a reason the member sees. Every step is logged, including each time an administrator opens a document. There is no
// organization verification (user decision 2026-11-22). Runs inside the Durable Object.
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { ListPage } from '@/features/list/contract'
import { actorOf, adminOnly, signedOut, type Actor } from './accounts'
import {
  VERIFICATION_FIELDS, VERIFICATION_SLOTS,
  type DomainError, type MyVerification, type VerificationAction, type VerificationDetail, type VerificationRow, type VerificationStatus,
} from './contract'
import type { FileType } from './files'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { id: number; party_id: number; status: VerificationStatus; details: string; reason: string }

const EMPTY: MyVerification = { status: 'draft', details: {}, documents: [], reason: '' }
const missing: DomainError = { error: 'Pengajuan verifikasi tidak ditemukan.', status: 404 }
const noProfile: DomainError = { error: 'Lengkapi profil terlebih dahulu.', status: 409 }
const locked = (status: VerificationStatus): DomainError => ({
  error: status === 'review' ? 'Pengajuan sedang ditinjau dan belum bisa diubah.' : status === 'verified' ? 'Sudah terverifikasi.' : 'Verifikasi diblokir. Hubungi admin.',
  status: 409,
})

/** The name written in the log for whoever acts. */
const actorName = (sql: SqlStorage, userId: number) => sql.exec<{ name: string }>(
  `SELECT coalesce(donations_parties.name, nullif(users.display_name, ''), users.username) AS name FROM users
   LEFT JOIN donations_parties ON donations_parties.user_id = users.id WHERE users.id = ?`, userId).one().name

function log(sql: SqlStorage, verificationId: number, userId: number, action: string, note = '') {
  sql.exec('INSERT INTO donations_verification_log (verification_id, at, actor_user_id, actor_name, action, note) VALUES (?, ?, ?, ?, ?, ?)',
    verificationId, Date.now(), userId, actorName(sql, userId), action, note)
}

const slotsOf = (sql: SqlStorage, verificationId: number) =>
  sql.exec<{ slot: string }>('SELECT slot FROM donations_verification_documents WHERE verification_id = ?', verificationId).toArray().map(row => row.slot)

function mine(sql: SqlStorage, partyId: number): MyVerification {
  const row = sql.exec<Row>('SELECT * FROM donations_verifications WHERE party_id = ?', partyId).toArray()[0]
  if (!row) return EMPTY
  return { status: row.status, details: JSON.parse(row.details), documents: slotsOf(sql, row.id), reason: row.reason }
}

/** The caller's own verification (never started reads as an empty draft). */
export function myVerification(sql: SqlStorage, userId: number): MyVerification | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  return actor.partyId === null ? EMPTY : mine(sql, actor.partyId)
}

/** Whether a party is verified: the condition for a fundraiser's payout (phase 6). */
export const isVerified = (sql: SqlStorage, partyId: number) =>
  sql.exec("SELECT 1 FROM donations_verifications WHERE party_id = ? AND status = 'verified'", partyId).toArray().length > 0

/** The caller's editable verification, created as a draft when missing. Editable: draft or rejected. */
function editable(sql: SqlStorage, actor: Actor): Row | DomainError {
  if (actor.partyId === null) return noProfile
  const row = sql.exec<Row>('SELECT * FROM donations_verifications WHERE party_id = ?', actor.partyId).toArray()[0]
  if (!row) return sql.exec<Row>('INSERT INTO donations_verifications (party_id, updated_at) VALUES (?, ?) RETURNING *', actor.partyId, Date.now()).one()
  return row.status === 'draft' || row.status === 'rejected' ? row : locked(row.status)
}

export function saveMyDetails(storage: Storage, userId: number, details: Record<string, string>): MyVerification | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    const row = editable(sql, actor)
    if ('error' in row) return row
    sql.exec('UPDATE donations_verifications SET details = ?, updated_at = ? WHERE id = ?', JSON.stringify(details), Date.now(), row.id)
    return mine(sql, actor.partyId!)
  })
}

export type StoredFile = { key: string; type: FileType; size: number; sha256: string }

/**
 * Records a document the route already stored in R2 and attaches it to the caller's editable verification. A document
 * it replaces stays as a detached asset. On refusal the route deletes the object it stored.
 */
export function attachMyDocument(storage: Storage, userId: number, slot: string, file: StoredFile): MyVerification | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    const spec = VERIFICATION_SLOTS.find(entry => entry.slot === slot)
    if (!spec) return { error: 'Jenis dokumen tidak dikenal.', status: 400 }
    if (file.type === 'application/pdf') return { error: `${spec.label} harus berupa foto.`, status: 400 }
    const row = editable(sql, actor)
    if ('error' in row) return row
    const now = Date.now()
    const asset = sql.exec<{ id: number }>(`INSERT INTO donations_assets (bucket, object_key, purpose, content_type, size, sha256, state, party_id, uploaded_by, created_at)
      VALUES ('private', ?, ?, ?, ?, ?, 'attached', ?, ?, ?) RETURNING id`, file.key, `verification:${slot}`, file.type, file.size, file.sha256, actor.partyId, userId, now).one().id
    const previous = sql.exec<{ asset_id: number }>('SELECT asset_id FROM donations_verification_documents WHERE verification_id = ? AND slot = ?', row.id, slot).toArray()[0]
    if (previous) sql.exec("UPDATE donations_assets SET state = 'detached' WHERE id = ?", previous.asset_id)
    sql.exec(`INSERT INTO donations_verification_documents (verification_id, slot, asset_id) VALUES (?, ?, ?)
      ON CONFLICT(verification_id, slot) DO UPDATE SET asset_id = excluded.asset_id`, row.id, slot, asset)
    sql.exec('UPDATE donations_verifications SET updated_at = ? WHERE id = ?', now, row.id)
    log(sql, row.id, userId, previous ? `${spec.label} diganti` : `${spec.label} diunggah`)
    return mine(sql, actor.partyId!)
  })
}

/** Sends the caller's verification for review: every field filled and every required document present. */
export function submitMine(storage: Storage, userId: number): MyVerification | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = actorOf(sql, userId)
    if (!actor) return signedOut
    const row = editable(sql, actor)
    if ('error' in row) return row
    const details = JSON.parse(row.details) as Record<string, string>
    const empty = VERIFICATION_FIELDS.filter(({ field }) => !details[field])
    if (empty.length) return { error: `Lengkapi ${empty.map(field => field.label).join(', ')}.`, status: 400 }
    const present = slotsOf(sql, row.id)
    const absent = VERIFICATION_SLOTS.filter(slot => slot.required && !present.includes(slot.slot))
    if (absent.length) return { error: `Unggah ${absent.map(slot => slot.label).join(', ')}.`, status: 400 }
    const now = Date.now()
    sql.exec("UPDATE donations_verifications SET status = 'review', reason = '', submitted_at = ?, updated_at = ? WHERE id = ?", now, now, row.id)
    log(sql, row.id, userId, 'Diajukan')
    return mine(sql, actor.partyId!)
  })
}

// The administrator's queue: one row per verification that has ever been started.
const QUEUE = `(
  SELECT donations_verifications.id, donations_verifications.status, donations_verifications.submitted_at,
    donations_verifications.decided_at, donations_parties.name, donations_parties.whatsapp,
    (SELECT count(*) FROM donations_verification_documents WHERE verification_id = donations_verifications.id) AS documents,
    coalesce(donations_verifications.submitted_at, donations_verifications.updated_at) AS sort_at
  FROM donations_verifications JOIN donations_parties ON donations_parties.id = donations_verifications.party_id
) AS queue`

const QUEUE_LIST: ListSpec = {
  search: "(name || ' ' || coalesce(whatsapp, ''))",
  sort: { submitted_at: 'sort_at', name: 'name COLLATE NOCASE' },
  defaultSort: 'submitted_at',
  facets: { status: { column: 'status', values: { draft: 'draft', review: 'review', verified: 'verified', rejected: 'rejected', banned: 'banned' } } },
}

type QueueRow = { id: number; status: VerificationStatus; name: string; whatsapp: string | null; documents: number; submitted_at: number | null; decided_at: number | null }
const toRow = (row: QueueRow): VerificationRow => ({ id: row.id, status: row.status, name: row.name, whatsapp: row.whatsapp, documents: row.documents, submittedAt: row.submitted_at, decidedAt: row.decided_at })

function administrator(sql: SqlStorage, userId: number): Actor | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return signedOut
  return actor.role === 'admin' ? actor : adminOnly
}

export function listVerifications(sql: SqlStorage, userId: number, search: string): ListPage<VerificationRow> | DomainError {
  const actor = administrator(sql, userId)
  if ('error' in actor) return actor
  const page = listPage<QueueRow>(sql, QUEUE, 'id, status, name, whatsapp, documents, submitted_at, decided_at', QUEUE_LIST, parseListQuery(new URLSearchParams(search), QUEUE_LIST))
  return { total: page.total, items: page.items.map(toRow) }
}

export function verificationDetail(sql: SqlStorage, userId: number, id: number): VerificationDetail | DomainError {
  const actor = administrator(sql, userId)
  if ('error' in actor) return actor
  const row = sql.exec<QueueRow>(`SELECT id, status, name, whatsapp, documents, submitted_at, decided_at FROM ${QUEUE} WHERE id = ?`, id).toArray()[0]
  if (!row) return missing
  const own = sql.exec<{ details: string; reason: string; address: string; bank_name: string; bank_account: string; bank_holder: string; whatsapp_verified_at: number | null }>(
    `SELECT details, reason, address, bank_name, bank_account, bank_holder, whatsapp_verified_at FROM donations_verifications
     JOIN donations_parties ON donations_parties.id = donations_verifications.party_id WHERE donations_verifications.id = ?`, id).one()
  const present = slotsOf(sql, id)
  return {
    ...toRow(row),
    details: JSON.parse(own.details),
    reason: own.reason,
    party: { address: own.address, bank: own.bank_account ? `${own.bank_name} ${own.bank_account} a.n. ${own.bank_holder}` : null, whatsappVerified: own.whatsapp_verified_at !== null },
    slots: VERIFICATION_SLOTS.map(({ slot, label, required }) => ({ slot, label, required, present: present.includes(slot) })),
    log: sql.exec<{ at: number; actor_name: string; action: string; note: string }>('SELECT at, actor_name, action, note FROM donations_verification_log WHERE verification_id = ? ORDER BY at DESC, id DESC', id)
      .toArray().map(entry => ({ at: entry.at, actor: entry.actor_name, action: entry.action, note: entry.note })),
  }
}

/** Which status each decision moves from, to, and how the log names it. */
const DECISIONS: Record<VerificationAction, { from: VerificationStatus[]; to: VerificationStatus; label: string; reason: boolean }> = {
  approve: { from: ['review'], to: 'verified', label: 'Disetujui', reason: false },
  reject: { from: ['review'], to: 'rejected', label: 'Ditolak', reason: true },
  ban: { from: ['draft', 'review', 'verified', 'rejected'], to: 'banned', label: 'Diblokir', reason: true },
  revoke: { from: ['verified'], to: 'rejected', label: 'Verifikasi dicabut', reason: true },
  unban: { from: ['banned'], to: 'draft', label: 'Blokir dibuka', reason: true },
}

export function decide(storage: Storage, userId: number, id: number, action: VerificationAction, reason: string): VerificationDetail | DomainError {
  const result = storage.transactionSync((): DomainError | null => {
    const sql = storage.sql
    const actor = administrator(sql, userId)
    if ('error' in actor) return actor
    const row = sql.exec<Row & { user_id: number | null }>(`SELECT donations_verifications.*, donations_parties.user_id FROM donations_verifications
      JOIN donations_parties ON donations_parties.id = donations_verifications.party_id WHERE donations_verifications.id = ?`, id).toArray()[0]
    if (!row) return missing
    if (row.user_id === userId) return { error: 'Pengajuan Anda sendiri ditinjau oleh admin lain.', status: 403 }
    const decision = DECISIONS[action]
    if (!decision.from.includes(row.status)) return { error: 'Status pengajuan sudah berubah. Muat ulang halaman.', status: 409 }
    const note = reason.trim().slice(0, 500)
    if (decision.reason && !note) return { error: 'Isi alasannya. Alasan ditampilkan kepada member.', status: 400 }
    const now = Date.now()
    sql.exec('UPDATE donations_verifications SET status = ?, reason = ?, decided_at = ?, decided_by = ?, updated_at = ? WHERE id = ?',
      decision.to, decision.reason ? note : '', now, userId, now, id)
    log(sql, id, userId, decision.label, note)
    return null
  })
  return result ?? verificationDetail(storage.sql, userId, id)
}

/**
 * The stored object of one document, for an administrator, and a log entry that it was opened. Members do not
 * download their documents back: once sent, they are only read by the reviewer.
 */
export function openDocument(storage: Storage, userId: number, id: number, slot: string): { key: string; type: string; size: number } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = administrator(sql, userId)
    if ('error' in actor) return actor
    const asset = sql.exec<{ object_key: string; content_type: string; size: number }>(
      `SELECT donations_assets.object_key, donations_assets.content_type, donations_assets.size FROM donations_verification_documents
       JOIN donations_assets ON donations_assets.id = donations_verification_documents.asset_id
       WHERE donations_verification_documents.verification_id = ? AND donations_verification_documents.slot = ? AND donations_assets.bucket = 'private'`, id, slot).toArray()[0]
    if (!asset) return { error: 'Dokumen tidak ditemukan.', status: 404 }
    log(sql, id, userId, `${VERIFICATION_SLOTS.find(entry => entry.slot === slot)?.label ?? slot} dibuka`)
    return { key: asset.object_key, type: asset.content_type, size: asset.size }
  })
}
