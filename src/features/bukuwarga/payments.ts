import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { changing, communityOf, seeing, type Actor } from './access'
import { writeAudit } from './audit'
import { DUES_CATEGORY, addEntry, dateProblem, inMonth, lockProblem, voidRow } from './cash'
import {
  MAX_AHEAD, SEES, REASON_REQUIRED, addMonths, amountValue, asRecord, conflict, dateValue, fill, invalid, isError, longDate, monthName, monthValue, notFound, parseId, rupiah, text,
  type AppError, type LineInput, type Method, type PaymentRow, type Receipt,
} from './contract'
import { cellOf, itemKey, itemLabel, laterItems, openingLeft, unpaid } from './cost'
import { newToken, nextNumber } from './counter'
import { aheadItems } from './dues'
import { ledger, refreshPaid } from './ledger'
import { today } from './time'

// Payments (SPEC 5.3, 5.4). A payment, its lines, its cash entry, and the house's paid sums change in one write.

type Checked = LineInput & { owed: number }

/** The lines of a payment, or the first problem. They must add up to `total`, each within what is left. */
export function checkLines(sql: SqlStorage, houseId: number, total: number, value: unknown): Checked[] | AppError {
  if (!Array.isArray(value) || !value.length || value.length > 200) return invalid('Isi rincian pembayaran.')
  const { types, houses } = ledger(sql), house = houses.get(houseId)!, last = addMonths(today(sql).slice(0, 7), MAX_AHEAD)
  const seen = new Set<string>(), lines: Checked[] = []
  for (const item of value) {
    const input = asRecord(item), amount = amountValue(input.amount, 1)
    if (amount === null) return invalid('Jumlah setiap rincian harus lebih dari 0.')
    const type = input.typeId === null ? undefined : types.find(row => row.id === input.typeId)
    if (input.typeId !== null && !type) return invalid('Jenis iuran tidak ditemukan.')
    const month = type?.kind === 'monthly' ? monthValue(input.month) : null
    if (type?.kind === 'monthly' && !month) return invalid('Bulan pada rincian tidak valid.')
    if (month && month > last) return invalid(`Bayar di muka paling jauh ${MAX_AHEAD} bulan ke depan.`)
    const key = itemKey(type?.id ?? null, month)
    if (seen.has(key)) return invalid(`${itemLabel(type, month)} tertulis dua kali.`)
    seen.add(key)
    const cell = type ? cellOf(house, type, month) : { left: openingLeft(house), cost: house.opening }
    if (!cell || amount > cell.left) return invalid(`Jumlah melebihi sisa tagihan ${month ? monthName(month) : itemLabel(type, null)}.`)
    lines.push({ typeId: type?.id ?? null, month, amount, owed: cell.cost })
  }
  return lines.reduce((sum, line) => sum + line.amount, 0) === total ? lines : invalid('Rincian tidak sama dengan jumlah pembayaran.')
}

export type NewPayment = { houseId: number; date: string; method: Method; total: number; note: string; lines: Checked[]; proofId?: number; transferDate?: string }
/** Records a payment whose parts were checked in this same write. */
export function record(sql: SqlStorage, actor: Actor, input: NewPayment): { id: number; number: string; token: string } {
  const house = ledger(sql).houses.get(input.houseId)!
  const number = `BW/${input.date.slice(0, 4)}/${input.date.slice(5, 7)}/${String(nextNumber(sql, 'payment', input.date.slice(0, 7))).padStart(4, '0')}`, token = newToken()
  const { id } = sql.exec<{ id: number }>('INSERT INTO bukuwarga_payments (number, token, house_id, date, method, total, note, proof_id, transfer_date, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
    number, token, input.houseId, input.date, input.method, input.total, input.note, input.proofId ?? null, input.transferDate ?? null, actor.userId).one()
  for (const line of input.lines) sql.exec('INSERT INTO bukuwarga_payment_lines (payment_id, type_id, month, amount, owed) VALUES (?, ?, ?, ?, ?)', id, line.typeId, line.month, line.amount, line.owed)
  addEntry(sql, actor, { date: input.date, direction: 'in', categoryId: DUES_CATEGORY, amount: input.total, method: input.method, note: `${number}, rumah ${house.number}`, paymentId: id })
  refreshPaid(sql, input.houseId)
  return { id, number, token }
}

/** `{ houseId, date, method, total, note?, lines }`. Without `lines` the oldest dues are paid first, then ahead for `aheadTypeId`. */
export function pay(sql: SqlStorage, userId: number, value: unknown): { id: number; number: string; token: string } | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const input = asRecord(value), { types, houses } = ledger(sql), house = houses.get(parseId(input.houseId) ?? 0)
  if (!house) return notFound('Rumah')
  const date = dateValue(input.date), total = amountValue(input.total, 1), note = text(input.note, 200, true)
  if (!date) return invalid('Isi tanggal pembayaran.')
  if (total === null) return invalid('Isi jumlah pembayaran.')
  if (note === null) return invalid('Catatan paling banyak 200 karakter.')
  if (input.method !== 'tunai' && input.method !== 'transfer') return invalid('Pilih tunai atau transfer.')
  const problem = dateProblem(sql, date)
  if (problem) return invalid(problem)
  let given = input.lines
  if (given === undefined) {
    const now = today(sql), ahead = types.find(type => type.id === input.aheadTypeId && type.kind === 'monthly')
    given = fill(total, [...unpaid(house, types, now), ...(ahead ? aheadItems(house, ahead, now.slice(0, 7)) : []), ...laterItems(house, types, now.slice(0, 7))]).lines
  }
  const lines = checkLines(sql, house.id, total, given)
  if (isError(lines)) return lines
  return record(sql, actor, { houseId: house.id, date, method: input.method, total, note, lines })
}

