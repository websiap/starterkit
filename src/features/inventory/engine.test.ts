import { describe, expect, it } from 'vitest'
import { LedgerError } from '@/features/ledger/posting'
import { averageCost, changeStart, planChange, planItem, RECOMPUTE_LIMIT, stockUnchanged, unitCostOf, type ItemInput, type NewMovement, type PlannedMovement, type StoredMovement } from './engine'

const U = 1000 // one unit, in thousandths
const SOURCE = { type: 'invoice', id: 99 }

const move = (date: string, direction: 'in' | 'out', units: number, cost = 0, over: Partial<NewMovement> = {}): NewMovement =>
  ({ date, direction, quantity: units * U, givenCost: cost, costBasis: direction === 'in' ? 'given' : 'average', sourceLineId: null, ...over })

let nextId = 1
/** Stores movements as a database would: replays them from nothing through the engine, one source each, in the given order. */
function build(list: { source: [string, number]; move: NewMovement }[]) {
  let seq = 1
  let stored: StoredMovement[] = []
  for (const { source, move: m } of list) {
    const plan = planItem({ itemId: 1, from: m.date, before: before(stored, m.date), lastPositive: lastPositive(stored, m.date), existing: stored.filter((s) => s.date >= m.date), add: [m] }, { type: source[0], id: source[1] }, seq)
    seq = plan.nextSeq
    stored = merge(stored, plan.plan.movements, plan.plan.deleteIds)
  }
  return stored
}

const order = (a: StoredMovement, b: StoredMovement) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.direction === b.direction ? a.seq - b.seq : a.direction === 'in' ? -1 : 1)
function merge(stored: StoredMovement[], planned: PlannedMovement[], deleteIds: number[]): StoredMovement[] {
  const byId = new Map(stored.filter((s) => !deleteIds.includes(s.id)).map((s) => [s.id, s]))
  for (const p of planned) {
    const id = p.id ?? nextId++
    byId.set(id, { id, date: p.date, direction: p.direction, quantity: p.quantity, givenCost: p.givenCost, totalCost: p.totalCost, costBasis: p.costBasis, sourceLineId: p.sourceLineId, seq: p.seq, sourceType: p.sourceType, sourceId: p.sourceId, qtyAfter: p.qtyAfter, valueAfter: p.valueAfter })
  }
  return [...byId.values()].sort(order)
}
function before(stored: StoredMovement[], from: string) {
  const last = stored.filter((s) => s.date < from).at(-1)
  return { qty: last?.qtyAfter ?? 0, value: last?.valueAfter ?? 0 }
}
function lastPositive(stored: StoredMovement[], from: string) {
  const last = stored.filter((s) => s.date < from && s.qtyAfter > 0).at(-1)
  return last ? { qty: last.qtyAfter, value: last.valueAfter } : null
}

/** The engine applied to a stored set, as the server will: loads from the change's first date, plans, writes back. */
function change(stored: StoredMovement[], source: { type: string; id: number }, add: NewMovement[], seq = 1000) {
  const old = stored.filter((s) => s.sourceType === source.type && s.sourceId === source.id)
  const from = changeStart(old, add)!
  const input: ItemInput = { itemId: 1, label: 'Kopi', from, before: before(stored, from), lastPositive: lastPositive(stored, from), existing: stored.filter((s) => s.date >= from), add }
  const plan = planChange([input], source, seq)
  return { plan, stored: merge(stored, plan.items[0]!.movements, plan.items[0]!.deleteIds) }
}

/** AC-F7-05: the stored balances equal a fresh replay of the item's movements. */
function expectFreshReplay(stored: StoredMovement[]) {
  let rebuilt: StoredMovement[] = []
  let seq = 1
  for (const m of [...stored].sort(order)) {
    const result = planItem({ itemId: 1, from: m.date, before: before(rebuilt, m.date), lastPositive: lastPositive(rebuilt, m.date), existing: rebuilt.filter((r) => r.date >= m.date), add: [m] }, { type: m.sourceType, id: m.sourceId }, seq)
    seq = result.nextSeq
    rebuilt = merge(rebuilt, result.plan.movements, result.plan.deleteIds)
  }
  expect(rebuilt.map((m) => [m.date, m.direction, m.totalCost, m.qtyAfter, m.valueAfter])).toEqual(stored.map((m) => [m.date, m.direction, m.totalCost, m.qtyAfter, m.valueAfter]))
}

