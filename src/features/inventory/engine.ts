// The stock engine (F7 S1, ADR 0004). Pure: no SQL, no posting. Given an item's movements and a change to one source's
// movements, it says what every later movement becomes (cost, balance after) and which ones to write. Later steps
// load rows, call it inside `posting(...)`, write what it returns, and post the cost entries of the movements whose
// cost changed.
//
// Order of movements: by date, then inbound before outbound on the same date, then `seq` (order of entry).
// Quantities are thousandths, money is the base currency's minor unit. Quantity × value goes through BigInt.
import { formatQuantity } from '@/features/ledger/document-format'
import { showDate } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'

/** The most movements a change may replay, across all its items (ADR 0004, section 5; measured by `bun run bench:inventory`). */
export const RECOMPUTE_LIMIT = 10_000

export type Direction = 'in' | 'out'
/** `given`: the cost comes with the movement. `average`: the running average at its place. `derived`: production, not yet. */
export type CostBasis = 'given' | 'average' | 'derived'

/** What a source asks for: one movement of one item. */
export type NewMovement = {
  date: string
  direction: Direction
  /** Thousandths; zero only for a revaluation (`given`, changes the value alone). */
  quantity: number
  /** The cost a `given` movement comes with (a bill's cost, a purchase return's credited value); 0 for `average`. */
  givenCost: number
  costBasis: CostBasis
  sourceLineId: number | null
}

/** A row of `stock_movements`. */
export type StoredMovement = NewMovement & {
  id: number
  seq: number
  /** The value that moved: the average cost, or the given cost (a return that empties the stock takes the rest instead). */
  totalCost: number
  sourceType: string
  sourceId: number
  qtyAfter: number
  valueAfter: number
}

/** Quantity and value on hand after some movement (or before the first). */
export type Balance = { qty: number; value: number }

export type MoveStatus = 'new' | 'changed' | 'relinked' | 'same'

/** A movement as it must be after the change. `id` is null for one to insert. */
export type PlannedMovement = NewMovement & {
  id: number | null
  seq: number
  sourceType: string
  sourceId: number
  /** `round(totalCost × 1000 / quantity)`: the average shown, never used for arithmetic. */
  unitCost: number
  totalCost: number
  qtyAfter: number
  valueAfter: number
  /** A purchase return that emptied the stock: `givenCost` minus `totalCost` (the difference to post), else 0. */
  returnDifference: number
  status: MoveStatus
  /** The cost differs from the stored one (or there was none): its cost entries are posted again. */
  costChanged: boolean
}

export type ItemInput = {
  itemId: number
  /** How the item is named in a refusal. */
  label?: string
  /** First date the change can touch (`changeStart`); `existing` holds every movement of the item from it on. */
  from: string
  /** The balance after the last movement dated before `from`. */
  before: Balance
  /** The balance after the last earlier movement that left a positive quantity (for an average at zero stock), or null. */
  lastPositive: Balance | null
  /** Every stored movement of the item dated `from` or later, in any order, including the source's own. */
  existing: StoredMovement[]
  /** What the source now asks for on this item (nothing, when it no longer moves it). */
  add: NewMovement[]
}

export type ItemPlan = {
  itemId: number
  /** Movements replayed (0 when the source's stock lines did not change). */
  replayed: number
  /** The item's movements from `from` as they must be, in order; with the source's own changed rows, all that need writing are those whose status is not `same`. */
  movements: PlannedMovement[]
  /** Rows of the source to delete. */
  deleteIds: number[]
}

export type ChangePlan = { items: ItemPlan[]; replayed: number; nextSeq: number }

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

/** Primary order: date, inbound first, then entry order. */
export function compareMovements(a: { date: string; direction: Direction; seq: number }, b: { date: string; direction: Direction; seq: number }): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  if (a.direction !== b.direction) return a.direction === 'in' ? -1 : 1
  return a.seq - b.seq
}

/** `round(quantity × value / onHand)`, half up, from totals; the whole value when the quantity is all that is on hand. */
export function averageCost(quantity: number, value: number, onHand: number): number {
  if (quantity === 0 || value === 0) return 0
  if (quantity === onHand) return value
  const q = BigInt(quantity), v = BigInt(value), h = BigInt(onHand)
  return safe((2n * q * v + h) / (2n * h))
}

/** `round(total × 1000 / quantity)`: the rounded unit cost for display. */
export function unitCostOf(totalCost: number, quantity: number): number {
  if (quantity === 0) return 0
  const q = BigInt(quantity)
  return safe((2n * BigInt(totalCost) * 1000n + q) / (2n * q))
}

function safe(value: bigint): number {
  if (value > MAX_SAFE || value < -MAX_SAFE) throw new RangeError('Nilai persediaan terlalu besar.')
  return Number(value)
}

