import { parseAdvance, parseEmpty, parseTransition, type Access, type Bill, type ItemStatus, type ItemTransition, type OutletFlow, type RestoError, type RestoRole } from './contract'
import { writeAudit, type Via } from './audit'
import { billRow, conflict, loadBill } from './bills'
import { closeIfDone } from './closure'
import { outletFlow } from './outlet'
import { authorize, forbidden, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The life of a bill line after it is added: submitted, produced, ready, delivered, or canceled/voided.
// The whole SPEC table lives in RULES below, one row per allowed change; everything else (skipped, reversed,
// repeated, or leaving a terminal state) is a 409. A delivered line can only still be voided, while its bill is unpaid. A request names the state it saw (`from`): if the line has moved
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
  // A dish sent back before payment. Once paid, a delivered line was both sold and served: nothing to void.
  { from: 'DELIVERED', to: 'VOID', roles: MANAGERS, reason: true, when: 'unsettled' },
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
  if (line.bill_status === 'CANCELED') return stale(line, 'Pesanan ini sudah dibatalkan.')
  if (rule.when === 'unsettled' && settled) return stale(line, from === 'DELIVERED' ? 'Pesanan sudah lunas. Item yang sudah diantar tidak bisa di-void.' : 'Pesanan sudah lunas. Gunakan void oleh supervisor untuk membatalkan item ini.')
  if (rule.when === 'settled' && !settled) return stale(line, 'Void setelah pembayaran hanya untuk pesanan yang sudah lunas. Batalkan item ini sebelum pesanan dibayar.')
  if (rule.skip !== undefined && (line.skip_kitchen === 1) !== rule.skip) return stale(line, line.skip_kitchen ? 'Item ini tidak melalui dapur dan langsung siap.' : 'Item ini harus dikirim ke dapur lebih dulu.')
  if (rule.submit && line.service_mode === 'PREPAID' && !settled) return stale(line, 'Pesanan bayar di depan harus lunas sebelum dikirim ke dapur.')
  if (rule.reason && !reason) return { error: 'Alasan wajib diisi.', status: 400 }
  return rule
}

/**
 * Applies a decided change: the line, its history, and the audit rows of cancellations and voids. Those two also get a
 * row in the append-only resto_item_events; every other step is added to the line's own `history`, as
 * `[from, to, actor, at, settled]` (plus the screen's id when a paired screen did it), in the same write. Returns false when the line changed meanwhile.
 */
function apply(sql: SqlStorage, access: Access & { via?: Via }, userId: number, line: Line, rule: Rule, reason: string | null, now: Date): boolean {
  const at = now.toISOString()
  const settled = line.bill_status === 'PAID'
  const ended = rule.to === 'CANCELED' || rule.to === 'VOID'
  const changed = sql.exec(`UPDATE resto_bill_items SET status = ?, status_reason = ?, status_changed_by = ?, status_changed_at = ?, sent_at = CASE WHEN ? THEN ? ELSE sent_at END,
      history = CASE WHEN ? THEN history ELSE json_insert(history, '$[#]', json_array(?, ?, ?, ?, ?${access.via ? ', ?' : ''})) END
    WHERE id = ? AND status = ? RETURNING id`, rule.to, reason, userId, at, rule.submit ? 1 : 0, at, ended ? 1 : 0, rule.from, rule.to, userId, at, settled ? 1 : 0, ...(access.via ? [access.via.screenId] : []), line.id, rule.from).toArray()
  if (!changed.length) return false
  if (ended) {
    sql.exec('INSERT INTO resto_item_events (item_id, from_status, to_status, actor_user_id, at, reason, settled) VALUES (?, ?, ?, ?, ?, ?, ?)', line.id, rule.from, rule.to, userId, at, reason, settled ? 1 : 0)
    const action = rule.to === 'CANCELED' ? 'item.cancel' : settled ? 'item.void_paid' : 'item.void'
    writeAudit(sql, { companyId: access.companyId, outletId: access.outletId, actorUserId: userId, entity: 'bill_item', entityId: String(line.id), action, reason: reason ?? undefined, detail: `${line.bill_number}: ${line.product_name} ×${line.qty}` })
  }
  return true
}

type Step = { line: Line; rule: Rule; reason: string | null }

/**
 * Every change one request makes to a line under the outlet's flow options, decided on copies so that nothing is
 * written unless all are allowed. With the two-step kitchen off, SENT → READY is SENT → IN_PREP → IN_PREP → READY, each
 * checked as if asked for. With the waiter screen off, a line reaching READY is also delivered by the same actor: that
 * step is implied by the outlet's choice, so the actor's role is not checked for it.
 */
