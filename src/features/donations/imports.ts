// Imports by paste (docs/donations/DESIGN.md §8, PLAN phase 7): the administrator copies cells out of Excel or
// Google Sheets into the starter's PasteImport; the legacy DonasiAja templates paste as they are because their
// header names are field aliases. A preview answers the server's per-cell errors (duplicates included); the save is
// one transaction that keeps every row or none, at most `MAX_IMPORT_ROWS`, and carries the sheet's idempotency key
// so a retried save replays instead of inserting twice. Imported history is inert: a paid imported donation records
// no money event, task, message or commission, only the row itself and one audit entry.
import type { DomainError } from './contract'
import { adminActor } from './accounts'
import { isMobile } from './contacts'
import { MONEY_MAX, toSqlMoney, type Currency } from './money'
import { audit } from './settlement'
import { whatsappNumber } from './whatsapp'

export const MAX_IMPORT_ROWS = 1000

/** The starter's `ImportIssue`/`ImportRecord`, kept structural so the server does not import browser code. */
export type ImportIssue = { row: number; field?: string; message: string }
export type ImportRecord = Record<string, string>

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const text = (record: ImportRecord, field: string) => (typeof record[field] === 'string' ? record[field].trim() : '')

const IMPORT_KEY = /^[A-Za-z0-9_-]{16,128}$/

/** A parsed donation row, ready to insert; `issues` carries the per-cell problems of the whole paste. */
type DonationRow = {
  invoice: string
  name: string
  whatsapp: string
  email: string
  prayer: string
  anonim: number
  principal: bigint
  paid: boolean
  bankLabel: string
  bankNumber: string
  bankHolder: string
  when: number
}

const WIB = '+07:00'

/** A legacy date as an instant: `YYYY-MM-DD`, `YYYY-MM-DD HH:MM[:SS]` (WIB) or `DD/MM/YYYY`. Null when it is not
 *  one of those — the row then gets a per-cell error instead of a guessed date. */
