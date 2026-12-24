import { parseCash, parseCloseShift, parseOpenShift, parseShiftFilter, satisfies, type Access, type CashMovement, type PaymentMethod, type RestoError, type Shift, type ShiftRecap } from './contract'
import { writeAudit } from './audit'
import { conflict, outletIsActive } from './bills'
import { authorize, notFound } from './scope'
import { localDate } from './time'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Cashier shifts (SPEC "Cashier shifts"): one cashier's drawer at one outlet, from opening float to counted cash.
// Every write checks the shift's state in the transaction that writes, so a settlement or cash movement racing a close
// lands before it (and counts) or fails; the database refuses rows for a closed shift as a second line of defence.
// While a shift is open its owner never sees the expected cash or the shift's sales (blind close).

type ShiftRow = {
  id: number; number: string; business_date: string; outlet_id: number; user_id: number; username: string; opening_float: number; opened_at: string
  closed_at: string | null; closer: string | null; forced: number; counted: number | null; expected: number | null; difference: number | null; note: string
}
const SHIFT_SELECT = `SELECT s.id, s.number, s.business_date, s.outlet_id, s.user_id, u.username, s.opening_float, s.opened_at, s.closed_at, c.username AS closer,
    s.forced, s.counted, s.expected, s.difference, s.note
  FROM resto_shifts s JOIN users u ON u.id = s.user_id LEFT JOIN users c ON c.id = s.closed_by`

const shiftOf = (r: ShiftRow): Shift => ({
  id: r.id, number: r.number, businessDate: r.business_date, outletId: r.outlet_id, userId: r.user_id, userName: r.username, openingFloat: r.opening_float,
  openedAt: r.opened_at, closedAt: r.closed_at, closedByName: r.closer, forced: r.forced === 1, counted: r.counted, expected: r.expected, difference: r.difference, note: r.note,
})

const shiftRow = (sql: SqlStorage, outletId: number, shiftId: number) => sql.exec<ShiftRow>(`${SHIFT_SELECT} WHERE s.id = ? AND s.outlet_id = ?`, shiftId, outletId).toArray()[0]

/** The account's open shift at the outlet, if any. Settlement records it. */
export const openShiftOf = (sql: SqlStorage, outletId: number, userId: number) =>
  sql.exec<{ id: number }>('SELECT id FROM resto_shifts WHERE outlet_id = ? AND user_id = ? AND closed_at IS NULL', outletId, userId).toArray()[0]

/** Opening float + cash allocations of the shift's settlements (never tender or change) + cash in − cash out. */
export function expectedCash(sql: SqlStorage, shiftId: number): number {
  return sql.exec<{ n: number }>(`SELECT s.opening_float
      + COALESCE((SELECT SUM(p.amount) FROM resto_payments p JOIN resto_settlements t ON t.id = p.settlement_id WHERE t.shift_id = s.id AND p.method = 'CASH'), 0)
      + COALESCE((SELECT SUM(amount) FROM resto_cash_movements WHERE shift_id = s.id AND kind = 'IN'), 0)
      - COALESCE((SELECT SUM(amount) FROM resto_cash_movements WHERE shift_id = s.id AND kind = 'OUT'), 0)
      - COALESCE((SELECT SUM(cash) FROM resto_refunds WHERE shift_id = s.id), 0) AS n
    FROM resto_shifts s WHERE s.id = ?`, shiftId).one().n
}

const isManager = (scope: Access) => satisfies(scope.role, 'supervisor')