function plan(sql: SqlStorage, userId: number, access: Access, flow: OutletFlow, line: Line, from: ItemStatus, to: ItemStatus, reason: string | null): Step[] | RestoError {
  const asked: [ItemStatus, ItemStatus][] = from === 'SENT' && to === 'READY' && !flow.twoStepKitchen ? [['SENT', 'IN_PREP'], ['IN_PREP', 'READY']] : [[from, to]]
  const steps: Step[] = []
  let current = line
  for (const [a, b] of asked) {
    const rule = decide(sql, userId, access, current, a, b, reason)
    if ('error' in rule) return rule
    steps.push({ line: current, rule, reason })
    current = { ...current, status: b }
  }
  if (to === 'READY' && !flow.waiterScreen) steps.push({ line: current, rule: RULES.find(r => r.from === 'READY' && r.to === 'DELIVERED')!, reason: null })
  return steps
}

/** Writes planned steps in order, then closes the bills they made eligible when the outlet closes automatically. False when a line changed meanwhile. */
function carryOut(sql: SqlStorage, access: Access & { outletId: number; via?: Via }, userId: number, flow: OutletFlow, steps: Step[], now: Date): boolean {
  for (const step of steps) if (!apply(sql, access, userId, step.line, step.rule, step.reason, now)) return false
  if (flow.autoClose) for (const billId of new Set(steps.map(s => s.line.bill_id))) closeIfDone(sql, access.companyId, access.outletId, userId, billId, now, access.via)
  return true
}

/**
 * Voids every line of a paid bill that was not delivered, for its refund: the kitchen stops and the bill can close.
 * The caller is inside a transaction with a supervisor's `scope`.
 */
export function voidUndelivered(sql: SqlStorage, scope: Access & { outletId: number }, userId: number, billId: number, reason: string, now: Date): void {
  const flow = outletFlow(sql, scope.outletId)
  const lines = sql.exec<{ id: number }>("SELECT id FROM resto_bill_items WHERE bill_id = ? AND status NOT IN ('DELIVERED', 'CANCELED', 'VOID') ORDER BY id", billId).toArray()
  for (const { id } of lines) {
    const line = loadLine(sql, scope.outletId, id)!
    const steps = plan(sql, userId, scope, flow, line, line.status, 'VOID', reason)
    if ('error' in steps || !carryOut(sql, scope, userId, flow, steps, now)) throw new Error('resto: a paid line could not be voided')
  }
  if (flow.autoClose) closeIfDone(sql, scope.companyId, scope.outletId, userId, billId, now)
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
    const flow = outletFlow(sql, outletId)
    const steps = plan(sql, userId, scope, flow, line, input.from ?? line.status, input.to, input.reason)
    if ('error' in steps) return steps
    if (!carryOut(sql, { ...scope, outletId }, userId, flow, steps, now)) throw new Error('resto: line changed inside its transaction')
    return { item: { id: line.id, billId: line.bill_id, status: steps.at(-1)!.rule.to, statusReason: input.reason } }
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
    const sent = submitLines(sql, { ...scope, outletId }, userId, billId, now)
    return 'error' in sent ? sent : { bill: loadBill(sql, outletId, billId)! }
  })
}

/**
 * The submission itself, for callers already inside a transaction with an authorized `scope`. Every line is checked
 * before anything is written, so an error leaves nothing behind. Returns how many lines were submitted.
 */
export function submitLines(sql: SqlStorage, scope: Access & { outletId: number }, userId: number, billId: number, now: Date): { count: number } | RestoError {
  const outletId = scope.outletId
  const bill = billRow(sql, outletId, billId)
  if (!bill) return notFound
  const lines = sql.exec<{ id: number }>("SELECT id FROM resto_bill_items WHERE bill_id = ? AND status = 'ADDED' ORDER BY id", billId).toArray()
    .map(row => loadLine(sql, outletId, row.id)!)
  if (!lines.length) return conflict('Tidak ada item baru untuk dikirim.', { billStatus: bill.status })
  const archived = lines.find(l => !l.skip_kitchen && !sql.exec('SELECT 1 FROM resto_stations WHERE id = ? AND active = 1', l.station_id).toArray().length)
  if (archived) return conflict(`${archived.product_name}: stasiun dapurnya sudah diarsipkan. Batalkan item ini atau aktifkan lagi stasiunnya.`, { billStatus: bill.status })
  const flow = outletFlow(sql, outletId)
  const steps: Step[] = []
  for (const line of lines) {
    const planned = plan(sql, userId, scope, flow, line, 'ADDED', line.skip_kitchen ? 'READY' : 'SENT', null)
    if ('error' in planned) return planned
    steps.push(...planned)
  }
  writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.submit', detail: `${bill.number}: ${lines.length} item` })
  if (!carryOut(sql, scope, userId, flow, steps, now)) throw new Error('resto: line changed inside its transaction')
  return { count: lines.length }
}