const sourceKey = (m: { sourceType: string; sourceId: number }) => `${m.sourceType}:${m.sourceId}`

/** What makes two movements of a source "the same stock line": everything the stock depends on. */
const fingerprint = (m: NewMovement) =>
  `${m.date}|${m.direction}|${m.quantity}|${m.costBasis}|${m.costBasis === 'average' ? '' : m.givenCost}`

/** The first date a change can touch: the earlier of the source's old dates and its new ones; null when there are neither. */
export function changeStart(old: readonly Pick<NewMovement, 'date'>[], add: readonly Pick<NewMovement, 'date'>[]): string | null {
  let first: string | null = null
  for (const m of [...old, ...add]) if (first === null || m.date < first) first = m.date
  return first
}

/** The source's stock lines did not change: same dates, directions, quantities, and given costs (a memo, a price, an order of lines do not count). */
export function stockUnchanged(old: readonly NewMovement[], add: readonly NewMovement[]): boolean {
  if (old.length !== add.length) return false
  const counts = new Map<string, number>()
  for (const m of old) counts.set(fingerprint(m), (counts.get(fingerprint(m)) ?? 0) + 1)
  for (const m of add) {
    const left = counts.get(fingerprint(m)) ?? 0
    if (left === 0) return false
    counts.set(fingerprint(m), left - 1)
  }
  return true
}

type Pairing = { kept: Map<NewMovement, StoredMovement>; deleted: StoredMovement[] }

/**
 * Pairs what the source now asks for with the rows it already has, so a row keeps its id and `seq` when its place does
 * not change: identical lines first, then the rest in order.
 */
function pair(old: StoredMovement[], add: NewMovement[]): Pairing {
  const kept = new Map<NewMovement, StoredMovement>()
  const free = [...old].sort((a, b) => a.seq - b.seq || a.id - b.id)
  const rest: NewMovement[] = []
  for (const m of add) {
    const at = free.findIndex((o) => fingerprint(o) === fingerprint(m))
    if (at >= 0) kept.set(m, free.splice(at, 1)[0]!)
    else rest.push(m)
  }
  for (const m of rest) {
    const row = free.shift()
    if (row) kept.set(m, row)
  }
  return { kept, deleted: free }
}

function refuse(code: string, message: string): never {
  throw new LedgerError(message, code, 409)
}

type Replayed = { totalCost: number; qtyAfter: number; valueAfter: number; returnDifference: number }

/**
 * Replays ordered movements from a balance. `average` movements take the running average (or the last positive one at
 * zero stock); `given` ones keep their cost. Refuses what would leave a negative quantity or value.
 */
function replay(
  ordered: { date: string; direction: Direction; quantity: number; givenCost: number; costBasis: CostBasis }[],
  before: Balance,
  lastPositive: Balance | null,
  label: string,
): Replayed[] {
  let qty = before.qty
  let value = before.value
  let positive = qty > 0 ? { qty, value } : lastPositive
  const out: Replayed[] = []
  for (const m of ordered) {
    const where = `${label} pada ${showDate(m.date)}`
    if (m.costBasis === 'derived') throw new Error('Biaya turunan (produksi) belum didukung.')
    if (m.quantity < 0 || m.givenCost < 0 || !Number.isSafeInteger(m.quantity) || !Number.isSafeInteger(m.givenCost)) throw new RangeError('Jumlah dan nilai harus bilangan bulat tidak negatif.')
    if (m.quantity === 0 && m.costBasis !== 'given') throw new RangeError('Gerakan tanpa jumlah harus bernilai tertentu.')
    let cost = m.givenCost
    let difference = 0
    if (m.quantity === 0) {
      // A revaluation: only the value moves, and only where there is stock for it to sit on.
      if (qty === 0) refuse('quantity', `Nilai ${where} tidak bisa diubah: stoknya nol.`)
      if (m.direction === 'in') value += cost
      else {
        if (cost > value) refuse('value', `Nilai persediaan ${where} akan minus: tersisa ${value}, dikurangi ${cost}.`)
        value -= cost
      }
    } else if (m.direction === 'in') {
      if (m.costBasis === 'average') {
        const basis = qty > 0 ? { qty, value } : positive
        if (!basis) refuse('cost', `${label} belum punya biaya rata-rata pada ${showDate(m.date)}: belum pernah ada stoknya. Isi nilainya.`)
        cost = averageCost(m.quantity, basis.value, basis.qty)
      }
      qty += m.quantity
      value += cost
    } else {
      if (m.quantity > qty) refuse('quantity', `Stok ${where} tidak cukup: tersedia ${formatQuantity(qty)}, diperlukan ${formatQuantity(m.quantity)}.`)
      if (m.costBasis === 'average') cost = averageCost(m.quantity, value, qty)
      else if (m.quantity === qty) {
        // A purchase return that empties the stock takes the exact remaining value; the credited one differs by this.
        difference = m.givenCost - value
        cost = value
      } else if (cost > value) refuse('value', `Nilai persediaan ${where} akan minus: tersisa ${value}, dikurangi ${cost}.`)
      qty -= m.quantity
      value -= cost
    }
    if (!Number.isSafeInteger(value)) throw new RangeError('Nilai persediaan terlalu besar.')
    if (qty > 0) positive = { qty, value }
    out.push({ totalCost: cost, qtyAfter: qty, valueAfter: value, returnDifference: difference })
  }
  return out
}

