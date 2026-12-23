import { changing, seeing } from './access'
import { writeAudit } from './audit'
import {
  MAX_AHEAD, SEES, REASON_REQUIRED, addMonths, amountValue, asRecord, conflict, dateValue, invalid, isError, longDate, monthName, monthValue, notFound, parseId, rupiah, text,
  type AppError, type DuesType, type Exemption, type Grid, type HouseDues, type Item,
} from './contract'
import { cellOf, itemLabel, laterItems, monthSettled, openingLeft, unpaid, type LedgerHouse } from './cost'
import { arrears, forgetLedger, ledger, sumLeft } from './ledger'
import { today } from './time'

// Kinds of dues, rates, exemptions, opening arrears, and what houses owe (SPEC 5).

const typeOf = (sql: SqlStorage, id: number) => ledger(sql).types.find(type => type.id === id)
const price = (amount: number, vacant: number) => `${rupiah(amount)}, kosong ${rupiah(vacant)}`

export function listTypes(sql: SqlStorage, userId: number): { items: DuesType[] } | AppError {
  const actor = seeing(sql, userId, 'dues')
  return isError(actor) ? actor : { items: ledger(sql).types }
}

/** `{ name, kind, startMonth | dueDate, endMonth?, amount, vacantAmount }`: a kind of dues with its first rate. */
export function createType(sql: SqlStorage, userId: number, value: unknown): DuesType | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const input = asRecord(value), date = today(sql), current = date.slice(0, 7)
  const name = text(input.name, 60), amount = amountValue(input.amount), vacant = amountValue(input.vacantAmount)
  if (!name) return invalid('Isi nama iuran, paling banyak 60 karakter.')
  if (amount === null || vacant === null) return invalid('Isi tarif dengan angka 0 atau lebih.')
  const once = input.kind === 'once'
  if (!once && input.kind !== 'monthly') return invalid('Pilih iuran bulanan atau sekali.')
  const due = once ? dateValue(input.dueDate) : null, start = once ? current : monthValue(input.startMonth), end = !once && input.endMonth ? monthValue(input.endMonth) : null
  if (once && !due) return invalid('Isi tanggal jatuh tempo.')
  if (!start) return invalid('Isi bulan mulai.')
  if (start < current || (due && due < date)) return invalid('Iuran baru hanya bisa dimulai bulan ini atau sesudahnya.')
  if (!once && input.endMonth && !end) return invalid('Isi bulan akhir.')
  if (end && end < start) return invalid('Bulan akhir tidak boleh sebelum bulan mulai.')
  if (nameTaken(sql, name)) return conflict('Nama iuran sudah dipakai.')
  const { id } = sql.exec<{ id: number }>('INSERT INTO bukuwarga_dues_types (name, kind, start_month, end_month, due_date) VALUES (?, ?, ?, ?, ?) RETURNING id', name, input.kind as string, start, end, due).one()
  sql.exec('INSERT INTO bukuwarga_dues_rates (type_id, from_month, amount, vacant_amount) VALUES (?, ?, ?, ?)', id, start, amount, vacant)
  forgetLedger(sql)
  writeAudit(sql, actor, 'dues', 'Iuran dibuat', name, '', `${price(amount, vacant)}, ${due ? `jatuh tempo ${longDate(due)}` : `mulai ${monthName(start)}`}`)
  return typeOf(sql, id)!
}
const nameTaken = (sql: SqlStorage, name: string, except = 0) => sql.exec('SELECT 1 FROM bukuwarga_dues_types WHERE name = ? AND id <> ?', name, except).toArray().length > 0

/** `{ name, endMonth, dueDate, archived }`. An archived type is only hidden from the choices; what is owed stays owed. */
export function updateType(sql: SqlStorage, userId: number, id: number, value: unknown): DuesType | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const type = typeOf(sql, id)
  if (!type) return notFound('Iuran')
  const input = asRecord(value), date = today(sql), current = date.slice(0, 7), name = text(input.name, 60)
  if (!name) return invalid('Isi nama iuran, paling banyak 60 karakter.')
  if (nameTaken(sql, name, id)) return conflict('Nama iuran sudah dipakai.')
  const end = type.kind === 'monthly' && input.endMonth ? monthValue(input.endMonth) : null
  if (type.kind === 'monthly' && input.endMonth && !end) return invalid('Isi bulan akhir.')
  if (end !== type.endMonth && ((end && end < (type.startMonth > current ? type.startMonth : current)) || (type.endMonth && type.endMonth < current))) return invalid('Bulan akhir tidak boleh sebelum bulan ini.')
  const due = type.kind === 'once' ? dateValue(input.dueDate) : null
  if (type.kind === 'once' && (!due || (due !== type.dueDate && due < date))) return invalid('Jatuh tempo tidak boleh sebelum hari ini.')
  const archived = input.archived === true
  if (archived && type.kind === 'monthly' && !(end && end <= current)) return invalid('Isi bulan akhir dulu. Iuran yang masih berjalan tidak bisa diarsipkan.')
  sql.exec('UPDATE bukuwarga_dues_types SET name = ?, end_month = ?, due_date = ?, archived_at = ? WHERE id = ?', name, end, due, archived ? date : null, id)
  // An exemption from a one-time type belongs to the month it is due.
  if (due && due !== type.dueDate) sql.exec('UPDATE bukuwarga_exemptions SET from_month = ?, to_month = ? WHERE type_id = ?', due.slice(0, 7), due.slice(0, 7), id)
  forgetLedger(sql)
  const describe = (n: string, e: string | null, d: string | null, a: boolean) => [n, e && `sampai ${monthName(e)}`, d && `jatuh tempo ${longDate(d)}`, a && 'diarsipkan'].filter(Boolean).join(', ')
  writeAudit(sql, actor, 'dues', 'Iuran diubah', type.name, describe(type.name, type.endMonth, type.dueDate, type.archived), describe(name, end, due, archived))
  return typeOf(sql, id)!
}