/**
 * Moves several lines to one state together, all or nothing: a kitchen card (one bill at one station) started or
 * finished with one tap. Each line names the state the screen showed and passes the same rules and flow as one change.
 */
export function advanceItems(storage: Storage, userId: number, outletId: number, value: unknown, now = new Date()): { items: { id: number; billId: number; status: ItemStatus }[] } | RestoError {
  const input = parseAdvance(value)
  if (!input) return { error: 'Perubahan status tidak valid: isi status tujuan dan 1–100 item dengan status asalnya.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId })
    if ('error' in scope) return scope
    const flow = outletFlow(sql, outletId)
    const steps: Step[] = []
    const items: { id: number; billId: number; status: ItemStatus }[] = []
    for (const item of input.items) {
      const line = loadLine(sql, outletId, item.id)
      if (!line) return notFound
      const planned = plan(sql, userId, scope, flow, line, item.from, input.to, null)
      if ('error' in planned) return planned
      steps.push(...planned)
      items.push({ id: line.id, billId: line.bill_id, status: planned.at(-1)!.rule.to })
    }
    if (!carryOut(sql, { ...scope, outletId }, userId, flow, steps, now)) throw new Error('resto: line changed inside its transaction')
    return { items }
  })
}

/**
 * Advances kitchen lines from a paired KDS screen (no logged-in user; actions are recorded under `actorUserId`, the
 * manager who paired the screen). Only IN_PREP and READY are allowed, and if `allowedStationIds` is non-empty every
 * line must belong to one of those stations.
 */
export function advanceItemsForScreen(
  storage: Storage,
  companyId: number,
  outletId: number,
  actorUserId: number,
  allowedStationIds: number[] | null,
  value: unknown,
  via: Via,
  now = new Date(),
): { items: { id: number; billId: number; status: ItemStatus }[] } | RestoError {
  const input = parseAdvance(value)
  if (!input || (input.to !== 'IN_PREP' && input.to !== 'READY')) {
    return { error: 'Perubahan status tidak valid: layar dapur hanya dapat menandai mulai atau selesai.', status: 400 }
  }
  const allowed = allowedStationIds ? new Set(allowedStationIds) : null
  const scope: Access & { outletId: number; via: Via } = { companyId, outletId, role: 'supervisor', via }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const flow = outletFlow(sql, outletId)
    const steps: Step[] = []
    const items: { id: number; billId: number; status: ItemStatus }[] = []
    for (const item of input.items) {
      const line = loadLine(sql, outletId, item.id)
      if (!line) return notFound
      if (allowed && (line.station_id === null || !allowed.has(line.station_id))) return forbidden
      const planned = plan(sql, actorUserId, scope, flow, line, item.from, input.to, null)
      if ('error' in planned) return planned
      steps.push(...planned)
      items.push({ id: line.id, billId: line.bill_id, status: planned.at(-1)!.rule.to })
    }
    if (!carryOut(sql, scope, actorUserId, flow, steps, now)) throw new Error('resto: line changed inside its transaction')
    return { items }
  })
}

/** Marks one READY line as DELIVERED from a paired waiter screen (recording `actorUserId`, the manager who paired it). */
export function deliverItemForScreen(
  storage: Storage,
  companyId: number,
  outletId: number,
  actorUserId: number,
  itemId: number,
  via: Via,
  now = new Date(),
): ItemResult | RestoError {
  const scope: Access & { outletId: number; via: Via } = { companyId, outletId, role: 'supervisor', via }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const line = loadLine(sql, outletId, itemId)
    if (!line) return notFound
    const flow = outletFlow(sql, outletId)
    const steps = plan(sql, actorUserId, scope, flow, line, 'READY', 'DELIVERED', null)
    if ('error' in steps) return steps
    if (!carryOut(sql, scope, actorUserId, flow, steps, now)) throw new Error('resto: line changed inside its transaction')
    return { item: { id: line.id, billId: line.bill_id, status: steps.at(-1)!.rule.to, statusReason: null } }
  })
}