export function importDate(value: string): number | null {
  if (!value) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = Date.parse(`${value}T00:00:00${WIB}`)
    return Number.isFinite(parsed) ? parsed : null
  }
  const dateTime = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (dateTime) {
    const parsed = Date.parse(`${dateTime[1]}T${dateTime[2]}:${dateTime[3]}:${dateTime[4] ?? '00'}${WIB}`)
    return Number.isFinite(parsed) ? parsed : null
  }
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  if (local) {
    const parsed = Date.parse(`${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}T00:00:00${WIB}`)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/** A legacy amount as stored units: whole units only, thousands separators allowed (`1.000.000`, `1 000 000`),
 *  never a fraction or a rounding — `150.50` is a typo to fix, not 15,050. Null when the value is not one of those. */
export function importAmount(value: string, currency: Currency): bigint | null {
  const cleaned = value.replace(/^rp\s*/i, '').trim()
  if (!/^(\d{1,3}([.\s]\d{3})+|\d+)$/.test(cleaned)) return null
  const digits = BigInt(cleaned.replace(/[.\s]/g, ''))
  const units = currency === 'MYR' ? digits * 100n : digits
  return units > 0n && units <= MONEY_MAX ? units : null
}

const STATUS = /^(success|lunas|paid|waiting|menunggu|pending)$/i
const PAID = /^(success|lunas|paid)$/i

const newInvoice = (): string => {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return 'DJ-' + [...bytes].map(byte => alphabet[byte % 32]).join('')
}

/** One campaign's currency and the invoices already recorded (in any campaign): both needed to validate a paste. */
const campaignOf = (sql: SqlStorage, campaignId: number) =>
  sql.exec<{ id: number; currency: Currency; title: string }>('SELECT id, currency, title FROM donations_campaigns WHERE id = ?', campaignId).toArray()[0]

/** Checks a pasted donation sheet. Shared by the preview and the save, so the save's guarantees do not depend on the
 *  preview having been seen. */
function validateDonations(sql: SqlStorage, campaignId: number, records: ImportRecord[]): { rows: DonationRow[]; issues: ImportIssue[] } {
  const campaign = campaignOf(sql, campaignId)
  const issues: ImportIssue[] = []
  const rows: DonationRow[] = []
  if (!campaign) return { rows, issues: [{ row: 0, message: 'Kampanye tidak ditemukan.' }] }
  const seen = new Map<string, number>()
  const now = Date.now()
  records.forEach((record, row) => {
    const push = (field: string, message: string) => issues.push({ row, field, message })
    const invoice = text(record, 'invoice')
    if (invoice) {
      if (invoice.length > 40 || !/^[A-Za-z0-9_-]+$/.test(invoice)) push('invoice', 'Invoice hanya huruf, angka, garis bawah atau tanda hubung (maks. 40).')
      else if (sql.exec('SELECT 1 FROM donations_donations WHERE invoice = ?', invoice).toArray().length) push('invoice', 'Invoice sudah ada di data donasi.')
      else if (seen.has(invoice)) push('invoice', `Invoice ganda di tempelan (baris ${seen.get(invoice)! + 1}).`)
      else seen.set(invoice, row)
    }
    const name = text(record, 'name')
    if (!name) push('name', 'Nama kosong.')
    else if (name.length > 120) push('name', 'Nama maksimal 120 karakter.')
    const wa = whatsappNumber(text(record, 'wa'))
    if (!wa || !isMobile(wa)) push('wa', 'Nomor WhatsApp tidak valid. Contoh: 081234567890.')
    const email = text(record, 'email')
    if (email && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) push('email', 'Email tidak valid.')
    const prayer = text(record, 'comment')
    if (prayer.length > 280) push('comment', 'Doa maksimal 280 karakter.')
    const anonRaw = text(record, 'anon').toLowerCase()
    let anonim = 0
    if (anonRaw) {
      if (['1', 'ya', 'y', 'true'].includes(anonRaw)) anonim = 1
      else if (!['0', 'tidak', 'n', 'false'].includes(anonRaw)) push('anon', 'Isi 1/0 atau ya/tidak.')
    }
    const principal = importAmount(text(record, 'amount'), campaign.currency)
    if (text(record, 'amount') === '') push('amount', 'Nominal kosong.')
    else if (principal === null) push('amount', 'Nominal harus bilangan bulat tanpa sen, lebih dari nol (pemisah ribuan boleh).')
    const status = text(record, 'status')
    if (!status) push('status', 'Status kosong.')
    else if (!STATUS.test(status)) push('status', `Status "${status}" tidak dikenal. Gunakan success/lunas atau waiting/menunggu.`)
    const dateText = text(record, 'date')
    const when = dateText ? importDate(dateText) : now
    if (dateText && when === null) push('date', 'Format tanggal tidak dikenal. Contoh: 2026-03-01 08:12 atau 01/03/2026.')
    if (issues.some(issue => issue.row === row)) return
    rows.push({
      invoice,
      name,
      whatsapp: wa!,
      email,
      prayer,
      anonim,
      principal: principal!,
      paid: PAID.test(status),
      bankLabel: text(record, 'method').slice(0, 60),
      bankNumber: text(record, 'account').slice(0, 40),
      bankHolder: text(record, 'holder').slice(0, 120),
      when: when!,
    })
  })
  return { rows, issues }
}

/** The preview's message list. Nothing is written. */
export function previewDonations(sql: SqlStorage, userId: number, campaignId: number, records: unknown): ImportIssue[] | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  const checked = validateDonations(sql, campaignId, recordList(records))
  return checked.issues
}

const recordList = (value: unknown): ImportRecord[] => {
  if (!Array.isArray(value)) return []
  return value.slice(0, MAX_IMPORT_ROWS).map(entry => {
    const record = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {}
    return Object.fromEntries(Object.entries(record).map(([key, cell]) => [key, typeof cell === 'string' ? cell : '']))
  })
}

export type ImportResult = { saved: number; replay: boolean }

const replayOf = (sql: SqlStorage, key: string, kind: 'donations' | 'contacts'): ImportResult | null => {
  const row = sql.exec<{ rows_saved: number }>('SELECT rows_saved FROM donations_imports WHERE idempotency_key = ? AND kind = ?', key, kind).toArray()[0]
  return row ? { saved: row.rows_saved, replay: true } : null
}

/** Saves a pasted donation sheet in one transaction: every included row or none. Paid history arrives as history —
 *  no money event, task or message — and the audit row names the campaign and the count. */
