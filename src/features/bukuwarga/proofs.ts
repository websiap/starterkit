import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { changing, seeing, type Actor } from './access'
import { writeAudit } from './audit'
import { dateProblem } from './cash'
import {
  DUES_CHANGED, FUTURE_DATE, REASON_REQUIRED, SESSION_ENDED, amountValue, asRecord, conflict, dateValue, invalid, isError, notFound, parseId, rupiah, text,
  type AppError, type LineInput, type ProofRow, type ProofStatus, type StoredFile,
} from './contract'
import { itemKey, itemLabel } from './cost'
import { duesOf } from './dues'
import { addFile } from './files'
import { ledger } from './ledger'
import { checkLines, record } from './payments'
import { houseOf } from './session'
import { localDate, today } from './time'

// Transfer proofs (SPEC 7): a house sends one, the treasurer turns it into a payment or rejects it.

export const MAX_WAITING = 3

/** `{ items: [{ typeId, month }], total, transferDate, note? }` with a stored photo. Each item is paid in full. */
export function sendProof(sql: SqlStorage, token: string, session: string, value: unknown, file: StoredFile): { id: number } | AppError {
  const house = houseOf(sql, token, session)
  if (house === null) return SESSION_ENDED
  const input = asRecord(value), date = dateValue(input.transferDate), note = text(input.note, 200, true)
  if (sql.exec("SELECT 1 FROM bukuwarga_proofs WHERE house_id = ? AND status = 'menunggu'", house).toArray().length >= MAX_WAITING) return conflict(`Masih ada ${MAX_WAITING} bukti yang menunggu diperiksa.`)
  if (!date) return invalid('Isi tanggal transfer.')
  if (date > today(sql)) return invalid(FUTURE_DATE)
  if (note === null) return invalid('Catatan paling banyak 200 karakter.')
  const dues = duesOf(sql, house)!, open = new Map([...dues.payable, ...dues.ahead.flatMap(type => type.items), ...dues.later].map(item => [itemKey(item.typeId, item.month), item]))
  const keys = Array.isArray(input.items) ? [...new Set(input.items.map(item => { const { typeId, month } = asRecord(item); return itemKey(typeId as number | null, month as string | null) }))] : []
  if (!keys.length) return invalid('Pilih iuran yang dibayar.')
  const lines: LineInput[] = []
  for (const key of keys) {
    const item = open.get(key)
    if (!item) return conflict(DUES_CHANGED)
    lines.push({ typeId: item.typeId, month: item.month, amount: item.left })
  }
  const total = lines.reduce((sum, line) => sum + line.amount, 0)
  // The person transferred what the page showed them.
  if (total !== input.total) return conflict(DUES_CHANGED)
  return sql.exec<{ id: number }>('INSERT INTO bukuwarga_proofs (house_id, lines, total, transfer_date, file_id, note) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', house, JSON.stringify(lines), total, date, addFile(sql, 'proof', file), note).one()
}

const SPEC: ListSpec = { search: "(h.number || ' ' || h.head_name)", sort: { at: 'p.id', total: 'p.total' }, defaultSort: '-at', tieBreaker: 'p.id', facets: { status: { column: 'p.status', values: { disetujui: 'disetujui', ditolak: 'ditolak' } } } }
type Row = { id: number; created_at: string; house_id: number; number: string; head_name: string; total: number; transfer_date: string; note: string; lines: string; status: ProofStatus; reason: string; file_id: number; by: string | null; receipt: string | null }
function page(sql: SqlStorage, search: string, where: string, params: SqlStorageValue[]): ListPage<ProofRow> {
  const { types } = ledger(sql), found = listPage<Row>(sql,
    'bukuwarga_proofs p JOIN bukuwarga_houses h ON h.id = p.house_id LEFT JOIN users u ON u.id = p.decided_by LEFT JOIN bukuwarga_payments y ON y.id = p.payment_id',
    "p.id, p.created_at, p.house_id, h.number, h.head_name, p.total, p.transfer_date, p.note, p.lines, p.status, p.reason, p.file_id, coalesce(nullif(u.display_name, ''), u.username) AS by, y.token AS receipt",
    SPEC, parseListQuery(new URLSearchParams(search), SPEC), { where, params })
  return { total: found.total, items: found.items.map(row => ({
    id: row.id, at: localDate(sql, row.created_at), houseId: row.house_id, houseNumber: row.number, headName: row.head_name, total: row.total, transferDate: row.transfer_date, note: row.note, status: row.status, reason: row.reason, photo: row.file_id, decidedBy: row.by, receipt: row.receipt,
    lines: (JSON.parse(row.lines) as LineInput[]).map(line => ({ ...line, label: itemLabel(types.find(type => type.id === line.typeId), line.month) })),
  })) }
}
/** The waiting ones, or with `done` the decided ones; with `house` in the search all of that house. */
export function listProofs(sql: SqlStorage, userId: number, search: string, done: boolean): ListPage<ProofRow> | AppError {
  const actor = seeing(sql, userId, 'proofs'), house = parseId(new URLSearchParams(search).get('house'))
  return isError(actor) ? actor : house ? page(sql, search, 'p.house_id = ?', [house]) : page(sql, search, done ? "p.status IN ('disetujui', 'ditolak')" : "p.status = 'menunggu'", [])
}
export const houseProofs = (sql: SqlStorage, house: number) => page(sql, '?size=20', 'p.house_id = ?', [house]).items