export function voidPayment(sql: SqlStorage, userId: number, id: number, value: unknown): { voided: true } | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const row = sql.exec<{ number: string; house_id: number; date: string; total: number; voided_at: string | null; entry: number }>(
    'SELECT p.number, p.house_id, p.date, p.total, p.voided_at, e.id AS entry FROM bukuwarga_payments p JOIN bukuwarga_entries e ON e.payment_id = p.id WHERE p.id = ?', id).toArray()[0]
  if (!row) return notFound('Pembayaran')
  const reason = text(asRecord(value).reason, 200)
  if (!reason) return invalid(REASON_REQUIRED)
  if (row.voided_at) return conflict('Pembayaran ini sudah dibatalkan.')
  const problem = lockProblem(sql, row.date)
  if (problem) return conflict(problem)
  sql.exec("UPDATE bukuwarga_payments SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), voided_by = ?, void_reason = ? WHERE id = ?", actor.userId, reason, id)
  voidRow(sql, actor, row.entry, reason)
  refreshPaid(sql, row.house_id)
  writeAudit(sql, actor, 'dues', 'Pembayaran dibatalkan', `${row.number}, rumah ${ledger(sql).houses.get(row.house_id)!.number}`, `${rupiah(row.total)}, ${longDate(row.date)}`, reason)
  return { voided: true }
}

type Line = { payment_id: number; type_id: number | null; month: string | null; amount: number }
const linesOf = (sql: SqlStorage, ids: number[]) => !ids.length ? [] : sql.exec<Line>(`SELECT payment_id, type_id, month, amount FROM bukuwarga_payment_lines WHERE payment_id IN (${ids.map(() => '?').join(', ')}) ORDER BY id`, ...ids).toArray()

const SPEC: ListSpec = { search: "(p.number || ' ' || h.number || ' ' || h.head_name)", sort: { date: 'p.date', total: 'p.total' }, defaultSort: '-date', facets: { metode: { column: 'p.method', values: { tunai: 'tunai', transfer: 'transfer' } } }, tieBreaker: 'p.id' }

/** Newest first, one month (`bulan`) at a time; `house` keeps one house's, with `type` and `month` one cell's. */
export function listPayments(sql: SqlStorage, userId: number, search: string): ListPage<PaymentRow> | AppError {
  const actor = seeing(sql, userId, 'dues')
  if (isError(actor)) return actor
  const page = paymentsPage(sql, search)
  if (!SEES[actor.role].includes('houses')) return page
  const { houses } = ledger(sql)
  return { ...page, items: page.items.map(row => ({ ...row, phone: houses.get(row.houseId)!.phone })) }
}
export function paymentsPage(sql: SqlStorage, search: string, onlyHouse?: number): ListPage<PaymentRow> {
  const params = new URLSearchParams(search), where = ['1 = 1'], values: SqlStorageValue[] = []
  const house = onlyHouse ?? parseId(params.get('house')), type = params.get('type')
  if (house) { where.push('p.house_id = ?'); values.push(house) }
  else inMonth(sql, params, 'p.date', where, values)
  if (type !== null) { where.push("p.id IN (SELECT l.payment_id FROM bukuwarga_payments q JOIN bukuwarga_payment_lines l ON l.payment_id = q.id WHERE q.house_id = ? AND l.type_id = ? AND coalesce(l.month, '') = ?)"); values.push(house, parseId(type), monthValue(params.get('month')) ?? '') }
  const page = listPage<{ id: number; number: string; token: string; date: string; house_id: number; house: string; head_name: string; method: Method; total: number; voided: number }>(
    sql, 'bukuwarga_payments p JOIN bukuwarga_houses h ON h.id = p.house_id', 'p.id, p.number, p.token, p.date, p.house_id, h.number AS house, h.head_name, p.method, p.total, p.voided_at IS NOT NULL AS voided',
    SPEC, parseListQuery(params, SPEC), { where: where.join(' AND '), params: values })
  const lines = linesOf(sql, page.items.map(row => row.id)), { types } = ledger(sql)
  return {
    total: page.total,
    items: page.items.map(row => ({
      id: row.id, number: row.number, token: row.token, date: row.date, houseId: row.house_id, houseNumber: row.house, headName: row.head_name, method: row.method, total: row.total, voided: row.voided === 1,
      summary: lines.filter(line => line.payment_id === row.id).map(line => itemLabel(types.find(t => t.id === line.type_id), line.month)).join(', '),
    })),
  }
}

/** The receipt behind a private link (`/kuitansi/:token`). */
export function receipt(sql: SqlStorage, token: string): Receipt | null {
  const row = sql.exec<{ id: number; number: string; date: string; transfer_date: string | null; method: Method; total: number; note: string; voided_at: string | null; void_reason: string | null; house: string; head_name: string; by: string }>(
    `SELECT p.id, p.number, p.date, p.transfer_date, p.method, p.total, p.note, p.voided_at, p.void_reason, h.number AS house, h.head_name, coalesce(nullif(u.display_name, ''), u.username) AS by
      FROM bukuwarga_payments p JOIN bukuwarga_houses h ON h.id = p.house_id JOIN users u ON u.id = p.recorded_by WHERE p.token = ?`, token).toArray()[0]
  if (!row) return null
  const { types } = ledger(sql)
  return {
    number: row.number, date: row.date, transferDate: row.transfer_date, method: row.method, total: row.total, note: row.note, recordedBy: row.by, community: communityOf(sql),
    house: { number: row.house, headName: row.head_name }, voided: row.voided_at !== null, voidReason: row.void_reason ?? '',
    lines: linesOf(sql, [row.id]).map(line => ({ label: itemLabel(types.find(type => type.id === line.type_id), line.month), amount: line.amount })),
  }
}