/** Builds the recap. `blind`: the owner looking at their own open shift sees no totals and no expected cash. */
function recap(sql: SqlStorage, row: ShiftRow, blind: boolean): ShiftRecap {
  const shift = shiftOf(row)
  const movements = sql.exec<{ id: number; kind: 'IN' | 'OUT'; amount: number; reason: string; at: string; username: string }>(
    'SELECT m.id, m.kind, m.amount, m.reason, m.at, u.username FROM resto_cash_movements m JOIN users u ON u.id = m.actor_user_id WHERE m.shift_id = ? ORDER BY m.id', row.id).toArray()
    .map((m): CashMovement => ({ id: m.id, kind: m.kind, amount: m.amount, reason: m.reason, at: m.at, actorName: m.username }))
  const openBills = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_bills WHERE outlet_id = ? AND status IN ('OPEN', 'PAID') AND closed_at IS NULL", row.outlet_id).one().n
  if (blind) return { shift, movements, openBills, totals: null }
  const sums = sql.exec<{ n: number; sales: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS sales FROM resto_settlements WHERE shift_id = ?', row.id).one()
  const payments = sql.exec<{ method: PaymentMethod; amount: number }>(
    'SELECT p.method, SUM(p.amount) AS amount FROM resto_payments p JOIN resto_settlements t ON t.id = p.settlement_id WHERE t.shift_id = ? GROUP BY p.method ORDER BY p.method', row.id).toArray()
  const voids = sql.exec<{ n: number; amount: number }>(`SELECT COUNT(*) AS n, COALESCE(SUM((i.unit_price + COALESCE((SELECT SUM(m.price) FROM resto_bill_item_modifiers m WHERE m.item_id = i.id), 0)) * i.qty), 0) AS amount
    FROM resto_item_events e JOIN resto_bill_items i ON i.id = e.item_id JOIN resto_settlements t ON t.bill_id = i.bill_id
    WHERE t.shift_id = ? AND e.to_status = 'VOID' AND e.settled = 1 AND NOT EXISTS (SELECT 1 FROM resto_refunds r WHERE r.bill_id = i.bill_id)`, row.id).one()
  const refunds = sql.exec<{ count: number; cash: number }>('SELECT COUNT(*) AS count, COALESCE(SUM(cash), 0) AS cash FROM resto_refunds WHERE shift_id = ?', row.id).one()
  const cashIn = movements.filter(m => m.kind === 'IN').reduce((sum, m) => sum + m.amount, 0)
  const cashOut = movements.filter(m => m.kind === 'OUT').reduce((sum, m) => sum + m.amount, 0)
  const expected = expectedCash(sql, row.id)
  return {
    shift: { ...shift, expected: shift.expected ?? expected }, movements, openBills,
    totals: { billCount: sums.n, sales: sums.sales, payments, cashSales: payments.find(p => p.method === 'CASH')?.amount ?? 0, cashIn, cashOut, paidVoids: { count: voids.n, amount: voids.amount }, refunds },
  }
}

/** Opens the caller's shift at the outlet. Idempotent by operation key; a second open shift is a 409 naming the first. */
export function openShift(storage: Storage, userId: number, outletId: number, value: unknown, now = new Date()): { recap: ShiftRecap; replayed?: true } | RestoError {
  const input = parseOpenShift(value)
  if (!input) return { error: 'Data shift tidak valid: isi kunci operasi dan modal awal (rupiah bulat, boleh nol).', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const payload = JSON.stringify({ openingFloat: input.openingFloat })
    const earlier = sql.exec<{ kind: string; payload: string; result: string }>('SELECT kind, payload, result FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, input.key).toArray()[0]
    if (earlier) {
      if (earlier.kind !== 'shift.open' || earlier.payload !== payload) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
      const row = shiftRow(sql, outletId, (JSON.parse(earlier.result) as { shiftId: number }).shiftId)!
      return { recap: recap(sql, row, row.closed_at === null), replayed: true }
    }
    const current = openShiftOf(sql, outletId, userId)
    if (current) return conflict('Anda masih punya shift yang terbuka di outlet ini.', { shiftId: current.id })
    if (!outletIsActive(sql, outletId)) return conflict('Outlet nonaktif tidak dapat membuka shift.')
    const outlet = sql.exec<{ code: string; timezone: string }>('SELECT code, timezone FROM resto_outlets WHERE id = ?', outletId).one()
    const date = localDate(now, outlet.timezone)
    const seq = sql.exec<{ last_seq: number }>(`INSERT INTO resto_shift_counters (outlet_id, business_date, last_seq) VALUES (?, ?, 1)
      ON CONFLICT(outlet_id, business_date) DO UPDATE SET last_seq = last_seq + 1 RETURNING last_seq`, outletId, date).one().last_seq
    const number = `${outlet.code}-S-${date.replaceAll('-', '')}-${String(seq).padStart(2, '0')}`
    const id = sql.exec<{ id: number }>('INSERT INTO resto_shifts (outlet_id, company_id, number, business_date, user_id, opening_float, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
      outletId, scope.companyId, number, date, userId, input.openingFloat, now.toISOString()).one().id
    sql.exec("INSERT INTO resto_operations (outlet_id, key, kind, payload, result) VALUES (?, ?, 'shift.open', ?, ?)", outletId, input.key, payload, JSON.stringify({ shiftId: id }))
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'shift', entityId: String(id), action: 'shift.open', detail: `${number}: modal ${input.openingFloat}` })
    return { recap: recap(sql, shiftRow(sql, outletId, id)!, true) }
  })
}

/** The caller's open shift at the outlet (blind), or null. */
export function currentShift(sql: SqlStorage, userId: number, outletId: number): { recap: ShiftRecap | null } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const open = openShiftOf(sql, outletId, userId)
  return { recap: open ? recap(sql, shiftRow(sql, outletId, open.id)!, true) : null }
}

/** One shift's recap: its owner, or a supervisor or company admin of the outlet. Anyone else gets a 404. */
export function getShift(sql: SqlStorage, userId: number, outletId: number, shiftId: number): { recap: ShiftRecap } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const row = shiftRow(sql, outletId, shiftId)
  if (!row || (row.user_id !== userId && !isManager(scope))) return notFound
  return { recap: recap(sql, row, row.closed_at === null && row.user_id === userId) }
}