const refusal = (run: () => unknown) => { try { run() } catch (e) { return e as LedgerError } throw new Error('did not throw') }

describe('moving average', () => {
  it('costs a sale at the running average and keeps the balance', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) },
      { source: ['bill', 2], move: move('2026-01-03', 'in', 10, 200_000) },
      { source: ['invoice', 1], move: move('2026-01-04', 'out', 5) },
    ])
    // 20 units worth 300.000: average 15.000; 5 units leave at 75.000
    expect(stored.at(-1)).toMatchObject({ totalCost: 75_000, qtyAfter: 15 * U, valueAfter: 225_000 })
    expectFreshReplay(stored)
  })

  it('takes the cost from totals, not from a rounded unit cost', () => {
    // 3 units for 100: unit cost 33,33…; one unit leaves at round(100/3) = 33, then 2 at the exact rest
    expect(averageCost(U, 100, 3 * U)).toBe(33)
    expect(averageCost(U, 200, 3 * U)).toBe(67)
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 3, 100) },
      { source: ['invoice', 1], move: move('2026-01-03', 'out', 1) },
      { source: ['invoice', 2], move: move('2026-01-04', 'out', 2) },
    ])
    expect(stored.map((m) => m.totalCost)).toEqual([100, 33, 67])
    expect(stored.at(-1)).toMatchObject({ qtyAfter: 0, valueAfter: 0 })
  })

  it('leaves no value on a zero quantity', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 7, 1_001) },
      { source: ['invoice', 1], move: move('2026-01-03', 'out', 3) },
      { source: ['invoice', 2], move: move('2026-01-04', 'out', 4) },
    ])
    expect(stored.at(-1)).toMatchObject({ qtyAfter: 0, valueAfter: 0 })
    expect(stored.reduce((sum, m) => sum + (m.direction === 'out' ? m.totalCost : 0), 0)).toBe(1_001)
  })

  it('handles quantity × value past 2^53 with BigInt', () => {
    const value = 4_000_000_000_000_000 // about 2^52
    expect(averageCost(3 * U, value, 4 * U)).toBe(3_000_000_000_000_000)
    expect(averageCost(5_000_000_000, value, 7_000_000_000)).toBe(Math.round(value * 5 / 7))
  })

  it('shows the unit cost rounded', () => {
    expect(unitCostOf(100, 3 * U)).toBe(33)
    expect(unitCostOf(10_000, 500)).toBe(20_000)
    expect(unitCostOf(5, 0)).toBe(0)
  })
})

describe('order of movements', () => {
  it('takes same-day inbound before outbound, whatever the order of entry', () => {
    const stored = build([{ source: ['bill', 1], move: move('2026-01-02', 'in', 5, 50_000) }])
    const sale = change(stored, { type: 'invoice', id: 1 }, [move('2026-01-05', 'out', 5)])
    const bill = change(sale.stored, { type: 'bill', id: 2 }, [move('2026-01-05', 'in', 3, 36_000)])
    expect(bill.stored.map((m) => m.direction)).toEqual(['in', 'in', 'out'])
    expectFreshReplay(bill.stored)
  })

  it('refuses a sale entered before the stock exists on any earlier date', () => {
    const stored = build([{ source: ['bill', 1], move: move('2026-01-10', 'in', 5, 50_000) }])
    const error = refusal(() => change(stored, SOURCE, [move('2026-01-09', 'out', 1)]))
    expect(error).toBeInstanceOf(LedgerError)
    expect(error.message).toContain('Kopi')
    expect(error.message).toContain('9 Jan 2026')
  })

  it('keeps the seq of a row whose date stays, and gives a new one when the date changes', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) },
      { source: ['invoice', 1], move: move('2026-01-03', 'out', 1) },
    ])
    const sale = stored.find((m) => m.sourceType === 'invoice')!
    const same = change(stored, { type: 'invoice', id: 1 }, [move('2026-01-03', 'out', 2)])
    expect(same.stored.find((m) => m.sourceType === 'invoice')!.seq).toBe(sale.seq)
    const moved = change(stored, { type: 'invoice', id: 1 }, [move('2026-01-04', 'out', 1)], 500)
    expect(moved.stored.find((m) => m.sourceType === 'invoice')!.seq).toBe(500)
  })
})

