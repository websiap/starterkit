import { validUrl } from './links'
import { UserError } from './sql'

type Row = Record<string, unknown>
export type ImportBatch = { links?: Row[]; transactions?: Row[]; events?: Row[] }
const record = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (v: unknown, max: number, empty = true) => typeof v === 'string' && v.length <= max && (empty || v.length > 0)
const timestamp = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 8_640_000_000_000_000
const optionalText = (v: unknown, max: number) => v == null || text(v, max)
const optionalTime = (v: unknown) => v == null || timestamp(v)
const statuses = ['pending', 'paid', 'expired', 'failed', 'cancelled']
const status = (v: unknown) => typeof v === 'string' && statuses.includes(v)
const id = (v: unknown) => text(v, 100, false)
function url(v: unknown, empty = false) {
  if (empty && v === '') return true
  if (!text(v, 2000, false)) return false
  try { validUrl(v as string); return true } catch { return false }
}

/** Validate every row before the first write; malformed rows never disappear silently. */
export function checkImportBatch(value: unknown): ImportBatch {
  if (!record(value) || Object.keys(value).some(k => !['links', 'transactions', 'events'].includes(k))) throw new UserError('Format batch tidak valid.')
  const batch: ImportBatch = {}
  let total = 0
  for (const key of ['links', 'transactions', 'events'] as const) {
    const rows = value[key]
    if (rows === undefined) continue
    if (!Array.isArray(rows) || !rows.every(record)) throw new UserError(`Format ${key} tidak valid.`)
    batch[key] = rows
    total += rows.length
  }
  if (!total) throw new UserError('Batch kosong.')
  if (total > 500) throw new UserError('Maksimal 500 baris per batch.')
  for (const l of batch.links ?? []) {
    if (!id(l.id) || !text(l.title, 500, false) || !url(l.url) || ![undefined, 0, 1].includes(l.active as undefined | number) || !timestamp(l.created_at) || !timestamp(l.updated_at)) throw new UserError('Baris link tidak valid.')
  }
  for (const t of batch.transactions ?? []) {
    if (!id(t.id) || !optionalText(t.link_id, 100) || !url(t.target_url ?? '', true) || !Number.isSafeInteger(t.amount) || Number(t.amount) <= 0 || !['qris', 'pop', 'voucher'].includes(String(t.flow)) || !status(t.status) || !timestamp(t.created_at) || !timestamp(t.expires_at) || !timestamp(t.updated_at) || !optionalTime(t.paid_at) || !optionalTime(t.archived_at) || !optionalText(t.reference, 500) || !optionalText(t.payment_code, 100) || !optionalText(t.qr_string, 10000) || !optionalText(t.voucher_code, 100) || !optionalText(t.ip_masked, 100) || !optionalText(t.country, 200) || !optionalText(t.city, 200) || !optionalText(t.region, 200)) throw new UserError('Baris transaksi tidak valid.')
  }
  for (const e of batch.events ?? []) {
    if (!id(e.transaction_id) || !timestamp(e.at) || !['create', 'webhook', 'expiry', 'recheck', 'admin', 'import'].includes(String(e.source ?? 'import')) || !(e.status_from == null || status(e.status_from)) || !(e.status_to == null || status(e.status_to)) || !optionalText(e.note, 10000) || !optionalText(e.raw, 100000)) throw new UserError('Baris event tidak valid.')
  }
  return batch
}