/** Only one nobody has paid (a typing mistake). Its rates and exemptions go with it. */
export function deleteType(sql: SqlStorage, userId: number, id: number): { deleted: true } | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const type = typeOf(sql, id)
  if (!type) return notFound('Iuran')
  if (sql.exec('SELECT 1 FROM bukuwarga_payment_lines WHERE type_id = ? LIMIT 1', id).toArray().length) return conflict('Iuran ini sudah pernah dibayar. Isi bulan akhirnya saja.')
  // Proofs keep the type inside their lines, where no foreign key guards it.
  if (sql.exec("SELECT 1 FROM bukuwarga_proofs p, json_each(p.lines) l WHERE l.value ->> 'typeId' = ? LIMIT 1", id).toArray().length) return conflict('Ada bukti transfer untuk iuran ini. Isi bulan akhirnya saja.')
  sql.exec('DELETE FROM bukuwarga_dues_types WHERE id = ?', id)
  forgetLedger(sql)
  writeAudit(sql, actor, 'dues', 'Iuran dihapus', type.name)
  return { deleted: true }
}

/** `{ from, amount, vacantAmount }`: a rate from this month or later (a one-time type has one rate, which changes). */
export function setRate(sql: SqlStorage, userId: number, id: number, value: unknown): DuesType | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const type = typeOf(sql, id)
  if (!type) return notFound('Iuran')
  const input = asRecord(value), from = type.kind === 'once' ? type.startMonth : monthValue(input.from), amount = amountValue(input.amount), vacant = amountValue(input.vacantAmount)
  if (!from) return invalid('Isi bulan mulai.')
  if (amount === null || vacant === null) return invalid('Isi tarif dengan angka 0 atau lebih.')
  if (type.kind === 'monthly' && from < today(sql).slice(0, 7)) return invalid('Tarif baru hanya bisa berlaku mulai bulan ini atau sesudahnya.')
  if (from < type.startMonth) return invalid(`Iuran ini baru mulai ${monthName(type.startMonth)}.`)
  const before = type.rates.findLast(rate => rate.from <= from)
  sql.exec('INSERT INTO bukuwarga_dues_rates (type_id, from_month, amount, vacant_amount) VALUES (?, ?, ?, ?) ON CONFLICT(type_id, from_month) DO UPDATE SET amount = excluded.amount, vacant_amount = excluded.vacant_amount', id, from, amount, vacant)
  forgetLedger(sql)
  writeAudit(sql, actor, 'dues', 'Tarif diubah', type.name, before ? price(before.amount, before.vacantAmount) : '', `${price(amount, vacant)}, mulai ${monthName(from)}`)
  return typeOf(sql, id)!
}

/** Takes back a rate that has not started yet. */
export function deleteRate(sql: SqlStorage, userId: number, id: number, from: string): DuesType | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const type = typeOf(sql, id), rate = type?.rates.find(row => row.from === from)
  if (!type || !rate) return notFound('Tarif')
  if (from <= today(sql).slice(0, 7) || type.rates[0] === rate) return conflict('Tarif yang sudah berlaku tidak bisa dihapus.')
  sql.exec('DELETE FROM bukuwarga_dues_rates WHERE type_id = ? AND from_month = ?', id, from)
  forgetLedger(sql)
  writeAudit(sql, actor, 'dues', 'Tarif dihapus', type.name, `${price(rate.amount, rate.vacantAmount)}, mulai ${monthName(from)}`)
  return typeOf(sql, id)!
}

// ---------- Exemptions ----------