export function saveDonations(storage: Storage, userId: number, campaignId: number, key: unknown, records: unknown): ImportResult | DomainError {
  const sql = storage.sql
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  if (typeof key !== 'string' || !IMPORT_KEY.test(key)) return { error: 'Kunci impor tidak valid.', status: 400 }
  const list = recordList(records)
  if (!list.length) return { error: 'Tidak ada baris untuk disimpan.', status: 400 }
  if (list.length > MAX_IMPORT_ROWS) return { error: `Maksimal ${MAX_IMPORT_ROWS} baris sekali impor.`, status: 400 }
  return storage.transactionSync(() => {
    const replay = replayOf(sql, key, 'donations')
    if (replay) return replay
    const campaign = campaignOf(sql, campaignId)
    if (!campaign) return { error: 'Kampanye tidak ditemukan.', status: 404 }
    const checked = validateDonations(sql, campaignId, list)
    if (checked.issues.length) return { error: 'Masih ada baris bermasalah. Perbaiki lalu tempel ulang.', status: 400, issues: checked.issues } as DomainError
    const now = Date.now()
    for (const row of checked.rows) {
      let invoice = row.invoice || newInvoice()
      for (let attempt = 0; attempt < 3 && !row.invoice && sql.exec('SELECT 1 FROM donations_donations WHERE invoice = ?', invoice).toArray().length; attempt++) invoice = newInvoice()
      sql.exec(
        `INSERT INTO donations_donations (invoice, campaign_id, form_type, form_version, party_id, user_id,
           salutation, name, whatsapp, email, anonim, prayer, currency, principal, unique_code, fee, payable,
           bank_label, bank_number, bank_holder, method, status, assigned_cs, device_ip, device_os, device_browser,
           device_kind, referral_code, idempotency_key, intent, created_at, paid_at)
         VALUES (?, ?, 'bebas', 0, NULL, NULL, '', ?, ?, ?, ?, ?, ?, ?, NULL, '0', ?, ?, ?, ?, 'manual-transfer', ?, NULL,
           '', '', '', '', '', ?, ?, ?, ?)`,
        invoice, campaignId, row.name, row.whatsapp, row.email, row.anonim, row.prayer,
        campaign.currency, toSqlMoney(row.principal), toSqlMoney(row.principal),
        row.bankLabel || null, row.bankNumber || null, row.bankHolder || null,
        row.paid ? 'paid' : 'pending', `import:${key}:${invoice}`, 'import', row.when, row.paid ? row.when : null)
    }
    sql.exec('INSERT INTO donations_imports (idempotency_key, kind, target_id, rows_saved, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      key, 'donations', campaignId, checked.rows.length, now, userId)
    audit(sql, actor, 'import.donations', `campaign:${campaignId}`, `${checked.rows.length} baris ke ${campaign.title}`)
    return { saved: checked.rows.length, replay: false }
  })
}

type GroupRow = { name: string; whatsapp: string; salutation: string }

function validateGroups(sql: SqlStorage, groupId: number, records: ImportRecord[]): { rows: GroupRow[]; issues: ImportIssue[] } {
  const issues: ImportIssue[] = []
  const rows: GroupRow[] = []
  const group = sql.exec<{ id: number; name: string }>('SELECT id, name FROM donations_contact_groups WHERE id = ?', groupId).toArray()[0]
  if (!group) return { rows, issues: [{ row: 0, message: 'Grup tidak ditemukan.' }] }
  const seen = new Map<string, number>()
  records.forEach((record, row) => {
    const push = (field: string, message: string) => issues.push({ row, field, message })
    const name = text(record, 'name')
    if (!name) push('name', 'Nama kosong.')
    else if (name.length > 120) push('name', 'Nama maksimal 120 karakter.')
    const salutation = text(record, 'sapaan')
    if (salutation.length > 20) push('sapaan', 'Sapaan maksimal 20 karakter.')
    const wa = whatsappNumber(text(record, 'wa'))
    if (!wa || !isMobile(wa)) push('wa', 'Nomor WhatsApp tidak valid. Contoh: 081234567890.')
    else if (sql.exec('SELECT 1 FROM donations_contact_members AS m JOIN donations_contacts AS c ON c.id = m.contact_id WHERE m.group_id = ? AND c.whatsapp = ?', groupId, wa).toArray().length) {
      push('wa', 'Nomor sudah ada di grup ini.')
    } else if (seen.has(wa)) push('wa', `Nomor ganda di tempelan (baris ${seen.get(wa)! + 1}).`)
    else seen.set(wa, row)
    if (issues.some(issue => issue.row === row)) return
    rows.push({ name, whatsapp: wa!, salutation })
  })
  return { rows, issues }
}

export function previewGroups(sql: SqlStorage, userId: number, groupId: number, records: unknown): ImportIssue[] | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return validateGroups(sql, groupId, recordList(records)).issues
}

/** Saves a pasted contact sheet: every row joins the chosen group — a number already recorded elsewhere is merged,
 *  never duplicated — all in one transaction, keyed like the donation import. */
