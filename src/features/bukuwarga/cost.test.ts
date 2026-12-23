import { describe, expect, it } from 'vitest'
import { fill, type DuesType } from './contract'
import { cellOf, costOf, monthSettled, unpaid, type LedgerHouse } from './cost'

const type: DuesType = { id: 1, name: 'Iuran', kind: 'monthly', startMonth: '2026-03', endMonth: '2026-10', dueDate: null, archived: false, rates: [{ from: '2026-03', amount: 50, vacantAmount: 20 }, { from: '2026-07', amount: 60, vacantAmount: 0 }] }
const once: DuesType = { id: 2, name: '17 Agustus', kind: 'once', startMonth: '2026-05', endMonth: null, dueDate: '2026-08-10', archived: false, rates: [{ from: '2026-05', amount: 100, vacantAmount: 0 }] }
const house = (more: Partial<LedgerHouse> = {}): LedgerHouse => ({ id: 1, number: 'A-1', rt: '', headName: 'A', phone: '', billedAt: null, billedFrom: '2026-01', archivedMonth: null, statuses: [{ from: '2000-01', status: 'dihuni' }], exemptions: [], opening: 0, openingNote: '', paid: {}, ...more })

describe('TC-04: what a month costs', () => {
  it('follows start, end, billed_from, and archive', () => {
    expect(['2026-02', '2026-03', '2026-10', '2026-11'].map(m => costOf(house(), type, m))).toEqual([null, 50, 60, null])
    expect(['2026-04', '2026-05'].map(m => costOf(house({ billedFrom: '2026-05' }), type, m))).toEqual([null, 50])
    expect(['2026-05', '2026-06'].map(m => costOf(house({ archivedMonth: '2026-05' }), type, m))).toEqual([50, null])
  })
  it('takes the exemption before the rate, and the vacant rate of that month', () => {
    const h = house({ exemptions: [{ id: 1, typeId: 1, from: '2026-04', to: '2026-05', amount: 10, reason: 'x' }], statuses: [{ from: '2000-01', status: 'dihuni' }, { from: '2026-05', status: 'kosong' }] })
    expect(['2026-03', '2026-04', '2026-05', '2026-06', '2026-07'].map(m => costOf(h, type, m))).toEqual([50, 10, 10, 20, 0])
    expect(cellOf(h, type, '2026-07')?.state).toBe('bebas')
  })
  it('keeps a settled month settled first of all, even outside the charged months', () => {
    expect(cellOf(house({ paid: { '1:2026-07': [50, 50] } }), type, '2026-07')).toEqual({ state: 'lunas', cost: 50, paid: 50, left: 0 })
    expect(cellOf(house({ billedFrom: '2026-09', paid: { '1:2026-07': [50, 50] } }), type, '2026-07')?.state).toBe('lunas')
  })
})

it('TC-27: a status change leaves earlier months, and a partly paid month whose cost falls to what was paid is settled', () => {
  const paid = { '1:2026-04': [30, 50] as [number, number], '1:2026-05': [30, 50] as [number, number] }
  const h = house({ paid, statuses: [{ from: '2000-01', status: 'dihuni' }, { from: '2026-05', status: 'kosong' }] })
  expect(cellOf(h, type, '2026-04')).toEqual({ state: 'sebagian', cost: 50, paid: 30, left: 20 })
  expect(cellOf(h, type, '2026-05')).toEqual({ state: 'lunas', cost: 20, paid: 30, left: 0 })
})

it('lists what is unpaid in the order money fills it, and tells late from due', () => {
  const h = house({ opening: 75, billedFrom: '2026-07', paid: { '0:': [25, 75] } })
  const items = unpaid(h, [type, once], '2026-08-10')
  expect(items.map(i => [i.label, i.left, i.arrears])).toEqual([['Tunggakan awal', 50, true], ['Iuran Juli 2026', 60, true], ['Iuran Agustus 2026', 60, true], ['17 Agustus', 100, false]])
  expect(unpaid(h, [once], '2026-08-11').at(-1)!.arrears).toBe(true)
  expect(unpaid(h, [{ ...once, id: 0 }, type], '2026-08-10').at(-1)!.typeId).toBe(0)
  expect(unpaid(h, [once], '2026-07-31')).toHaveLength(1)
  expect(fill(120, items)).toEqual({ lines: [{ typeId: null, month: null, amount: 50 }, { typeId: 1, month: '2026-07', amount: 60 }, { typeId: 1, month: '2026-08', amount: 10 }], rest: 0 })
  expect(fill(1000, items).rest).toBe(730)
})

it('counts a house as paid only when all its monthly dues of the month are settled', () => {
  const second = { ...type, id: 3 }
  expect(monthSettled(house({ paid: { '1:2026-04': [50, 50] } }), [type, second, once], '2026-04')).toBe(false)
  expect(monthSettled(house({ paid: { '1:2026-04': [50, 50], '3:2026-04': [50, 50] } }), [type, second], '2026-04')).toBe(true)
  expect(monthSettled(house({ billedFrom: '2026-05' }), [type], '2026-04')).toBeNull()
})