type Waiting = { actor: Actor; house_id: number; house: string; lines: string; total: number; transfer_date: string }
function waiting(sql: SqlStorage, userId: number, id: number): Waiting | AppError {
  const actor = changing(sql, userId, 'proofs', 'proofs')
  if (isError(actor)) return actor
  const row = sql.exec<Omit<Waiting, 'actor'> & { status: ProofStatus }>('SELECT p.house_id, h.number AS house, p.lines, p.total, p.transfer_date, p.status FROM bukuwarga_proofs p JOIN bukuwarga_houses h ON h.id = p.house_id WHERE p.id = ?', id).toArray()[0]
  if (!row) return notFound('Bukti')
  return row.status === 'menunggu' ? { actor, ...row } : conflict('Bukti ini sudah diputuskan.')
}
const decide = (sql: SqlStorage, id: number, userId: number, status: ProofStatus, reason: string, payment: number | null) =>
  sql.exec("UPDATE bukuwarga_proofs SET status = ?, reason = ?, payment_id = ?, decided_by = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", status, reason, payment, userId, id)

/** `{ lines? }`: the split the treasurer corrected, or what the house sent. Records the payment in the same write. */
export function approveProof(sql: SqlStorage, userId: number, id: number, value: unknown): { id: number; number: string; token: string } | AppError {
  const proof = waiting(sql, userId, id)
  if (isError(proof)) return proof
  const given = asRecord(value).lines, wanted = given === undefined ? JSON.parse(proof.lines) as LineInput[] : given
  const total = Array.isArray(wanted) ? wanted.reduce<number>((sum, line) => sum + (amountValue(asRecord(line).amount, 1) ?? 0), 0) : 0
  const lines = checkLines(sql, proof.house_id, total, wanted)
  if (isError(lines)) return given === undefined ? conflict(DUES_CHANGED) : lines
  // A locked day takes no money any more: the payment then belongs to today, and the receipt still names the transfer date.
  const date = dateProblem(sql, proof.transfer_date) ? today(sql) : proof.transfer_date
  const payment = record(sql, proof.actor, { houseId: proof.house_id, date, method: 'transfer', total, note: '', lines, proofId: id, transferDate: proof.transfer_date })
  decide(sql, id, userId, 'disetujui', '', payment.id)
  writeAudit(sql, proof.actor, 'proofs', 'Bukti transfer disetujui', `Rumah ${proof.house}, ${rupiah(proof.total)}`, 'Menunggu', `${payment.number}, ${rupiah(total)}`)
  return payment
}
/** `{ reason }`, which the house sees. */
export function rejectProof(sql: SqlStorage, userId: number, id: number, value: unknown): { rejected: true } | AppError {
  const proof = waiting(sql, userId, id), reason = text(asRecord(value).reason, 200)
  if (isError(proof)) return proof
  if (!reason) return invalid(REASON_REQUIRED)
  decide(sql, id, userId, 'ditolak', reason, null)
  writeAudit(sql, proof.actor, 'proofs', 'Bukti transfer ditolak', `Rumah ${proof.house}, ${rupiah(proof.total)}`, 'Menunggu', reason)
  return { rejected: true }
}
