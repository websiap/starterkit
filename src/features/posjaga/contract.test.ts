import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULE, checkActivities, checkOp, checkSchedule, checkSection, connect, recentPlaces, slotAt, splitDay, statusAfter, type Incident } from './contract'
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
  it('accepts 1–6 slots that cover the whole day, ordered by start', () => {
    const [pagi, siang, malam] = DEFAULT_SCHEDULE
    expect(checkSchedule([malam, siang, pagi])).toEqual(DEFAULT_SCHEDULE)
    expect(checkSchedule([])).toMatch(/minimal/)
    expect(checkSchedule([pagi, malam])).toMatch(/menyambung/)
    expect(checkSchedule([pagi, { ...siang, starts: '13:00' }, malam])).toMatch(/menyambung/)
    expect(checkSchedule([pagi, { ...siang, name: 'pagi' }, malam])).toMatch(/dua kali/)
    expect(checkSchedule([pagi, { ...pagi, id: 'x', name: 'X' }])).toMatch(/jam mulai yang sama/)
    expect(checkSchedule([{ id: 'x', name: 'X', starts: '24:00', ends: '15:00' }])).toMatch(/tidak valid/)
    const day = [{ id: 'x', name: 'X', starts: '07:00', ends: '07:00' }]
    expect(checkSchedule(day)).toEqual(day)
    expect(slotAt(day, clock('03:00'))?.id).toBe('x')
  })
  it('splits a day evenly and names the parts after their time of day', () => {
    const parts = (count: number, starts: string) => splitDay(count, starts).map((slot) => `${slot.name} ${slot.starts}-${slot.ends}`)
    expect(splitDay(3, '06:00')).toEqual(DEFAULT_SCHEDULE)
    expect(parts(1, '08:00')).toEqual(['Harian 08:00-08:00'])
    expect(parts(2, '07:00')).toEqual(['Pagi 07:00-19:00', 'Malam 19:00-07:00'])
    expect(parts(3, '22:30')).toEqual(['Malam 22:30-06:30', 'Pagi 06:30-14:30', 'Siang 14:30-22:30'])
    expect(parts(4, '06:00')).toEqual(['Pagi 06:00-12:00', 'Siang 12:00-18:00', 'Malam 18:00-00:00', 'Dini hari 00:00-06:00'])
    for (const count of [1, 2, 3, 4]) for (const starts of ['00:00', '05:15', '19:00']) expect(checkSchedule(splitDay(count, starts))).toHaveLength(count)
  })
  it('ends each slot where the next one starts, in the order given', () => {
    const [pagi, siang, malam] = DEFAULT_SCHEDULE
    expect(connect([malam!, { ...siang!, starts: '15:00' }, pagi!]).map((slot) => slot.ends)).toEqual(['06:00', '22:00', '15:00'])
  })
})

describe('sections', () => {
  it('records several activities at once, each with its own result', () => {
    const when = { date: '2026-12-14', time: '08:00' }
    const gate = { key: 'gate', result: 'safe', note: '' } as const
    const area = { key: 'monitoring', result: 'finding', note: ' Pintu gudang terbuka ' } as const
    const list = checkActivities([gate, area], when)
    expect(list).toMatchObject([{ ...gate, ...when }, { ...area, ...when, note: 'Pintu gudang terbuka' }])
    expect(new Set((list as { id: string }[]).map((item) => item.id)).size).toBe(2)
    expect(checkSection('b', list)).toEqual({ value: list })
    expect(checkActivities([], when)).toMatch(/minimal satu/)
    expect(checkActivities([gate, { ...area, note: ' ' }], when)).toBe('Pantau area: Tulis apa yang ditemukan.')
    expect(checkActivities([gate, area], { ...when, time: '' })).toBe('Jam tidak valid.')
  })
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
