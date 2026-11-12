import { parseEmpty, parseTransition, type Access, type Bill, type ItemStatus, type ItemTransition, type RestoError, type RestoRole } from './contract'
import { writeAudit } from './audit'
import { billRow, conflict, loadBill } from './bills'
import { authorize, forbidden, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The life of a bill line after it is added: submitted, produced, ready, delivered, or canceled/voided.
// The whole SPEC table lives in RULES below, one row per allowed change; everything else (skipped, reversed,
// repeated, or leaving a terminal state) is a 409. A request names the state it saw (`from`): if the line has moved
// on, the answer is a 409 with the current state, so a retry or a second device never applies a change twice.

const CASHIER_LEVEL: RestoRole[] = ['cashier', 'supervisor', 'company_admin']
const MANAGERS: RestoRole[] = ['supervisor', 'company_admin']
const KITCHEN: RestoRole[] = ['kitchen', 'supervisor', 'company_admin']

type Rule = {
  from: ItemStatus; to: ItemStatus
  /** Roles that may make this change. */
  roles: RestoRole[]
  /** A written reason is required. */
  reason: boolean
  /** `unsettled`: only while the bill is OPEN. `settled`: only once it is PAID. */
  when: 'any' | 'unsettled' | 'settled'
  /** Submission of the line to its station (or straight to READY for a skip-kitchen product): prepaid bills must be settled. */
  submit?: true
  /** The line must (or must not) skip the kitchen. */
  skip?: boolean
  /** Kitchen staff may only do this at their own stations. */
  station?: true
}

export const RULES: Rule[] = [
  { from: 'ADDED', to: 'SENT', roles: CASHIER_LEVEL, reason: false, when: 'any', submit: true, skip: false },
  { from: 'ADDED', to: 'READY', roles: CASHIER_LEVEL, reason: false, when: 'any', submit: true, skip: true },
  { from: 'ADDED', to: 'CANCELED', roles: CASHIER_LEVEL, reason: false, when: 'unsettled' },
  { from: 'ADDED', to: 'VOID', roles: MANAGERS, reason: true, when: 'settled' },
  { from: 'SENT', to: 'IN_PREP', roles: KITCHEN, reason: false, when: 'any', station: true },
  { from: 'SENT', to: 'CANCELED', roles: CASHIER_LEVEL, reason: true, when: 'unsettled' },
  { from: 'SENT', to: 'VOID', roles: MANAGERS, reason: true, when: 'settled' },
  { from: 'IN_PREP', to: 'READY', roles: KITCHEN, reason: false, when: 'any', station: true },
  { from: 'IN_PREP', to: 'VOID', roles: MANAGERS, reason: true, when: 'any' },
  { from: 'READY', to: 'DELIVERED', roles: ['waiter', ...CASHIER_LEVEL], reason: false, when: 'any' },
  { from: 'READY', to: 'VOID', roles: MANAGERS, reason: true, when: 'any' },
]

type Line = {
  id: number; bill_id: number; status: ItemStatus; skip_kitchen: number; station_id: number | null; product_name: string; qty: number
  bill_status: 'OPEN' | 'PAID' | 'CANCELED'; service_mode: 'PREPAID' | 'POSTPAID'; bill_number: string
}

/** The line within this outlet (and bill, when given), with the facts of its bill the rules look at. */
function loadLine(sql: SqlStorage, outletId: number, itemId: number, billId?: number): Line | undefined {
  return sql.exec<Line>(`SELECT i.id, i.bill_id, i.status, i.skip_kitchen, i.station_id, i.product_name, i.qty, b.status AS bill_status, b.service_mode, b.number AS bill_number
    FROM resto_bill_items i JOIN resto_bills b ON b.id = i.bill_id
    WHERE i.id = ? AND i.outlet_id = ?${billId === undefined ? '' : ' AND i.bill_id = ?'}`, ...(billId === undefined ? [itemId, outletId] : [itemId, outletId, billId])).toArray()[0]
}

const stale = (line: Line, error: string) => conflict(error, { status: line.status, billStatus: line.bill_status })

/**
 * Decides whether `access` may move `line` from `from` to `to`: the matching rule, or the error to answer. Order matters:
 * unknown change (409), role (403), station (403), stale state (409), bill and routing conditions (409), then the reason (400).
 * Nothing is written here.
 */
function decide(sql: SqlStorage, userId: number, access: Access, line: Line, from: ItemStatus, to: ItemStatus, reason: string | null): Rule | RestoError {
  const rule = RULES.find(r => r.from === from && r.to === to)
  if (!rule) return stale(line, 'Perubahan status ini tidak diperbolehkan.')
  if (!rule.roles.includes(access.role)) return forbidden
  if (rule.station && access.role === 'kitchen' && (line.station_id === null ||
    !sql.exec('SELECT 1 FROM resto_station_staff WHERE station_id = ? AND user_id = ?', line.station_id, userId).toArray().length)) return forbidden
  if (line.status !== from) return stale(line, 'Item ini sudah berubah status. Muat ulang untuk melihat keadaan terbaru.')
  const settled = line.bill_status === 'PAID'
  if (line.bill_status === 'CANCELED') return stale(line, 'Bill ini sudah dibatalkan.')
  if (rule.when === 'unsettled' && settled) return stale(line, 'Bill sudah lunas. Gunakan void oleh supervisor untuk membatalkan item ini.')
  if (rule.when === 'settled' && !settled) return stale(line, 'Void setelah pembayaran hanya untuk bill yang sudah lunas. Batalkan item ini sebelum bill dibayar.')
  if (rule.skip !== undefined && (line.skip_kitchen === 1) !== rule.skip) return stale(line, line.skip_kitchen ? 'Item ini tidak melalui dapur dan langsung siap.' : 'Item ini harus dikirim ke dapur lebih dulu.')
  if (rule.submit && line.service_mode === 'PREPAID' && !settled) return stale(line, 'Bill bayar di muka harus lunas sebelum pesanan dikirim.')
  if (rule.reason && !reason) return { error: 'Alasan wajib diisi.', status: 400 }
  return rule
}

/** Applies a decided change: the line, its history, and the audit rows of cancellations and voids. Returns false when the line changed meanwhile. */
function apply(sql: SqlStorage, access: Access, userId: number, line: Line, rule: Rule, reason: string | null, now: Date): boolean {
  const at = now.toISOString()
  const changed = sql.exec(`UPDATE resto_bill_items SET status = ?, status_reason = ?, status_changed_by = ?, status_changed_at = ?, sent_at = CASE WHEN ? THEN ? ELSE sent_at END
    WHERE id = ? AND status = ? RETURNING id`, rule.to, reason, userId, at, rule.submit ? 1 : 0, at, line.id, rule.from).toArray()
  if (!changed.length) return false
  const settled = line.bill_status === 'PAID'
  sql.exec('INSERT INTO resto_item_events (item_id, from_status, to_status, actor_user_id, at, reason, settled) VALUES (?, ?, ?, ?, ?, ?, ?)', line.id, rule.from, rule.to, userId, at, reason, settled ? 1 : 0)
  if (rule.to === 'CANCELED' || rule.to === 'VOID') {
    const action = rule.to === 'CANCELED' ? 'item.cancel' : settled ? 'item.void_paid' : 'item.void'
    writeAudit(sql, { companyId: access.companyId, outletId: access.outletId, actorUserId: userId, entity: 'bill_item', entityId: String(line.id), action, reason: reason ?? undefined, detail: `${line.bill_number}: ${line.product_name} ×${line.qty}` })
  }
  return true
}

export type ItemResult = { item: { id: number; billId: number; status: ItemStatus; statusReason: string | null } }

/**
 * Moves one line to a new state. `from` is the state the caller saw; leave it out only for callers that read the state
 * themselves in this same call (the bill screen's cancel button). `billId` additionally pins the line to that bill.
 */
export function transition(storage: Storage, userId: number, outletId: number, itemId: number, input: { from?: ItemStatus; to: ItemStatus; reason: string | null }, billId?: number, now = new Date()): ItemResult | RestoError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId })
    if ('error' in scope) return scope
    const line = loadLine(sql, outletId, itemId, billId)
    if (!line) return notFound
    const rule = decide(sql, userId, scope, line, input.from ?? line.status, input.to, input.reason)
    if ('error' in rule) return rule
    if (!apply(sql, scope, userId, line, rule, input.reason, now)) return stale(line, 'Item ini sudah berubah status. Muat ulang untuk melihat keadaan terbaru.')
    return { item: { id: line.id, billId: line.bill_id, status: rule.to, statusReason: input.reason } }
  })
}

