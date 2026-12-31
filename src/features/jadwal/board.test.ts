import { describe, expect, test } from 'vitest'
import { blockName, held, lanes, lock, placesFor, recap, take, without, type Place } from './board'
import { compile, open, placementsOf, type Placement, type School, type Timetable } from './rules'
import { broken } from './testing/check'
import { makeSchool } from './testing/school'
import { bell, lesson, school, teacher } from './testing/state'

const at = (lesson: number, day: number, period: number, length = 1, more: Partial<Placement> = {}): Placement => ({ lesson, block: 0, length, day, period, room: null, locked: false, ...more })
const board = (data: School, placements: Placement[]) => open(compile(data), placements)
const place = (timetable: Timetable, b: number, day: number, period: number): Place => {
  const { spots } = timetable.model.blocks[b]!
  return placesFor(timetable, b).find(({ s }) => spots[s]!.day === day && spots[s]!.period === period)!
}

describe('the places of a block', () => {
  // Matematika 1 and IPA 2 in class 1, by two teachers; teacher 1 also has class 2.
  const data = school({ teachers: [teacher(1), teacher(2)], lessons: [lesson(1, [2], { teachers: [1] }), lesson(2, [2], { subject: 2, teachers: [2] }), lesson(3, [1], { classes: [2], teachers: [1] })] })
  const places = [at(1, 1, 1, 2), at(2, 2, 1, 2), at(3, 3, 1)]

  test('free, swapping with one lesson, or refused with the reason', () => {
    const timetable = board(data, places)
    expect(place(timetable, 0, 4, 1)).toMatchObject({ kind: 'free', text: 'Bisa di sini.' })
    expect(place(timetable, 0, 1, 1)).toBeUndefined()
    expect(place(timetable, 0, 1, 8)).toMatchObject({ kind: 'no', text: 'Tidak cukup 2 jam berurutan.', out: [] })
    const swap = place(timetable, 0, 2, 1)
    expect(swap).toMatchObject({ kind: 'swap', text: 'Tukar tempat dengan IPA VII-1.' })
    expect(take(timetable, swap)).toEqual([at(1, 2, 1, 2), at(2, 1, 1, 2), at(3, 3, 1)])
    // Teacher 1 is in class 2 then, and that lesson can come to Senin.
    expect(place(timetable, 0, 3, 1)).toMatchObject({ kind: 'swap', text: 'Tukar tempat dengan Matematika VII-2.' })
    expect(placementsOf(timetable)).toEqual(places)
  })

  test('a lesson from the tray does not swap; the lessons in the way can be taken out', () => {
    const timetable = board(data, places.slice(1)), found = place(timetable, 0, 2, 2)
    expect(found).toMatchObject({ kind: 'no', text: 'VII-1 sudah ada IPA.' })
    expect(found.out.map(b => blockName(timetable, b))).toEqual(['IPA VII-1'])
    expect(take(timetable, found)).toEqual([at(1, 2, 2, 2), at(3, 3, 1)])
  })

  test('a locked lesson does not move and is not moved', () => {
    const timetable = board(data, [places[0]!, at(2, 2, 1, 2, { locked: true }), places[2]!])
    expect([held(timetable, 1), placesFor(timetable, 1)]).toEqual(['locked', []])
    expect(place(timetable, 0, 2, 1)).toMatchObject({ kind: 'no', out: [] })
    expect(lock(timetable, [0, 1], false).map(({ locked }) => locked)).toEqual([false, false, false])
    expect(lock(timetable, [0], true)[0]!.locked).toBe(true)
    expect(without(timetable, 0).map(({ lesson }) => lesson)).toEqual([2, 3])
  })

  test('lessons that must be at the same time move together', () => {
    const lessons = [1, 2].map(id => lesson(id, [1], { classes: [id], teachers: [id] })), rules = [{ id: 1, kind: 'together' as const, strict: true, subjects: [1], classes: [], teachers: [], edge: 'first' as const, n: 0 }]
    const both = school({ rules, teachers: [teacher(1), teacher(2)], lessons: [...lessons, lesson(3, [1], { subject: 2, classes: [2] })] })
    const timetable = board(both, [at(1, 1, 1), at(2, 1, 1), at(3, 2, 2)]), found = place(timetable, 0, 2, 1)
    expect(found).toMatchObject({ kind: 'swap', text: 'Pindah bersama VII-2.' })
    expect(take(timetable, found)).toEqual([at(1, 2, 1), at(2, 2, 1), at(3, 2, 2)])
    // Class 2 has IPA there, and a locked lesson does not come along.
    expect(place(timetable, 0, 2, 2)).toMatchObject({ kind: 'no', text: 'Harus bersamaan dengan VII-2, yang ada di Senin jam 1.' })
    expect(place(board(both, [at(1, 1, 1), at(2, 1, 1, 1, { locked: true })]), 0, 2, 1)).toMatchObject({ kind: 'no', out: [] })
    expect(placementsOf(timetable)).toEqual([at(1, 1, 1), at(2, 1, 1), at(3, 2, 2)])
  })

  test('a lesson with a fixed time goes only there, and stays there', () => {
    const timed = school({ lessons: [lesson(1, [1], { fixed: [{ day: 2, period: 3 }] })] })
    const away = board(timed, [at(1, 1, 1)])
    expect(held(away, 0)).toBeNull()
    expect(placesFor(away, 0).filter(({ kind }) => kind !== 'no').map(({ s }) => away.model.blocks[0]!.spots[s]!)).toMatchObject([{ day: 2, period: 3 }])
    expect(held(board(timed, [at(1, 2, 3)]), 0)).toBe('fixed')
  })

  test('a move keeps the room when it can, and takes another one when it must', () => {
    const rooms = [1, 2].map(id => ({ id, name: `Lab ${id}`, code: `L${id}`, capacity: 1, site: null }))
    const timetable = board(school({ rooms, lessons: [lesson(1, [1], { rooms: [1, 2] }), lesson(2, [1], { classes: [2], rooms: [2] })] }), [at(1, 1, 1, 1, { room: 2 }), at(2, 2, 1, 1, { room: 2 })])
    expect(take(timetable, place(timetable, 0, 1, 2))[0]!.room).toBe(2)
    expect(place(timetable, 0, 2, 1)).toMatchObject({ kind: 'free', text: 'Bisa di sini, ruang Lab 1.' })
  })
})

