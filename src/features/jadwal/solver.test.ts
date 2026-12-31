import { describe, expect, test } from 'vitest'
import { compile, open, placementsOf, why, type Placement, type School } from './rules'
import { createSolver, keep } from './solver'
import { broken } from './testing/check'
import { makeSchool, type Options } from './testing/school'

/** Steps, not seconds: a test takes the same way on every computer. */
function solve(school: School, seed: number, steps: number, { placements = [] as Placement[], chosen = null as number[] | null, untilPlaced = false } = {}) {
  const model = compile(school)
  const solver = createSolver(model, { seed, ...keep(model, placements, chosen) })
  for (let done = 0; done < steps; done += 200) {
    solver.run(200)
    const { placed, total } = solver.progress()
    if (untilPlaced && placed === total) break
  }
  const timetable = solver.result()
  return { model, timetable, placements: placementsOf(timetable), progress: solver.progress() }
}
const order = (placements: Placement[]) => [...placements].sort((a, b) => a.lesson - b.lesson || a.block - b.block)

test('the generated schools have a solution', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { school, solution } = makeSchool({ seed, classes: 8, fill: 0.9, bells: 2, pairs: 2, coTaught: 0.2, labs: 2, busy: 0.6, sites: 2, fixed: 0.2, rules: 'kept' })
    expect(solution).toHaveLength(school.lessons.flatMap(({ blocks }) => blocks).length)
    expect(broken(school, solution)).toEqual([])
  }
})

test('TC-11: no result breaks a hard rule, in 50 schools of different kinds', () => {
  let left = 0
  for (let seed = 1; seed <= 50; seed++) {
    const { school } = makeSchool({ seed, classes: 4 + seed % 5, days: 5 + seed % 2, periods: 8 + seed % 3, fill: 0.7 + (seed % 4) / 10, bells: seed % 3 ? 2 : 1, pairs: seed % 3, coTaught: 0.2, labs: 1 + seed % 2, busy: 0.6, sites: seed % 4 === 1 ? 2 : 1, fixed: seed % 5 === 1 ? 0.2 : 0, ...(seed % 2 ? { rules: 'mixed' } : {}) })
    // A third of the schools have no solution: their teachers may teach fewer periods a day than they need.
    if (seed % 3 === 0) for (const teacher of school.teachers) teacher.maxPerDay = 3
    const { placements, progress } = solve(school, seed, 1000)
    expect(broken(school, placements), `school ${seed}`).toEqual([])
    expect(placements).toHaveLength(progress.placed)
    left += progress.total - progress.placed
  }
  expect(left).toBeGreaterThan(0)
}, 60_000)

// The size of SPEC decision 6. "Busy teachers" have about 70% of their free periods filled, a quarter of them 80% or more.
const usual: Omit<Options, 'seed' | 'fill'> = { classes: 40, teachers: 80, load: 36, bells: 2, pairs: 6, coTaught: 0.05, labs: 3 }
describe.each([['75%', { ...usual, teachers: 70, fill: 0.75 }], ['90%', { ...usual, fill: 0.9 }], ['90%, busy teachers', { ...usual, fill: 0.9, busy: 0.7 }]] as const)('TC-12: every block of 40 classes is placed, %s of the periods filled', (_name, options) => {
  test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('seed %i', seed => {
    const { school, solution } = makeSchool({ ...options, seed })
    const { placements } = solve(school, seed, 60_000, { untilPlaced: true })
    expect(placements).toHaveLength(solution.length)
    expect(broken(school, placements)).toEqual([])
  }, 60_000)
})