/** HTTP entry: body `{ from, to, reason? }`. */
export function changeStatus(storage: Storage, userId: number, outletId: number, itemId: number, value: unknown): ItemResult | RestoError {
  const input: ItemTransition | null = parseTransition(value)
  if (!input) return { error: 'Perubahan status tidak valid: isi status asal dan tujuan, alasan maksimal 300 karakter.', status: 400 }
  return transition(storage, userId, outletId, itemId, input)
}

/**
 * Submits every new line (ADDED) of a bill at once: kitchen lines go to their station, skip-kitchen lines straight to
 * READY (never to delivered). All lines pass the same rules, so either all are sent or nothing changes. A prepaid bill must be settled.
 */
export function submitBill(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill } | RestoError {
  if (!parseEmpty(value)) return { error: 'Permintaan tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    const lines = sql.exec<{ id: number }>("SELECT id FROM resto_bill_items WHERE bill_id = ? AND status = 'ADDED' ORDER BY id", billId).toArray()
      .map(row => loadLine(sql, outletId, row.id)!)
    if (!lines.length) return conflict('Tidak ada item baru untuk dikirim.', { billStatus: bill.status })
    const plan: { line: Line; rule: Rule }[] = []
    for (const line of lines) {
      const rule = decide(sql, userId, scope, line, 'ADDED', line.skip_kitchen ? 'READY' : 'SENT', null)
      if ('error' in rule) return rule
      plan.push({ line, rule })
    }
    for (const { line, rule } of plan) if (!apply(sql, scope, userId, line, rule, null, now)) return conflict('Item berubah saat dikirim. Muat ulang bill ini.')
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.submit', detail: `${bill.number}: ${plan.length} item` })
    return { bill: loadBill(sql, outletId, billId)! }
  })
}