test('whatever the board does, it never makes a conflict, and it leaves the timetable as it was', () => {
  for (const seed of [1, 2, 3, 4]) {
    const { school, solution } = makeSchool({ seed, classes: 6, fill: 0.7, bells: 2, pairs: 1, coTaught: 0.2, labs: 1, sites: 2, fixed: 0.1 })
    const placements = solution.filter((_, i) => i % 7), timetable = open(compile(school), placements), kinds = new Set<string>()
    expect(broken(school, placements)).toEqual([])
    for (let b = seed; b < timetable.at.length; b += 5) {
      const before = placementsOf(timetable), found = placesFor(timetable, b)
      expect(placementsOf(timetable)).toEqual(before)
      for (const place of found.filter(({ s }) => s % 3 === seed % 3)) {
        if (place.kind === 'no' && !place.out.length) continue
        kinds.add(place.kind)
        const next = take(timetable, place)
        expect(broken(school, next)).toEqual([])
        expect(next.length).toBe(before.length + (timetable.at[b]! < 0 ? 1 : 0) - place.out.length)
      }
    }
    expect([...kinds].sort()).toEqual(['free', 'no', 'swap'])
  }
}, 60_000)

test('lessons at the same time stand side by side', () => {
  const show = (...times: [number, number][]) => lanes(times.map(([start, end]) => ({ start, end }))).map(({ item, lane, lanes }) => [item.start, lane, lanes])
  expect(show([0, 2], [2, 4])).toEqual([[0, 0, 1], [2, 0, 1]])
  expect(show([1, 3], [0, 2], [2, 4], [5, 6])).toEqual([[0, 0, 2], [1, 1, 2], [2, 0, 2], [5, 0, 1]])
})

test('Rekap guru counts each day, the load, empty periods, and days in two patterns', () => {
  const data = school({
    bells: [bell, { ...bell, id: 2, name: 'Sore' }], teachers: [teacher(1, { load: 10 }), teacher(2)],
    lessons: [lesson(1, [2], { teachers: [1] }), lesson(2, [1], { classes: [2], teachers: [1] }), lesson(3, [1], { classes: [3], teachers: [1] })],
  })
  data.classes[2]!.bell = 2
  expect(recap(data, board(data, [at(1, 1, 1, 2), at(2, 1, 4), at(3, 3, 1)]))).toEqual([
    { id: 1, name: 'Guru 1', days: [3, 0, 1, 0, 0, 0, 0], total: 4, load: 10, gaps: 1, bothBells: 0, bothSites: 0 },
    { id: 2, name: 'Guru 2', days: [0, 0, 0, 0, 0, 0, 0], total: 0, load: 24, gaps: 0, bothBells: 0, bothSites: 0 },
  ])
  expect(recap(data, board(data, [at(1, 1, 1, 2), at(3, 1, 3)]))[0]).toMatchObject({ gaps: 0, bothBells: 1 })
})