describe('TC-27: blocks with a fixed time', () => {
  const { school, solution } = makeSchool({ seed: 6, classes: 10, fill: 0.85, pairs: 2, labs: 1, sites: 2, fixed: 0.2 })
  const timed = (placements: Placement[]) => placements.filter(({ lesson, block }) => school.lessons.find(({ id }) => id === lesson)!.fixed[block])

  test('are at their time in every result, and are not locked by that', () => {
    expect(timed(solution).length).toBeGreaterThan(10)
    for (const seed of [1, 2, 3]) {
      const { placements, progress } = solve(school, seed, 10_000)
      expect(progress).toMatchObject({ placed: solution.length, total: solution.length })
      expect(order(timed(placements)).map(({ day, period }) => [day, period])).toEqual(order(timed(solution)).map(({ day, period }) => [day, period]))
      expect(placements.some(({ locked }) => locked)).toBe(false)
      expect(broken(school, placements)).toEqual([])
    }
  })

  test('two that clash: one is placed, the other is reported', () => {
    const own = timed(solution).filter(({ lesson }) => school.lessons[lesson - 1].classes.length === 1)
    const a = own[0], b = own.find(({ lesson }) => lesson !== a.lesson)!
    const other = school.lessons.map(lesson => (lesson.id === b.lesson ? { ...lesson, classes: school.lessons[a.lesson - 1].classes, rooms: [], blocks: [a.length], fixed: [{ day: a.day, period: a.period }] } : lesson.id === a.lesson ? { ...lesson, blocks: [a.length], fixed: [{ day: a.day, period: a.period }] } : lesson))
    const { placements, progress } = solve({ ...school, lessons: other }, 1, 3000)
    expect(placements.filter(({ lesson }) => lesson === a.lesson || lesson === b.lesson)).toHaveLength(1)
    expect(progress.placed).toBeLessThan(progress.total)
    expect(broken({ ...school, lessons: other }, placements)).toEqual([])
  })
})

describe('TC-38: rules of the school', () => {
  test.each([1, 2, 3, 4, 5])('a school of 16 classes that can keep them all does, seed %i', seed => {
    const { school, solution } = makeSchool({ seed, classes: 16, fill: 0.85, bells: 2, coTaught: 0.05, labs: 2, pairs: 2, rules: 'kept' })
    expect(new Set(school.rules.map(({ kind }) => kind)).size).toBeGreaterThan(3)
    const { placements } = solve(school, seed, 40_000, { untilPlaced: true })
    expect(broken(school, placements)).toEqual([])
    expect(placements).toHaveLength(solution.length)
  })
})

test('TC-35: two sites with 40 minutes between them', () => {
  for (const seed of [1, 2, 3]) {
    const { school, solution } = makeSchool({ seed, classes: 16, fill: 0.85, bells: 2, coTaught: 0.05, labs: 2, sites: 2, travel: 40 })
    const { placements } = solve(school, seed, 20_000, { untilPlaced: true })
    expect(placements).toHaveLength(solution.length)
    expect(broken(school, placements)).toEqual([])
  }
})

test('a teacher stays at one site for the day when that is possible', () => {
  const hours = [1, 2, 3, 4].map(n => ({ start: n * 60, end: n * 60 + 60, kind: 'lesson' as const, label: '' }))
  const school: School = {
    bells: [{ id: 1, days: { 1: hours, 3: hours } }], rooms: [], times: [], rules: [], subjects: [{ id: 1, name: 'Fisika' }], teachers: [{ id: 1, name: 'Guru 1', maxPerDay: null }],
    sites: [{ id: 1, name: 'Putra' }, { id: 2, name: 'Putri' }], travel: 0, classes: [1, 2, 3, 4].map(id => ({ id, name: `Kelas ${id}`, bell: 1, room: null, site: id < 3 ? 1 : 2 })),
    lessons: [1, 2, 3, 4].map(id => ({ id, subject: 1, classes: [id], teachers: [1], rooms: [], blocks: [1], acrossBreak: false, allRooms: false, fixed: [] })),
  }
  for (const seed of [1, 2, 3, 4, 5]) expect(solve(school, seed, 5000).timetable.siteDays).toBe(0)
})

