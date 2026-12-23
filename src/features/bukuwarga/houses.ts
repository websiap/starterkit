import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { ImportIssue } from '@/ui/paste/mapping'
import { changing, seeing, type Actor } from './access'
import { writeAudit } from './audit'
import {
  CHANGES, HOUSE_ARCHIVED, HOUSE_NUMBER_TAKEN, SEES, conflict, invalid, isError, monthName, notFound, parseHouse, parseResidents,
  type AppError, type HouseDetail, type HouseInput, type HouseRow, type HouseStatus, type Resident,
} from './contract'
import { setOpening } from './dues'
import { today } from './time'

// Houses and residents (SPEC 4). A house's status is a history by month: the latest row on or before a month counts.

type Row = { id: number; number: string; rt: string; head_name: string; phone: string; billed_from: string; code: string; archived_at: string | null; status: HouseStatus }
const FROM = `(SELECT h.*, coalesce((SELECT s.status FROM bukuwarga_house_statuses s WHERE s.house_id = h.id ORDER BY s.from_month DESC LIMIT 1), 'dihuni') AS status, h.archived_at IS NOT NULL AS archived FROM bukuwarga_houses h)`
const COLUMNS = 'id, number, rt, head_name, phone, billed_from, code, archived_at, status'

const houseRow = (actor: Actor, row: Row): HouseRow => ({
  id: row.id, number: row.number, rt: row.rt, headName: row.head_name, phone: row.phone, status: row.status, billedFrom: row.billed_from, archivedAt: row.archived_at,
  ...(SEES[actor.role].includes('codes') ? { code: row.code } : {}),
})
const find = (sql: SqlStorage, id: number) => sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE id = ?`, id).toArray()[0]
const sortKey = (number: string) => number.toLowerCase().replace(/\d+/g, digits => digits.padStart(6, '0'))

// 6 characters without 0, O, 1, I, and L (SPEC 9.2).
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function newCode(sql: SqlStorage): string {
  for (;;) {
    let code = ''
    while (code.length < 6) for (const byte of crypto.getRandomValues(new Uint8Array(12))) if (byte < 248 && code.length < 6) code += ALPHABET[byte % 31]
    if (!sql.exec('SELECT 1 FROM bukuwarga_houses WHERE code = ?', code).toArray().length) return code
  }
}

export function listHouses(sql: SqlStorage, userId: number, search: string): (ListPage<HouseRow> & { rts: string[] }) | AppError {
  const actor = seeing(sql, userId, 'houses')
  if (isError(actor)) return actor
  const rts = sql.exec<{ rt: string }>("SELECT DISTINCT rt FROM bukuwarga_houses WHERE rt <> '' ORDER BY rt").toArray().map(row => row.rt)
  const spec: ListSpec = {
    search: "(number || ' ' || head_name || ' ' || phone)",
    sort: { number: 'sort_key', head_name: 'head_name COLLATE NOCASE' }, defaultSort: 'number',
    facets: {
      status: { column: 'status', values: { dihuni: 'dihuni', kosong: 'kosong' } },
      arsip: { column: 'archived', values: { ya: 1 } },
      rt: { column: 'rt', values: Object.fromEntries(rts.map(rt => [rt.toLowerCase(), rt])) },
    },
  }
  const state = parseListQuery(new URLSearchParams(search), spec)
  // Archived houses show only when asked for.
  const page = listPage<Row>(sql, FROM, COLUMNS, spec, state, state.filters.arsip?.includes('ya') ? undefined : { where: 'archived = 0', params: [] })
  return { total: page.total, items: page.items.map(row => houseRow(actor, row)), rts }
}

export function getHouse(sql: SqlStorage, userId: number, id: number): HouseDetail | AppError {
  const actor = seeing(sql, userId, 'houses')
  if (isError(actor)) return actor
  const row = find(sql, id)
  if (!row) return notFound('Rumah')
  return { ...houseRow(actor, row), residents: sql.exec<Resident>('SELECT name, relation, phone FROM bukuwarga_residents WHERE house_id = ? ORDER BY id', id).toArray() }
}

const taken = (sql: SqlStorage, number: string, except = 0) => sql.exec('SELECT 1 FROM bukuwarga_houses WHERE number = ? AND id <> ?', number, except).toArray().length > 0

function insert(sql: SqlStorage, input: HouseInput): number {
  const month = today(sql).slice(0, 7), from = input.billedFrom ?? month
  const { id } = sql.exec<{ id: number }>('INSERT INTO bukuwarga_houses (number, sort_key, rt, head_name, phone, billed_from, code) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
    input.number, sortKey(input.number), input.rt, input.headName, input.phone, from, newCode(sql)).one()
  // The first status holds for every month the house is charged.
  sql.exec("INSERT INTO bukuwarga_house_statuses (house_id, from_month, status) VALUES (?, '2000-01', ?)", id, input.status)
  if (input.opening) setOpening(sql, id, input.opening)
  return id
}

export function createHouse(sql: SqlStorage, userId: number, value: unknown): HouseDetail | AppError {
  const actor = changing(sql, userId, 'houses', 'houses')
  if (isError(actor)) return actor
  const input = parseHouse(value)
  if ('errors' in input) return invalid(Object.values(input.errors)[0]!, input.errors)
  if (taken(sql, input.number)) return conflict(HOUSE_NUMBER_TAKEN)
  return getHouse(sql, userId, insert(sql, { ...input, opening: 0 }))
}

/** Number, RT, head, phone, status (from this month on), and residents. `billedFrom` belongs to the dues (`setHouseBilling`). */
export function updateHouse(sql: SqlStorage, userId: number, id: number, value: unknown): HouseDetail | AppError {
  const actor = changing(sql, userId, 'houses', 'houses')
  if (isError(actor)) return actor
  const row = find(sql, id)
  if (!row) return notFound('Rumah')
  if (row.archived_at) return conflict(HOUSE_ARCHIVED)
  const input = parseHouse(value)
  if ('errors' in input) return invalid(Object.values(input.errors)[0]!, input.errors)
  const given = (value as { residents?: unknown }).residents
  const residents = given === undefined ? null : parseResidents(given)
  if (isError(residents)) return residents
  if (taken(sql, input.number, id)) return conflict(HOUSE_NUMBER_TAKEN)
  sql.exec('UPDATE bukuwarga_houses SET number = ?, sort_key = ?, rt = ?, head_name = ?, phone = ? WHERE id = ?', input.number, sortKey(input.number), input.rt, input.headName, input.phone, id)
  if (input.status !== row.status) {
    const month = today(sql).slice(0, 7)
    sql.exec('INSERT INTO bukuwarga_house_statuses (house_id, from_month, status) VALUES (?, ?, ?) ON CONFLICT(house_id, from_month) DO UPDATE SET status = excluded.status', id, month, input.status)
    writeAudit(sql, actor, 'dues', 'Status rumah diubah', input.number, row.status, `${input.status} mulai ${monthName(month)}`)
  }
  if (residents) {
    sql.exec('DELETE FROM bukuwarga_residents WHERE house_id = ?', id)
    for (const r of residents) sql.exec('INSERT INTO bukuwarga_residents (house_id, name, relation, phone) VALUES (?, ?, ?, ?)', id, r.name, r.relation, r.phone)
  }
  return getHouse(sql, userId, id)
}

/** `archived` true: no charge after this month. False brings the house back as if it had not been archived. */
export function archiveHouse(sql: SqlStorage, userId: number, id: number, archived: boolean): HouseDetail | AppError {
  const actor = changing(sql, userId, 'houses', 'houses')
  if (isError(actor)) return actor
  const row = find(sql, id)
  if (!row) return notFound('Rumah')
  if (archived === !!row.archived_at) return getHouse(sql, userId, id)
  const date = today(sql)
  sql.exec('UPDATE bukuwarga_houses SET archived_at = ? WHERE id = ?', archived ? date : null, id)
  if (archived) sql.exec('DELETE FROM bukuwarga_house_sessions WHERE house_id = ?', id)
  writeAudit(sql, actor, 'dues', archived ? 'Rumah diarsipkan' : 'Rumah dipulihkan', row.number, row.archived_at ?? 'Aktif', archived ? date : 'Aktif')
  return getHouse(sql, userId, id)
}

const HOUSE_HAS_HISTORY = 'Rumah ini sudah punya riwayat. Arsipkan saja.'
/** Only a house nothing refers to (a typing mistake); one with payments, proofs, letters, or ronda is archived. */
export function deleteHouse(sql: SqlStorage, userId: number, id: number): { deleted: true } | AppError {
  const actor = changing(sql, userId, 'houses', 'houses')
  if (isError(actor)) return actor
  if (!find(sql, id)) return notFound('Rumah')
  // These go with the house, but they are the treasurer's: only a house without them is a typing mistake.
  if (sql.exec('SELECT 1 FROM bukuwarga_opening_arrears WHERE house_id = ?1 UNION ALL SELECT 1 FROM bukuwarga_exemptions WHERE house_id = ?1 LIMIT 1', id).toArray().length) return conflict(HOUSE_HAS_HISTORY)
  try { sql.exec('DELETE FROM bukuwarga_houses WHERE id = ?', id) } catch (error) {
    if (error instanceof Error && /FOREIGN KEY constraint/i.test(error.message)) return conflict(HOUSE_HAS_HISTORY)
    throw error
  }
  return { deleted: true }
}

/** A new code ends the sessions opened with the old one. */
export function replaceCode(sql: SqlStorage, userId: number, id: number): HouseDetail | AppError {
  const actor = changing(sql, userId, 'codes', 'codes')
  if (isError(actor)) return actor
  const row = find(sql, id)
  if (!row) return notFound('Rumah')
  if (row.archived_at) return conflict(HOUSE_ARCHIVED)
  sql.exec('UPDATE bukuwarga_houses SET code = ? WHERE id = ?', newCode(sql), id)
  sql.exec('DELETE FROM bukuwarga_house_sessions WHERE house_id = ?', id)
  writeAudit(sql, actor, 'codes', 'Kode rumah diganti', row.number)
  return getHouse(sql, userId, id)
}

// ---------- Import (SPEC 4) ----------

export const IMPORT_MAX = 1000
type Checked = { input: HouseInput; row: number }

function check(sql: SqlStorage, actor: Actor, records: unknown): { rows: Checked[]; issues: ImportIssue[] } | AppError {
  if (!Array.isArray(records) || !records.length) return invalid('Tidak ada baris untuk diimpor.')
  if (records.length > IMPORT_MAX) return invalid(`Maksimal ${IMPORT_MAX} baris sekali impor.`)
  const existing = new Set(sql.exec<{ number: string }>('SELECT number FROM bukuwarga_houses').toArray().map(row => row.number.toLowerCase()))
  const seen = new Set<string>(), rows: Checked[] = [], issues: ImportIssue[] = []
  records.forEach((record, row) => {
    const input = parseHouse(record)
    if ('errors' in input) return void issues.push(...Object.entries(input.errors).map(([field, message]) => ({ row, field, message })))
    const key = input.number.toLowerCase()
    if (existing.has(key)) issues.push({ row, field: 'number', message: HOUSE_NUMBER_TAKEN })
    else if (seen.has(key)) issues.push({ row, field: 'number', message: 'Nomor rumah ini muncul dua kali.' })
    seen.add(key)
    if (input.opening && !CHANGES[actor.role].includes('dues')) issues.push({ row, field: 'openingArrears', message: 'Tunggakan awal hanya bisa diisi admin.' })
    rows.push({ input, row })
  })
  return { rows, issues }
}

export function previewImport(sql: SqlStorage, userId: number, records: unknown): { issues: ImportIssue[] } | AppError {
  const actor = changing(sql, userId, 'houses', 'houses')
  if (isError(actor)) return actor
  const checked = check(sql, actor, records)
  return isError(checked) ? checked : { issues: checked.issues }
}

/** Every row, or none while one is bad. */
export function importHouses(sql: SqlStorage, userId: number, records: unknown): { created: number } | AppError {
  const actor = changing(sql, userId, 'houses', 'houses')
  if (isError(actor)) return actor
  const checked = check(sql, actor, records)
  if (isError(checked)) return checked
  if (checked.issues.length) return invalid(`Baris ${checked.issues[0]!.row + 1}: ${checked.issues[0]!.message}`)
  for (const { input } of checked.rows) insert(sql, input)
  return { created: checked.rows.length }
}