const span = (type: DuesType, from: string, to: string | null, amount: number) => `${amount ? rupiah(amount) : 'Bebas'}, ${type.kind === 'once' ? 'sekali' : `${monthName(from)} ${to ? `sampai ${monthName(to)}` : 'seterusnya'}`}`

/** `{ typeId, from, to?, amount, reason }` for a house; `id` changes an existing one. */
export function saveExemption(sql: SqlStorage, userId: number, houseId: number, value: unknown, id = 0): Exemption | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const { houses, types } = ledger(sql), house = houses.get(houseId)
  if (!house) return notFound('Rumah')
  const old = house.exemptions.find(row => row.id === id)
  if (id && !old) return notFound('Keringanan')
  const input = asRecord(value), type = types.find(row => row.id === input.typeId)
  if (!type) return invalid('Pilih jenis iuran.')
  const from = type.kind === 'once' ? type.dueDate!.slice(0, 7) : monthValue(input.from), to = type.kind === 'once' ? from : input.to ? monthValue(input.to) : null
  const amount = amountValue(input.amount), reason = text(input.reason, 200)
  if (!from || (input.to && !to)) return invalid('Isi bulan mulai dan bulan akhir keringanan.')
  if (to && to < from) return invalid('Bulan akhir tidak boleh sebelum bulan mulai.')
  if (amount === null) return invalid('Isi tarif keringanan dengan angka 0 atau lebih.')
  if (!reason) return invalid(REASON_REQUIRED)
  if (house.exemptions.some(row => row.id !== id && row.typeId === type.id && (!to || row.from <= to) && (!row.to || from <= row.to))) return conflict('Rumah ini sudah punya keringanan pada bulan tersebut.')
  const saved = old
    ? sql.exec<{ id: number }>('UPDATE bukuwarga_exemptions SET type_id = ?, from_month = ?, to_month = ?, amount = ?, reason = ? WHERE id = ? RETURNING id', type.id, from, to, amount, reason, id).one()
    : sql.exec<{ id: number }>('INSERT INTO bukuwarga_exemptions (house_id, type_id, from_month, to_month, amount, reason) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', houseId, type.id, from, to, amount, reason).one()
  const oldType = old && types.find(row => row.id === old.typeId)
  forgetLedger(sql)
  writeAudit(sql, actor, 'dues', old ? 'Keringanan diubah' : 'Keringanan diberikan', `${house.number}, ${type.name}`, old && oldType ? `${span(oldType, old.from, old.to, old.amount)} (${old.reason})` : '', `${span(type, from, to, amount)} (${reason})`)
  return { id: saved.id, houseId, typeId: type.id, from, to, amount, reason }
}

export function deleteExemption(sql: SqlStorage, userId: number, houseId: number, id: number): { deleted: true } | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const { houses, types } = ledger(sql), house = houses.get(houseId), old = house?.exemptions.find(row => row.id === id)
  if (!house || !old) return notFound('Keringanan')
  const type = types.find(row => row.id === old.typeId)!
  sql.exec('DELETE FROM bukuwarga_exemptions WHERE id = ?', id)
  forgetLedger(sql)
  writeAudit(sql, actor, 'dues', 'Keringanan dihapus', `${house.number}, ${type.name}`, `${span(type, old.from, old.to, old.amount)} (${old.reason})`)
  return { deleted: true }
}

/** `{ billedFrom, opening, note }`: the first month charged, and what the house owed before the app was used. */
export function setHouseBilling(sql: SqlStorage, userId: number, houseId: number, value: unknown): HouseDues | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  const house = ledger(sql).houses.get(houseId)
  if (!house) return notFound('Rumah')
  const input = asRecord(value), from = monthValue(input.billedFrom), opening = amountValue(input.opening), note = text(input.note, 200, true)
  if (!from) return invalid('Isi bulan mulai ditagih.')
  if (opening === null) return invalid('Isi tunggakan awal dengan angka 0 atau lebih.')
  if (note === null) return invalid('Catatan paling banyak 200 karakter.')
  if (opening < house.opening - openingLeft(house)) return conflict('Tunggakan awal tidak boleh kurang dari yang sudah dibayar.')
  sql.exec('UPDATE bukuwarga_houses SET billed_from = ? WHERE id = ?', from, houseId)
  setOpening(sql, houseId, opening, note)
  forgetLedger(sql)
  if (from !== house.billedFrom) writeAudit(sql, actor, 'dues', 'Mulai ditagih diubah', house.number, monthName(house.billedFrom), monthName(from))
  if (opening !== house.opening) writeAudit(sql, actor, 'dues', 'Tunggakan awal diubah', house.number, rupiah(house.opening), rupiah(opening))
  return houseDues(sql, userId, houseId)
}
export function setOpening(sql: SqlStorage, houseId: number, amount: number, note = '') {
  if (amount > 0) sql.exec('INSERT INTO bukuwarga_opening_arrears (house_id, amount, note) VALUES (?, ?, ?) ON CONFLICT(house_id) DO UPDATE SET amount = excluded.amount, note = excluded.note', houseId, amount, note)
  else sql.exec('DELETE FROM bukuwarga_opening_arrears WHERE house_id = ?', houseId)
}