/**
 * What one source's change does to one item: removes the source's rows from `existing`, merges what it now asks for
 * into the item's order, and replays from `from`. An item whose stock lines did not change is not replayed.
 */
export function planItem(input: ItemInput, source: { type: string; id: number }, nextSeq: number): { plan: ItemPlan; nextSeq: number } {
  const label = input.label ?? `Barang #${input.itemId}`
  const mine = input.existing.filter((m) => sourceKey(m) === sourceKey({ sourceType: source.type, sourceId: source.id }))
  const { kept, deleted } = pair(mine, input.add)

  if (stockUnchanged(mine, input.add)) {
    const movements: PlannedMovement[] = []
    for (const m of input.add) {
      const row = kept.get(m)!
      const status: MoveStatus = row.sourceLineId === m.sourceLineId ? 'same' : 'relinked'
      movements.push({ ...row, sourceLineId: m.sourceLineId, unitCost: unitCostOf(row.totalCost, row.quantity), returnDifference: 0, status, costChanged: false })
    }
    return { plan: { itemId: input.itemId, replayed: 0, movements, deleteIds: [] }, nextSeq }
  }

  const planned: PlannedMovement[] = []
  const own = new Set(mine)
  const rows = input.existing.filter((m) => !own.has(m))
  for (const m of rows) planned.push({ ...m, unitCost: 0, returnDifference: 0, status: 'same', costChanged: false })
  for (const m of input.add) {
    const row = kept.get(m)
    // A row keeps its seq when its date does not change; a new date goes to the end of that date.
    const seq = row && row.date === m.date ? row.seq : nextSeq++
    planned.push({
      ...m, id: row?.id ?? null, seq, sourceType: source.type, sourceId: source.id, unitCost: 0, totalCost: 0, qtyAfter: 0, valueAfter: 0,
      returnDifference: 0, status: row ? 'changed' : 'new', costChanged: true,
    })
  }
  planned.sort(compareMovements)
  const stored = new Map(input.existing.map((m) => [m.id, m]))
  const done = replay(planned, input.before, input.lastPositive, label)
  planned.forEach((m, i) => {
    const r = done[i]!
    const old = m.id === null ? undefined : stored.get(m.id)
    m.unitCost = unitCostOf(r.totalCost, m.quantity)
    m.returnDifference = r.returnDifference
    m.totalCost = r.totalCost
    m.qtyAfter = r.qtyAfter
    m.valueAfter = r.valueAfter
    m.costChanged = !old || old.totalCost !== r.totalCost
    const same = old && old.seq === m.seq && old.date === m.date && old.direction === m.direction && old.quantity === m.quantity &&
      old.totalCost === r.totalCost && old.qtyAfter === r.qtyAfter && old.valueAfter === r.valueAfter && old.sourceLineId === m.sourceLineId
    m.status = !old ? 'new' : same ? 'same' : 'changed'
  })
  return { plan: { itemId: input.itemId, replayed: planned.length, movements: planned, deleteIds: deleted.map((m) => m.id) }, nextSeq }
}

/**
 * The change of one source across its items: each item replays on its own, the whole refused above `limit` movements.
 * `nextSeq` is the next free `seq` (a new row, or a row whose date changed, takes one).
 */
export function planChange(items: ItemInput[], source: { type: string; id: number }, nextSeq: number, limit = RECOMPUTE_LIMIT): ChangePlan {
  const plans: ItemPlan[] = []
  let replayed = 0
  for (const input of items) {
    const result = planItem(input, source, nextSeq)
    nextSeq = result.nextSeq
    plans.push(result.plan)
    replayed += result.plan.replayed
  }
  if (replayed > limit) {
    throw new LedgerError(`Perubahan ini menghitung ulang ${replayed} gerakan stok, lebih dari batas ${limit}. Catat sebagai penyesuaian pada tanggal hari ini.`, 'date', 409)
  }
  return { items: plans, replayed, nextSeq }
}