describe('recompute', () => {
  it('re-costs the sales after a backdated purchase (AC-F7-02)', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) }, // 10.000 each
      { source: ['invoice', 1], move: move('2026-01-10', 'out', 4) },
      { source: ['invoice', 2], move: move('2026-01-20', 'out', 2) },
    ])
    expect(stored.filter((m) => m.direction === 'out').map((m) => m.totalCost)).toEqual([40_000, 20_000])
    const result = change(stored, { type: 'bill', id: 2 }, [move('2026-01-05', 'in', 10, 200_000)]) // 20.000 each
    // after the new bill on 5 Jan: 20 units, 300.000; the sale of 4 on 10 Jan costs 60.000, then 2 at 16 units / 240.000 = 15.000 each
    expect(result.stored.filter((m) => m.direction === 'out').map((m) => m.totalCost)).toEqual([60_000, 30_000])
    expect(result.stored.at(-1)).toMatchObject({ qtyAfter: 14 * U, valueAfter: 210_000 })
    const sales = result.plan.items[0]!.movements.filter((m) => m.direction === 'out')
    expect(sales.every((m) => m.costChanged && m.status === 'changed')).toBe(true)
    expect(result.plan.replayed).toBe(3) // the new bill and the two sales
    expectFreshReplay(result.stored)
  })

  it('leaves the earlier movements out of the replay', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) },
      { source: ['invoice', 1], move: move('2026-01-03', 'out', 1) },
      { source: ['invoice', 2], move: move('2026-02-03', 'out', 1) },
    ])
    const result = change(stored, { type: 'bill', id: 2 }, [move('2026-02-01', 'in', 1, 50_000)])
    expect(result.plan.replayed).toBe(2) // the bill and the February sale, not January
  })

  it('moves a purchase to a later date: replays from the earlier of the two dates', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) },
      { source: ['bill', 2], move: move('2026-01-05', 'in', 10, 300_000) },
      { source: ['invoice', 1], move: move('2026-01-10', 'out', 10) },
    ])
    expect(stored.at(-1)!.totalCost).toBe(200_000) // 20 units, 400.000: 20.000 each
    const result = change(stored, { type: 'bill', id: 2 }, [move('2026-01-12', 'in', 10, 300_000)])
    expect(result.plan.replayed).toBe(2) // from 5 Jan: the sale and the moved bill; the first bill is before
    expect(result.stored.find((m) => m.direction === 'out')).toMatchObject({ totalCost: 100_000, qtyAfter: 0, valueAfter: 0 })
    expectFreshReplay(result.stored)
  })

  it('recomputes after an edit that raises a purchase cost and after a delete', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) },
      { source: ['invoice', 1], move: move('2026-01-10', 'out', 5) },
    ])
    const dearer = change(stored, { type: 'bill', id: 1 }, [move('2026-01-02', 'in', 10, 150_000)])
    expect(dearer.stored.find((m) => m.direction === 'out')).toMatchObject({ totalCost: 75_000, valueAfter: 75_000 })
    const gone = change(build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) },
      { source: ['bill', 2], move: move('2026-01-03', 'in', 10, 200_000) },
      { source: ['invoice', 1], move: move('2026-01-10', 'out', 5) },
    ]), { type: 'bill', id: 2 }, [])
    expect(gone.plan.items[0]!.deleteIds).toHaveLength(1)
    expect(gone.stored.find((m) => m.direction === 'out')).toMatchObject({ totalCost: 50_000, qtyAfter: 5 * U, valueAfter: 50_000 })
    expectFreshReplay(gone.stored)
  })
})