/** Shifts of the outlet, newest first: all of them for supervisors and company admins, their own for cashiers. Open shifts of others show no expected cash yet. */
export function listShifts(sql: SqlStorage, userId: number, outletId: number, query: Record<string, string | undefined>): { shifts: Shift[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const filter = parseShiftFilter(query)
  if (!filter) return { error: 'Filter shift tidak valid.', status: 400 }
  const where = ['s.outlet_id = ?']
  const params: SqlStorageValue[] = [outletId]
  if (!isManager(scope)) { where.push('s.user_id = ?'); params.push(userId) }
  if (filter.userId !== undefined) { where.push('s.user_id = ?'); params.push(filter.userId) }
  if (filter.status === 'open') where.push('s.closed_at IS NULL')
  if (filter.status === 'closed') where.push('s.closed_at IS NOT NULL')
  if (filter.difference) where.push('s.difference <> 0')
  if (filter.from !== undefined) { where.push('s.business_date BETWEEN ? AND ?'); params.push(filter.from, filter.to!) }
  return { shifts: sql.exec<ShiftRow>(`${SHIFT_SELECT} WHERE ${where.join(' AND ')} ORDER BY s.id DESC LIMIT 200`, ...params).toArray().map(shiftOf) }
}

/**
 * Cash put into or taken out of the drawer, by the shift's owner while it is open. Append-only, so idempotent by
 * operation key: a retry after a lost answer records nothing twice, also when the shift was closed in between.
 */
export function addCash(storage: Storage, userId: number, outletId: number, shiftId: number, value: unknown, now = new Date()): { recap: ShiftRecap; replayed?: true } | RestoError {
  const input = parseCash(value)
  if (!input) return { error: 'Isi jenis (masuk atau keluar), jumlah rupiah bulat positif, dan alasan (maksimal 100 karakter).', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const row = shiftRow(sql, outletId, shiftId)
    if (!row || row.user_id !== userId) return notFound
    const payload = JSON.stringify({ shiftId, kind: input.kind, amount: input.amount, reason: input.reason })
    const earlier = sql.exec<{ kind: string; payload: string }>('SELECT kind, payload FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, input.key).toArray()[0]
    if (earlier) {
      if (earlier.kind !== 'shift.cash' || earlier.payload !== payload) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
      return { recap: recap(sql, row, row.closed_at === null), replayed: true as const }
    }
    if (row.closed_at !== null) return conflict('Shift ini sudah ditutup.', { closedAt: row.closed_at })
    sql.exec("INSERT INTO resto_operations (outlet_id, key, kind, payload, result) VALUES (?, ?, 'shift.cash', ?, ?)", outletId, input.key, payload, JSON.stringify({ shiftId }))
    sql.exec('INSERT INTO resto_cash_movements (shift_id, outlet_id, kind, amount, reason, actor_user_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)', shiftId, outletId, input.kind, input.amount, input.reason, userId, now.toISOString())
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'shift', entityId: String(shiftId), action: input.kind === 'IN' ? 'shift.cash_in' : 'shift.cash_out',
      reason: input.reason, detail: `${row.number}: ${input.amount}` })
    return { recap: recap(sql, shiftRow(sql, outletId, shiftId)!, true) }
  })
}

/**
 * Closes a shift with the counted cash. The owner closes their own; `force` lets a supervisor or company admin close
 * anyone's, with the note as the required reason. A non-zero difference without a note is a 409 that reveals the
 * difference, so the screen can show it only after the count (blind close) and ask for the note.
 */
export function closeShift(storage: Storage, userId: number, outletId: number, shiftId: number, value: unknown, force: boolean, now = new Date()): { recap: ShiftRecap } | RestoError {
  const input = parseCloseShift(value)
  if (!input) return { error: 'Isi uang yang dihitung (rupiah bulat, boleh nol) dan catatan maksimal 300 karakter.', status: 400 }
  if (force && !input.note) return { error: 'Alasan menutup paksa wajib diisi.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, force ? 'supervisor' : 'cashier')
    if ('error' in scope) return scope
    const row = shiftRow(sql, outletId, shiftId)
    if (!row || (!force && row.user_id !== userId)) return notFound
    if (row.closed_at !== null) return conflict('Shift ini sudah ditutup.', { closedAt: row.closed_at })
    const expected = expectedCash(sql, shiftId)
    const difference = input.counted - expected
    if (difference !== 0 && !input.note) return conflict('Ada selisih kas. Isi catatan untuk menjelaskannya.', { counted: input.counted, expected, difference })
    sql.exec('UPDATE resto_shifts SET closed_at = ?, closed_by = ?, counted = ?, expected = ?, difference = ?, note = ?, forced = ? WHERE id = ?',
      now.toISOString(), userId, input.counted, expected, difference, input.note, force ? 1 : 0, shiftId)
    const detail = `${row.number}${force ? ` milik ${row.username}` : ''}: dihitung ${input.counted}, seharusnya ${expected}, selisih ${difference}`
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'shift', entityId: String(shiftId), action: force ? 'shift.force_close' : 'shift.close',
      reason: input.note || undefined, detail })
    return { recap: recap(sql, shiftRow(sql, outletId, shiftId)!, false) }
  })
}