describe('TC-13: what stays', () => {
  const { school, solution } = makeSchool({ seed: 3, classes: 10, fill: 0.85, pairs: 2, labs: 1 })

  test('locked blocks do not move', () => {
    const locked = solution.filter((_, i) => i % 4 === 0).map(placement => ({ ...placement, locked: true }))
    const { placements, progress } = solve(school, 1, 10_000, { placements: [...locked, ...solution.filter((_, i) => i % 4)] })
    expect(order(placements.filter(placement => placement.locked))).toEqual(order(locked))
    expect(progress).toMatchObject({ placed: solution.length - locked.length, total: solution.length - locked.length })
    expect(broken(school, placements)).toEqual([])
  })

  test('classes that were not chosen keep their lessons, also those shared with a chosen class', () => {
    const chosen = [1, 5, 6]
    const own = (placement: Placement) => school.lessons[placement.lesson - 1].classes.every(id => chosen.includes(id))
    // One block of a class that was not chosen is not placed, and stays so.
    const gone = solution.find(placement => !own(placement))!
    const before = solution.filter(placement => placement !== gone)
    const { placements } = solve(school, 1, 10_000, { placements: before, chosen })
    expect(order(placements.filter(placement => !own(placement)))).toEqual(order(before.filter(placement => !own(placement))))
    expect(placements).toHaveLength(before.length)
    expect(broken(school, placements)).toEqual([])
    expect(school.lessons.some(({ classes }) => classes.includes(1) && classes.includes(2))).toBe(true)
  })

  test('locked blocks that clash with each other stay, and nothing else is broken', () => {
    const teacherOf = ({ lesson }: Placement) => school.lessons[lesson - 1].teachers[0]
    const classOf = ({ lesson }: Placement) => school.lessons[lesson - 1].classes[0]
    const clash = (a: Placement, b: Placement) => teacherOf(a) === teacherOf(b) && classOf(a) !== classOf(b) && a.length === b.length && a.room === null && b.room === null
    const first = solution.find(a => solution.some(b => clash(a, b)))!
    const second = solution.find(b => clash(first, b))!
    const locked = [{ ...first, locked: true }, { ...second, day: first.day, period: first.period, locked: true }]
    const { placements } = solve(school, 1, 5_000, { placements: locked })
    expect(order(placements.filter(placement => placement.locked))).toEqual(order(locked))
    expect(broken(school, placements)).toEqual([`H2 teacher ${teacherOf(first)}`])
  })
})

test('a choice that turns out wrong is taken back', () => {
  // One class with three periods: Matematika fits in 1 or 2, Fisika in 1 or 3, Kimia only in 3. Matematika in 1 and
  // Fisika in 3 are both fine by themselves, and leave Kimia without a place.
  const hours = [1, 2, 3].map(n => ({ start: n * 60, end: n * 60 + 60, kind: 'lesson' as const, label: '' }))
  const never = (id: number, periods: number[]) => ({ kind: 'teacher' as const, id, marks: periods.map(n => ({ day: 1, start: n * 60, end: n * 60 + 60, mark: 'no' as const })) })
  const school: School = {
    bells: [{ id: 1, days: { 1: hours } }], classes: [{ id: 1, name: 'X', bell: 1, room: null, site: null }], rooms: [], sites: [], travel: 0,
    teachers: [1, 2, 3].map(id => ({ id, name: `Guru ${id}`, maxPerDay: null })), subjects: ['Matematika', 'Fisika', 'Kimia'].map((name, i) => ({ id: i + 1, name })),
    rules: [], times: [never(1, [3]), never(2, [2]), never(3, [1, 2])],
    lessons: [1, 2, 3].map(id => ({ id, subject: id, classes: [1], teachers: [id], rooms: [], blocks: [1], acrossBreak: false, allRooms: false, fixed: [] })),
  }
  for (let seed = 1; seed <= 20; seed++) expect(order(solve(school, seed, 200).placements).map(({ period }) => period)).toEqual([2, 1, 3])
})