describe('guards', () => {
  const stocked = () => build([
    { source: ['bill', 1], move: move('2026-01-02', 'in', 5, 50_000) },
    { source: ['invoice', 1], move: move('2026-01-10', 'out', 4) },
  ])

  it('refuses a sale over the quantity on hand, naming the item and date (AC-F7-03)', () => {
    const error = refusal(() => change(stocked(), { type: 'invoice', id: 2 }, [move('2026-01-12', 'out', 2)]))
    expect(error.message).toBe('Stok Kopi pada 12 Jan 2026 tidak cukup: tersedia 1, diperlukan 2.')
    expect(error.status).toBe(409)
  })

  it('refuses deleting or shrinking a purchase that later sales rely on, at the date of the sale', () => {
    const stored = stocked()
    expect(refusal(() => change(stored, { type: 'bill', id: 1 }, [])).message).toContain('10 Jan 2026')
    expect(refusal(() => change(stored, { type: 'bill', id: 1 }, [move('2026-01-02', 'in', 3, 30_000)])).message).toContain('10 Jan 2026')
  })

  it('refuses moving a purchase after the sale that needs it', () => {
    expect(refusal(() => change(stocked(), { type: 'bill', id: 1 }, [move('2026-01-11', 'in', 5, 50_000)])).message).toContain('10 Jan 2026')
  })

  it('refuses a later sale made impossible by a sale moved earlier', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 5, 50_000) },
      { source: ['invoice', 1], move: move('2026-01-10', 'out', 3) },
      { source: ['invoice', 2], move: move('2026-01-20', 'out', 2) },
    ])
    expect(refusal(() => change(stored, { type: 'invoice', id: 1 }, [move('2026-01-05', 'out', 4)])).message).toContain('20 Jan 2026')
  })

  it('refuses a purchase return that would leave a negative value', () => {
    const error = refusal(() => change(stocked(), { type: 'vendor_credit', id: 1 }, [move('2026-01-11', 'out', 0.5, 20_000, { costBasis: 'given' })]))
    expect(error.message).toContain('minus')
  })
})

describe('purchase returns', () => {
  const stocked = () => build([{ source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) }])

  it('leaves at the credited value and the average adjusts', () => {
    const result = change(stocked(), { type: 'vendor_credit', id: 1 }, [move('2026-01-05', 'out', 2, 30_000, { costBasis: 'given' })])
    const row = result.plan.items[0]!.movements.find((m) => m.sourceType === 'vendor_credit')!
    expect(row).toMatchObject({ totalCost: 30_000, qtyAfter: 8 * U, valueAfter: 70_000, returnDifference: 0 })
  })

  it('takes the exact remaining value when it empties the stock, and reports the difference', () => {
    const result = change(stocked(), { type: 'vendor_credit', id: 1 }, [move('2026-01-05', 'out', 10, 120_000, { costBasis: 'given' })])
    const row = result.plan.items[0]!.movements.find((m) => m.sourceType === 'vendor_credit')!
    expect(row).toMatchObject({ totalCost: 100_000, qtyAfter: 0, valueAfter: 0, returnDifference: 20_000 })
  })

  it('makes the difference appear, change, and go as later changes move the place', () => {
    const emptied = change(stocked(), { type: 'vendor_credit', id: 1 }, [move('2026-01-05', 'out', 10, 120_000, { costBasis: 'given' })])
    // a purchase dated before it: the return no longer empties the stock, so no difference
    const later = change(emptied.stored, { type: 'bill', id: 2 }, [move('2026-01-04', 'in', 5, 50_000)])
    const row = later.plan.items[0]!.movements.find((m) => m.sourceType === 'vendor_credit')!
    expect(row).toMatchObject({ givenCost: 120_000, totalCost: 120_000, returnDifference: 0, costChanged: true, qtyAfter: 5 * U, valueAfter: 30_000 })
    expectFreshReplay(later.stored)
  })
})

