import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULE, checkOp, checkSchedule, checkSection, recentPlaces, slotAt, statusAfter, type Incident } from './contract'
import { GOOD, activity, at, exit, id, incident, op } from './testing'

const clock = (time: string) => new Date(`2026-12-14T${time}:00`)

describe('schedule', () => {
  it('proposes the running slot, across midnight too, and the next one in a gap', () => {
    expect(slotAt(DEFAULT_SCHEDULE, clock('06:00'))?.id).toBe('pagi')
    expect(slotAt(DEFAULT_SCHEDULE, clock('13:59'))?.id).toBe('pagi')
    expect(slotAt(DEFAULT_SCHEDULE, clock('23:30'))?.id).toBe('malam')
    expect(slotAt(DEFAULT_SCHEDULE, clock('02:00'))?.id).toBe('malam')
    const gap = [{ id: 'a', name: 'A', starts: '07:00', ends: '12:00' }, { id: 'b', name: 'B', starts: '18:00', ends: '22:00' }]
    expect(slotAt(gap, clock('15:00'))?.id).toBe('b')
    expect(slotAt(gap, clock('23:00'))?.id).toBe('a')
    expect(slotAt([], clock('23:00'))).toBeNull()
  })
  it('accepts 1–6 separate slots, ordered by start', () => {
    expect(checkSchedule([DEFAULT_SCHEDULE[2], DEFAULT_SCHEDULE[0]])).toEqual([DEFAULT_SCHEDULE[0], DEFAULT_SCHEDULE[2]])
    expect(checkSchedule([])).toMatch(/minimal/)
    expect(checkSchedule([DEFAULT_SCHEDULE[0], { id: 'x', name: 'Extra', starts: '13:00', ends: '15:00' }])).toMatch(/bertabrakan/)
    expect(checkSchedule([DEFAULT_SCHEDULE[0], { id: 'x', name: 'pagi', starts: '15:00', ends: '16:00' }])).toMatch(/dua kali/)
    expect(checkSchedule([{ id: 'x', name: 'X', starts: '15:00', ends: '15:00' }])).toMatch(/tidak boleh sama/)
    expect(checkSchedule([{ id: 'x', name: 'X', starts: '24:00', ends: '15:00' }])).toMatch(/tidak valid/)
  })
})

describe('sections', () => {
  it('keeps only known fields and refuses incomplete ones', () => {
    expect(checkSection('a', { ...GOOD, extra: 1 })).toEqual({ value: GOOD })
    expect(checkSection('a', { gate: 0 })).toMatch(/belum lengkap/)
    expect(checkSection('b', [activity({ result: 'finding' })])).toMatch(/ditemukan/)
    expect(checkSection('b', [activity({ result: 'finding', note: ' Pintu rusak ' })])).toMatchObject({ value: [{ note: 'Pintu rusak' }] })
    expect(checkSection('b', Array.from({ length: 70 }, () => activity({ note: 'x'.repeat(1000) })))).toMatch(/terlalu besar/)
    expect(checkSection('e', { none: false })).toMatch(/Isi kerusakan/)
    expect(checkSection('e', { none: true, damage: 'x' })).toEqual({ value: { none: true, damage: '', found: '', reportedTo: '' } })
    expect(checkSection('e', null)).toEqual({ value: null })
  })
})

describe('operations', () => {
  it('returns a clean operation or the reason it is refused', () => {
    const shift = id()
    const good = incident(shift)
    expect(checkOp({ ...good, payload: { ...good.payload, photo_ids: ['x'] } })).toEqual(good)
    const bad: [unknown, RegExp][] = [
      [null, /ID operasi/], [{ ...good, op_id: 'x' }, /ID operasi/], [{ ...good, type: 'x' }, /tidak dikenal/],
      [incident(shift, { place: ' ' }), /Lokasi/], [incident(shift, { lat: 91 }), /GPS/], [incident('x'), /ID shift/],
      [exit(shift, id(), 0), /minimal 1/], [exit(shift, id(), 1.5), /minimal 1/],
      [op('guest.arrive', { id: id(), shift_id: shift, type: 'guardian', name: 'x'.repeat(121), people: 1, overnight: false, arrived_at: at(), note: '' }), /Nama tamu/],
    ]
    for (const [input, error] of bad) expect(checkOp(input)).toMatch(error)
  })
})

describe('incidents', () => {
  it('moves the status forward only', () => {
    expect([statusAfter('new', 'handled'), statusAfter('new', 'closed'), statusAfter('closed', 'handled')]).toEqual(['handled', 'closed', 'closed'])
  })
  it('lists recent places once, newest first', () => {
    const list = [['Pos', 1], ['gerbang', 2], ['Gerbang', 3]].map(([place, occurred_at]) => ({ place, occurred_at }) as Incident)
    expect(recentPlaces(list)).toEqual(['Gerbang', 'Pos'])
  })
})