// ---------- What houses owe ----------

/** One kind of dues for every house that is not archived: `type`, and `from` (the first of six months). */
export function duesGrid(sql: SqlStorage, userId: number, search: string): Grid | AppError {
  const actor = seeing(sql, userId, 'dues')
  if (isError(actor)) return actor
  const params = new URLSearchParams(search), { types, houses } = ledger(sql), current = today(sql).slice(0, 7)
  const type = types.find(row => row.id === parseId(params.get('type'))) ?? types.find(row => !row.archived)
  const from = monthValue(params.get('from')) ?? addMonths(current, -5)
  const months = !type ? [] : type.kind === 'once' ? [type.dueDate!.slice(0, 7)] : Array.from({ length: 6 }, (_, i) => addMonths(from, i))
  const active = [...houses.values()].filter(house => !house.archivedMonth)
  const rows = active.map(house => ({ id: house.id, number: house.number, rt: house.rt, headName: house.headName, cells: type ? months.map(month => cellOf(house, type, month)) : [] }))
  return {
    types, typeId: type?.id ?? null, months, rts: [...new Set(active.map(house => house.rt).filter(Boolean))].sort(), rows,
    totals: months.map((_, i) => {
      const charged = rows.map(row => row.cells[i]).filter(cell => cell && cell.state !== 'bebas')
      return { charged: charged.length, paid: charged.filter(cell => cell!.state === 'lunas').length }
    }),
  }
}

/** The months after the current one that can be paid ahead (SPEC 5.3). */
export function aheadItems(house: LedgerHouse, type: DuesType, current: string): Item[] {
  return Array.from({ length: MAX_AHEAD }, (_, i) => addMonths(current, i + 1)).flatMap(month => {
    const cell = cellOf(house, type, month)
    return cell?.left ? [{ typeId: type.id, month, label: itemLabel(type, month), left: cell.left }] : []
  })
}

/** What a house owes, has paid, and can pay. Used for officers and for the house itself. */
export function duesOf(sql: SqlStorage, houseId: number): HouseDues | null {
  const { types, houses } = ledger(sql), house = houses.get(houseId)
  if (!house) return null
  const date = today(sql), current = date.slice(0, 7), late = arrears(sql, date).get(houseId) ?? []
  const first = addMonths(current, -23)
  return {
    id: house.id, number: house.number, headName: house.headName, arrears: sumLeft(late), arrearsItems: late, billedFrom: house.billedFrom,
    opening: { amount: house.opening, paid: house.opening - openingLeft(house), note: house.openingNote },
    types: types.map(type => ({
      id: type.id, name: type.name,
      // Two years back, and the months paid ahead; newest first.
      cells: (type.kind === 'once' ? [null] : Array.from({ length: 24 + MAX_AHEAD }, (_, i) => addMonths(first, 23 + MAX_AHEAD - i))).flatMap(month => {
        const cell = cellOf(house, type, month)
        return cell && (month === null || month <= current || cell.paid > 0) ? [{ month, label: month ? monthName(month) : `Jatuh tempo ${longDate(type.dueDate!)}`, cell }] : []
      }),
    })).filter(type => type.cells.length > 0),
    payable: unpaid(house, types, date).map(({ arrears: _, ...item }) => item),
    later: laterItems(house, types, current),
    ahead: types.filter(type => type.kind === 'monthly' && !type.archived).map(type => ({ typeId: type.id, name: type.name, items: aheadItems(house, type, current) })).filter(type => type.items.length > 0),
    exemptions: house.exemptions.map(row => ({ ...row, houseId, typeName: types.find(type => type.id === row.typeId)!.name })),
  }
}
export function houseDues(sql: SqlStorage, userId: number, houseId: number): HouseDues | AppError {
  const actor = seeing(sql, userId, 'dues')
  if (isError(actor)) return actor
  const found = duesOf(sql, houseId)
  if (!found) return notFound('Rumah')
  return SEES[actor.role].includes('houses') ? { ...found, phone: ledger(sql).houses.get(houseId)!.phone } : found
}

/** Houses whose monthly dues of `month` are all settled, out of the houses charged for it (SPEC 6). */
export function monthCounts(sql: SqlStorage, month: string): { paid: number; charged: number } {
  const { types, houses } = ledger(sql), counts = { paid: 0, charged: 0 }
  for (const house of houses.values()) {
    const settled = monthSettled(house, types, month)
    if (settled !== null) { counts.charged++; if (settled) counts.paid++ }
  }
  return counts
}