describe('average at zero stock', () => {
  const emptied = () => build([
    { source: ['bill', 1], move: move('2026-01-02', 'in', 4, 40_000) },
    { source: ['invoice', 1], move: move('2026-01-05', 'out', 4) },
  ])

  it('takes the last average for an average inbound movement (a sales return)', () => {
    const result = change(emptied(), { type: 'credit_note', id: 1 }, [move('2026-01-08', 'in', 1, 0, { costBasis: 'average' })])
    expect(result.plan.items[0]!.movements.at(-1)).toMatchObject({ totalCost: 10_000, qtyAfter: U, valueAfter: 10_000 })
  })

  it('takes the running average when there is stock', () => {
    const stored = build([{ source: ['bill', 1], move: move('2026-01-02', 'in', 4, 50_000) }])
    const result = change(stored, { type: 'credit_note', id: 1 }, [move('2026-01-08', 'in', 2, 0, { costBasis: 'average' })])
    expect(result.plan.items[0]!.movements.at(-1)).toMatchObject({ totalCost: 25_000, valueAfter: 75_000 })
  })

  it('refuses an average inbound movement for an item that never had stock', () => {
    const error = refusal(() => change([], { type: 'credit_note', id: 1 }, [move('2026-01-08', 'in', 1, 0, { costBasis: 'average' })]))
    expect(error.message).toContain('biaya rata-rata')
  })

  it('refuses a recompute that leaves such a movement without an average', () => {
    const stored = build([
      { source: ['bill', 1], move: move('2026-01-02', 'in', 4, 40_000) },
      { source: ['invoice', 1], move: move('2026-01-05', 'out', 4) },
      { source: ['credit_note', 1], move: move('2026-01-08', 'in', 1, 0, { costBasis: 'average' }) },
    ])
    expect(refusal(() => change(stored, { type: 'bill', id: 1 }, [move('2026-01-09', 'in', 4, 40_000)]))).toBeInstanceOf(LedgerError)
  })
})

describe('value adjustments', () => {
  const stocked = () => build([{ source: ['bill', 1], move: move('2026-01-02', 'in', 4, 40_000) }])

  it('raises or lowers the value on a held quantity', () => {
    const up = change(stocked(), { type: 'adjustment', id: 1 }, [move('2026-01-05', 'in', 0, 8_000)])
    expect(up.stored.at(-1)).toMatchObject({ qtyAfter: 4 * U, valueAfter: 48_000 })
    const down = change(stocked(), { type: 'adjustment', id: 1 }, [move('2026-01-05', 'out', 0, 8_000, { costBasis: 'given' })])
    expect(down.stored.at(-1)).toMatchObject({ qtyAfter: 4 * U, valueAfter: 32_000 })
  })

  it('refuses a value change at zero quantity and one below zero value', () => {
    expect(refusal(() => change([], { type: 'adjustment', id: 1 }, [move('2026-01-05', 'in', 0, 8_000)])).message).toContain('stoknya nol')
    expect(refusal(() => change(stocked(), { type: 'adjustment', id: 1 }, [move('2026-01-05', 'out', 0, 41_000, { costBasis: 'given' })])).message).toContain('minus')
  })
})