export function saveGroups(storage: Storage, userId: number, groupId: number, key: unknown, records: unknown): ImportResult | DomainError {
  const sql = storage.sql
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  if (typeof key !== 'string' || !IMPORT_KEY.test(key)) return { error: 'Kunci impor tidak valid.', status: 400 }
  const list = recordList(records)
  if (!list.length) return { error: 'Tidak ada baris untuk disimpan.', status: 400 }
  if (list.length > MAX_IMPORT_ROWS) return { error: `Maksimal ${MAX_IMPORT_ROWS} baris sekali impor.`, status: 400 }
  return storage.transactionSync(() => {
    const replay = replayOf(sql, key, 'contacts')
    if (replay) return replay
    const group = sql.exec<{ id: number; name: string }>('SELECT id, name FROM donations_contact_groups WHERE id = ?', groupId).toArray()[0]
    if (!group) return { error: 'Grup tidak ditemukan.', status: 404 }
    const checked = validateGroups(sql, groupId, list)
    if (checked.issues.length) return { error: 'Masih ada baris bermasalah. Perbaiki lalu tempel ulang.', status: 400, issues: checked.issues } as DomainError
    const now = Date.now()
    for (const row of checked.rows) {
      const existing = sql.exec<{ id: number }>('SELECT id FROM donations_contacts WHERE whatsapp = ?', row.whatsapp).toArray()[0]
      const contactId = existing?.id ?? sql.exec<{ id: number }>(
        `INSERT INTO donations_contacts (whatsapp, name, salutation, source, opted_out_at, opt_out_note, blocked_at, blocked_note, created_at, updated_at)
         VALUES (?, ?, ?, 'import', NULL, '', NULL, '', ?, ?) RETURNING id`,
        row.whatsapp, row.name, row.salutation, now, now).one().id
      sql.exec('INSERT INTO donations_contact_members (group_id, contact_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', groupId, contactId, now)
    }
    sql.exec('INSERT INTO donations_imports (idempotency_key, kind, target_id, rows_saved, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      key, 'contacts', groupId, checked.rows.length, now, userId)
    audit(sql, actor, 'import.contacts', `group:${groupId}`, `${checked.rows.length} kontak ke ${group.name}`)
    return { saved: checked.rows.length, replay: false }
  })
}

/** The past imports, newest first, for the "Riwayat" tab. */
export function importHistory(sql: SqlStorage, userId: number): { id: number; kind: 'donations' | 'contacts'; targetId: number; rowsSaved: number; createdAt: number; actorName: string }[] | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return sql.exec<{ id: number; kind: 'donations' | 'contacts'; target_id: number; rows_saved: number; created_at: number; actor_name: string }>(
    `SELECT i.id, i.kind, i.target_id, i.rows_saved, i.created_at,
            coalesce(a.actor_name, '') AS actor_name
     FROM donations_imports AS i
     LEFT JOIN donations_audit AS a ON a.action = CASE i.kind WHEN 'donations' THEN 'import.donations' ELSE 'import.contacts' END
       AND a.subject = CASE i.kind WHEN 'donations' THEN 'campaign:' || i.target_id ELSE 'group:' || i.target_id END
     ORDER BY i.created_at DESC, i.id DESC LIMIT 50`).toArray()
    .map(row => ({ id: row.id, kind: row.kind, targetId: row.target_id, rowsSaved: row.rows_saved, createdAt: row.created_at, actorName: row.actor_name }))
}

/** The import target the UI offers: campaigns (with their currency) and the groups an administrator can import to. */
export function importTargets(sql: SqlStorage, userId: number): { campaigns: { id: number; title: string; currency: Currency }[]; groups: { id: number; name: string }[] } | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return {
    campaigns: sql.exec<{ id: number; title: string; currency: Currency }>('SELECT id, title, currency FROM donations_campaigns ORDER BY title').toArray(),
    groups: sql.exec<{ id: number; name: string }>('SELECT id, name FROM donations_contact_groups ORDER BY name').toArray(),
  }
}

/** The body both import routes read: `{ action: 'preview' | 'save', targetId, key?, records }`. */
export function importBody(value: unknown): { action: 'preview' | 'save'; targetId: number; key: string; records: unknown } | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>
  const targetId = body.targetId
  if (typeof targetId !== 'number' || !Number.isSafeInteger(targetId) || targetId <= 0) return null
  if (!Array.isArray(body.records)) return null
  return {
    action: body.action === 'save' ? 'save' : 'preview',
    targetId,
    key: typeof body.key === 'string' ? body.key : '',
    records: body.records,
  }
}