test('TC-14: the same seed and steps give the same result, however the steps are divided', () => {
  const { school } = makeSchool({ seed: 7, classes: 8, fill: 0.9, bells: 2, labs: 1 })
  const model = compile(school)
  const result = (seed: number, parts: number[]) => {
    const solver = createSolver(model, { seed })
    for (const part of parts) solver.run(part)
    return placementsOf(solver.result())
  }
  const once = result(1, [12_000])
  expect(result(1, [1, 999, 5000, 6000])).toEqual(once)
  expect(result(2, [12_000])).not.toEqual(once)
})

test('TC-15: the reasons for a block without a place add up to its number of places', () => {
  let checked = 0
  for (let seed = 1; seed <= 8; seed++) {
    const { school } = makeSchool({ seed, classes: 6, fill: 0.9, bells: 2, labs: 1, busy: 0.6 })
    // Two more lessons for a class than its week can hold, and teachers with short days.
    school.lessons.push(...[1, 2].map(i => ({ ...school.lessons[0], id: school.lessons.length + i, classes: [1], teachers: [i], rooms: [], blocks: [2, 2, 2, 2], fixed: [] })))
    for (const teacher of school.teachers) teacher.maxPerDay = 4
    const { model, timetable } = solve(school, seed, 3000)
    model.blocks.forEach((block, b) => {
      if (timetable.at[b] >= 0) return
      const { places, free, reasons, moves } = why(timetable, b)
      const periods = Object.values(school.bells[block.bell].days).flatMap(entries => entries.filter((_, i) => i + block.length <= entries.length && entries.slice(i, i + block.length).every(({ kind }) => kind === 'lesson')))
      expect(places).toBe(periods.length)
      expect(free).toBe(0)
      expect(reasons.reduce((sum, reason) => sum + reason.places, 0)).toBe(places)
      // Each hint is true: with that one lesson gone, the block fits.
      for (const { spot, room, by } of moves) {
        const without = open(model, placementsOf(timetable))
        without.remove(by)
        expect(without.refusal(b, spot, room)).toBeNull()
      }
      checked++
    })
  }
  expect(checked).toBeGreaterThan(8)
}, 30_000)

test('a block that can never be placed does not stop the others, and polishing ends by itself', () => {
  const { school, solution } = makeSchool({ seed: 2, classes: 3, fill: 0.5 })
  school.lessons[0].blocks = [6]
  const { progress, placements } = solve(school, 1, 5_000_000)
  const rest = solution.filter(({ lesson }) => lesson !== 1).length
  expect(progress).toMatchObject({ settled: true, placed: rest, total: rest + 1 })
  expect(placements).toHaveLength(rest)
}, 60_000)

test('blocks of a teacher who is hardly there do not keep the rest of a large school from being placed', () => {
  const { school } = makeSchool({ ...usual, fill: 0.75, teachers: 70, seed: 1 }), away = [1, 2, 3, 4, 5].map(day => ({ day, start: 0, end: 1440, mark: 'no' as const }))
  school.times = [...school.times.filter(({ id }) => id !== 1), { kind: 'teacher', id: 1, marks: away }]
  const own = school.lessons.filter(({ teachers }) => teachers.includes(1)).flatMap(({ blocks }) => blocks).length, { placements, progress } = solve(school, 1, 20_000)
  expect(broken(school, placements)).toEqual([])
  expect(progress.total - progress.placed).toBeLessThan(own)
}, 30_000)

test('polishing lowers the cost and keeps every block', () => {
  const { school, solution } = makeSchool({ seed: 4, classes: 8, fill: 0.8 })
  const first = solve(school, 1, 60_000, { untilPlaced: true })
  const later = solve(school, 1, 60_000)
  expect(later.placements).toHaveLength(solution.length)
  expect(later.progress.cost).toBeLessThan(first.progress.cost)
  expect(broken(school, later.placements)).toEqual([])
}, 30_000)