describe('only changed items are replayed (AC-F7-09)', () => {
  const stored = () => build([
    { source: ['bill', 1], move: move('2026-01-02', 'in', 10, 100_000) },
    { source: ['invoice', 1], move: move('2026-01-10', 'out', 4, 0, { sourceLineId: 1 }) },
    { source: ['invoice', 2], move: move('2026-01-20', 'out', 2) },
  ])

  it('replays nothing when date, item, quantity, and given cost are the same', () => {
    const result = change(stored(), { type: 'invoice', id: 1 }, [move('2026-01-10', 'out', 4, 0, { sourceLineId: 7 })])
    expect(result.plan.replayed).toBe(0)
    expect(result.plan.items[0]!.movements.map((m) => m.status)).toEqual(['relinked'])
    const again = change(stored(), { type: 'invoice', id: 1 }, [move('2026-01-10', 'out', 4, 0, { sourceLineId: 1 })])
    expect(again.plan.items[0]!.movements.map((m) => m.status)).toEqual(['same'])
  })

  it('is unchanged whatever the order of the lines and whatever the average cost field says', () => {
    const a = [move('2026-01-10', 'out', 4), move('2026-01-10', 'out', 1)]
    const b = [move('2026-01-10', 'out', 1, 555), move('2026-01-10', 'out', 4, 999)]
    expect(stockUnchanged(a, b)).toBe(true)
    expect(stockUnchanged(a, [move('2026-01-10', 'out', 4)])).toBe(false)
    expect(stockUnchanged([move('2026-01-02', 'in', 4, 100)], [move('2026-01-02', 'in', 4, 101)])).toBe(false)
  })

  it('replays an old document edited without touching its stock even past the limit', () => {
    const plan = planChange([{ itemId: 1, from: '2026-01-10', before: { qty: 0, value: 0 }, lastPositive: null, existing: [], add: [] }], SOURCE, 1, 0)
    expect(plan.replayed).toBe(0)
  })
})

describe('the limit', () => {
  it('is 10,000 and refuses a change that replays more, with the count (AC-F7-06)', () => {
    expect(RECOMPUTE_LIMIT).toBe(10_000)
    const rows: StoredMovement[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, date: '2026-02-01', direction: 'out', quantity: U, givenCost: 0, totalCost: 10, costBasis: 'average', sourceLineId: null, seq: i + 1, sourceType: 'invoice', sourceId: i + 1, qtyAfter: 0, valueAfter: 0 }))
    const input: ItemInput = { itemId: 1, label: 'Kopi', from: '2026-01-01', before: { qty: 0, value: 0 }, lastPositive: null, existing: rows, add: [move('2026-01-01', 'in', 100, 1_000)] }
    const error = refusal(() => planChange([input], { type: 'bill', id: 1 }, 100, 5))
    expect(error.message).toContain('7 gerakan')
    expect(error.status).toBe(409)
  })

  it('counts across the items of the change', () => {
    const item = (itemId: number): ItemInput => ({ itemId, from: '2026-01-01', before: { qty: 0, value: 0 }, lastPositive: null, existing: [], add: [move('2026-01-01', 'in', 1, 100)] })
    expect(planChange([item(1), item(2), item(3)], { type: 'bill', id: 1 }, 1, 3).replayed).toBe(3)
    expect(refusal(() => planChange([item(1), item(2), item(3)], { type: 'bill', id: 1 }, 1, 2)).message).toContain('3 gerakan')
  })

  it('replays 10,000 movements (the limit) quickly', () => {
    const rows: StoredMovement[] = Array.from({ length: 9_999 }, (_, i) => ({ id: i + 1, date: '2026-03-01', direction: 'out', quantity: U, givenCost: 0, totalCost: 0, costBasis: 'average', sourceLineId: null, seq: i + 1, sourceType: 'invoice', sourceId: i + 1, qtyAfter: 0, valueAfter: 0 }))
    const input: ItemInput = { itemId: 1, from: '2026-01-01', before: { qty: 0, value: 0 }, lastPositive: null, existing: rows, add: [move('2026-01-01', 'in', 10_050, 150_000_000)] }
    const start = Date.now()
    const plan = planChange([input], { type: 'bill', id: 1 }, 20_000)
    expect(plan.replayed).toBe(10_000)
    expect(plan.items[0]!.movements.at(-1)).toMatchObject({ qtyAfter: 51 * U })
    expect(Date.now() - start).toBeLessThan(1_000)
  })
})
