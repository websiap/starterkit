import { describe, expect, test } from 'vitest'
import { Timetable, compile, conflicts, open, placementsOf, refusalText, why, whyText, type BellEntry, type Lesson, type Placement, type School, type SchoolRule } from './rules'
import { broken } from './testing/check'
import { makeSchool } from './testing/school'

const at = (text: string) => { const [hour, minute] = text.split('.').map(Number); return hour * 60 + minute }
/** "07.00-07.45 07.45-08.30 | 08.30-08.45 | 08.45-09.30": what stands between bars is a break. */
const day = (text: string): BellEntry[] => text.split(' | ').flatMap((part, i) => part.split(' ').map((time): BellEntry => {
  const [start, end] = time.split('-').map(at)
  return { start, end, kind: i % 2 ? 'other' : 'lesson', label: '' }
}))
/** Four periods with a break after the second. */
const UPPER = day('07.00-07.45 07.45-08.30 | 08.30-08.45 | 08.45-09.30 09.30-10.15')
const LOWER = day('07.00-07.40 07.40-08.20 | 08.20-08.40 | 08.40-09.20 09.20-10.00')

/** Two days; 7A and 7B on one pattern, 1A on another; one teacher per number, and one subject per lesson. */
function school(lessons: (Partial<Lesson> & { classes: number[]; teachers: number[] })[], more: Partial<School> = {}): School {
  return {
    bells: [{ id: 1, days: { 1: UPPER, 2: UPPER } }, { id: 2, days: { 1: LOWER, 2: LOWER } }],
    sites: [], travel: 0,
    teachers: [1, 2, 3].map(id => ({ id, name: `Guru ${id}`, maxPerDay: null })),
    subjects: [{ id: 1, name: 'Fisika' }, { id: 2, name: 'Matematika' }],
    rooms: [{ id: 1, name: 'Lab', capacity: 1, site: null }, { id: 2, name: 'Lapangan', capacity: 2, site: null }],
    classes: [{ id: 1, name: '7A', bell: 1, room: null, site: null }, { id: 2, name: '7B', bell: 1, room: null, site: null }, { id: 3, name: '1A', bell: 2, room: null, site: null }, { id: 4, name: '7C', bell: 1, room: null, site: null }],
    times: [], rules: [],
    lessons: lessons.map((lesson, i) => ({ id: i + 1, subject: 1, rooms: [], blocks: [1], acrossBreak: false, allRooms: false, fixed: [], ...lesson })),
    ...more,
  }
}
/** [lesson, day, period, block, room] */
type Short = [lesson: number, day: number, period: number, block?: number, room?: number | null]
function put(data: School, places: Short[]) {
  const placements = places.map(([lesson, day, period, block = 0, room = null]): Placement => ({ lesson, block, length: data.lessons[lesson - 1].blocks[block], day, period, room, locked: false }))
  const timetable = open(compile(data), placements)
  const found = conflicts(timetable)
  // The slow check of the tests finds the same rules broken.
  expect([...new Set(found.map(({ rule }) => rule))].sort()).toEqual([...new Set(broken(data, placements).map(text => text.split(' ')[0]))])
  return { timetable, rules: found.map(({ rule }) => rule), texts: found.map(conflict => refusalText(timetable, conflict.block, conflict, timetable.spotOf(conflict.block)!)) }
}

describe('TC-06: each hard rule, just inside and just outside', () => {
  test('H1: a class has one lesson at a time', () => {
    const data = school([{ classes: [1], teachers: [1] }, { classes: [1, 2], teachers: [2] }])
    expect(put(data, [[1, 1, 1], [2, 1, 2]]).rules).toEqual([])
    expect(put(data, [[1, 1, 1], [2, 1, 1]]).texts).toEqual(['7A sudah ada Fisika.'])
  })

  test('H2: a teacher has one lesson at a time', () => {
    const data = school([{ classes: [1], teachers: [1], blocks: [2] }, { classes: [2], teachers: [2, 1] }])
    expect(put(data, [[1, 1, 1], [2, 1, 3]]).rules).toEqual([])
    expect(put(data, [[1, 1, 1], [2, 1, 2]]).texts).toEqual(['Guru 1 sudah mengajar 7B pukul 07.45.'])
  })

  test('H3: a room holds as many lessons as its capacity', () => {
    const data = school([{ classes: [1], teachers: [1], rooms: [1] }, { classes: [2], teachers: [2], rooms: [1, 2] }])
    expect(put(data, [[1, 1, 1, 0, 1], [2, 1, 1, 0, 2]]).rules).toEqual([])
    expect(put(data, [[1, 1, 1, 0, 1], [2, 1, 1, 0, 1]]).texts).toEqual(['Ruang Lab sudah dipakai 7B.'])
  })

  test('H3: the home room of a class counts as its room', () => {
    const data = school([{ classes: [1], teachers: [1] }, { classes: [2], teachers: [2], rooms: [1] }])
    data.classes[0].room = 1
    expect(put(data, [[1, 1, 1], [2, 1, 2, 0, 1]]).rules).toEqual([])
    expect(put(data, [[1, 1, 1], [2, 1, 1, 0, 1]]).rules).toEqual(['H3'])
  })

  test.each(['class', 'teacher', 'subject', 'room'] as const)('H4: a %s that cannot', kind => {
    const mark = (start: string, end: string) => school([{ classes: [1], teachers: [1], rooms: [1] }], { times: [{ kind, id: 1, marks: [{ day: 1, start: at(start), end: at(end), mark: 'no' }] }] })
    expect(put(mark('07.45', '08.30'), [[1, 1, 1, 0, 1]]).rules).toEqual([])
    expect(put(mark('07.44', '08.30'), [[1, 1, 1, 0, 1]]).rules).toEqual(['H4'])
    expect(put(mark('07.44', '08.30'), [[1, 2, 1, 0, 1]]).rules).toEqual([])
  })

  test('H4: "avoid" is not refused, only counted', () => {
    const data = school([{ classes: [1], teachers: [1], blocks: [2] }], { times: [{ kind: 'teacher', id: 1, marks: [{ day: 1, start: at('07.50'), end: at('08.00'), mark: 'avoid' }] }] })
    const { rules, timetable } = put(data, [[1, 1, 1]])
    expect(rules).toEqual([])
    expect(timetable.avoided).toBe(1)
  })

  test('H5: a block stays in the day and does not run over a break', () => {
    const data = school([{ classes: [1], teachers: [1], blocks: [2] }])
    expect(put(data, [[1, 1, 3]]).rules).toEqual([])
    expect(put(data, [[1, 1, 4]]).texts).toEqual(['Tidak cukup 2 jam berurutan.'])
    expect(put(data, [[1, 1, 2]]).rules).toEqual(['H5'])
    data.lessons[0].acrossBreak = true
    expect(put(data, [[1, 1, 2]]).rules).toEqual([])
    expect(put(data, [[1, 1, 4]]).rules).toEqual(['H5'])
  })

  test('H6: a teacher has at most their periods a day', () => {
    const data = school([{ classes: [1], teachers: [1], blocks: [2] }, { classes: [2], teachers: [1] }])
    data.teachers[0].maxPerDay = 3
    expect(put(data, [[1, 1, 1], [2, 1, 3]]).rules).toEqual([])
    data.teachers[0].maxPerDay = 2
    expect(put(data, [[1, 1, 1], [2, 1, 3]]).rules).toEqual(['H6'])
    expect(put(data, [[1, 1, 1], [2, 2, 3]]).rules).toEqual([])
  })

  test('H7: one block of a lesson a day, unless it has more blocks than days', () => {
    expect(put(school([{ classes: [1], teachers: [1], blocks: [1, 1] }]), [[1, 1, 1, 0], [1, 2, 1, 1]]).rules).toEqual([])
    expect(put(school([{ classes: [1], teachers: [1], blocks: [1, 1] }]), [[1, 1, 1, 0], [1, 1, 3, 1]]).texts).toEqual(['Fisika sudah ada pada hari ini.'])
    expect(put(school([{ classes: [1], teachers: [1], blocks: [1, 1, 1] }]), [[1, 1, 1, 0], [1, 1, 3, 1], [1, 2, 1, 2]]).rules).toEqual([])
  })

  test('H8: a block with a fixed time is there and nowhere else', () => {
    const data = school([{ classes: [1], teachers: [1], blocks: [1, 1], fixed: [{ day: 1, period: 2 }, null] }])
    expect(put(data, [[1, 1, 2, 0], [1, 2, 4, 1]]).rules).toEqual([])
    expect(put(data, [[1, 1, 1, 0]]).texts).toEqual(['Fisika sudah ditetapkan Senin jam 2.'])
    expect(put(data, [[1, 2, 2, 0]]).rules).toEqual(['H8'])
  })

  test('H9: a teacher gets the time to change site', () => {
    const data = school([{ classes: [1], teachers: [1] }, { classes: [2], teachers: [1] }, { classes: [2], teachers: [2] }], { sites: [{ id: 1, name: 'Putra' }, { id: 2, name: 'Putri' }], travel: 45 })
    for (const item of data.classes) item.site = item.id === 2 ? 2 : 1
    // Periods 1 and 3 have 60 minutes between them, 2 and 3 only the break of 15.
    expect(put(data, [[1, 1, 1], [2, 1, 3]]).rules).toEqual([])
    expect(put(data, [[1, 1, 2], [2, 1, 3]]).texts).toEqual(['Guru 1 mengajar di Putri mulai pukul 08.45, perlu 45 menit untuk pindah.'])
    expect(put(data, [[1, 1, 3], [2, 1, 2]]).texts).toEqual(['Guru 1 mengajar di Putri sampai pukul 08.30, perlu 45 menit untuk pindah.'])
    expect(put(data, [[1, 1, 2], [2, 2, 3]]).rules).toEqual([])
    expect(put(data, [[1, 1, 2], [3, 1, 3]]).rules).toEqual([])
    expect(put(data, [[1, 1, 1], [2, 1, 1]]).rules).toEqual(['H2'])
    data.travel = 15
    expect(put(data, [[1, 1, 2], [2, 1, 3]]).rules).toEqual([])
    data.travel = 16
    expect(put(data, [[1, 1, 2], [2, 1, 3]]).rules).toEqual(['H9'])
    data.classes[1].site = 1
    expect(put(data, [[1, 1, 2], [2, 1, 3]]).rules).toEqual([])
  })
})

test('TC-35: a lesson is held where its rooms are, and changing site is a soft cost', () => {
  const data = school([{ classes: [1], teachers: [1] }, { classes: [2], teachers: [1], rooms: [1, 2] }], { sites: [{ id: 1, name: 'Putra' }, { id: 2, name: 'Putri' }], travel: 15 })
  for (const item of data.classes) item.site = 1
  data.rooms[0].site = 1
  data.rooms[1].site = 2
  expect(put(data, [[1, 1, 1], [2, 1, 2, 0, 1]]).rules).toEqual([])
  expect(put(data, [[1, 1, 1], [2, 1, 2, 0, 2]]).rules).toEqual(['H9'])
  expect(put(data, [[1, 1, 2], [2, 1, 3, 0, 2]]).timetable.siteDays).toBe(1)
  expect(put(data, [[1, 1, 2], [2, 2, 3, 0, 2]]).timetable.siteDays).toBe(0)
  // One lesson over the break, another in that break at the other site: nobody can be at both.
  data.lessons[0].blocks = [2]
  data.lessons[0].acrossBreak = true
  data.classes[1].bell = 2
  data.bells[1].days[1] = day('08.30-08.45')
  expect(put(data, [[1, 1, 2], [2, 1, 1, 0, 2]]).rules).toEqual(['H9'])
  expect(put(data, [[1, 1, 2], [2, 1, 1, 0, 1]]).rules).toEqual([])
})

test('TC-28: a lesson that uses all its rooms needs and holds each of them', () => {
  const electives = { classes: [1, 2], teachers: [1, 2], rooms: [1, 2], allRooms: true }
  const data = school([electives, { classes: [4], teachers: [3], rooms: [1] }, { classes: [4], teachers: [3], rooms: [2] }])
  expect(put(data, [[1, 1, 1], [2, 1, 2, 0, 1]]).rules).toEqual([])
  expect(put(data, [[1, 1, 1], [2, 1, 1, 0, 1]]).texts).toEqual(['Ruang Lab sudah dipakai 7C.'])
  // The field takes two lessons at once.
  expect(put(data, [[1, 1, 1], [3, 1, 1, 0, 2]]).rules).toEqual([])
  data.rooms[1].capacity = 1
  expect(put(data, [[1, 1, 1], [3, 1, 1, 0, 2]]).rules).toEqual(['H3'])
  data.times = [{ kind: 'room', id: 2, marks: [{ day: 1, start: at('07.00'), end: at('07.45'), mark: 'no' }] }]
  expect(put(data, [[1, 1, 1]]).texts).toEqual(['Lapangan tidak bisa pada jam ini.'])
  const model = compile(data)
  expect(placementsOf(open(model, [{ lesson: 1, block: 0, length: 1, day: 1, period: 2, room: null, locked: false }]))).toHaveLength(1)
})

test('TC-07: a teacher with two bell patterns is compared by clock time', () => {
  const data = school([{ classes: [1], teachers: [1] }, { classes: [3], teachers: [1] }])
  // 07.00-07.45 and 07.40-08.20.
  expect(put(data, [[1, 1, 1], [2, 1, 2]]).texts).toEqual(['Guru 1 sudah mengajar 1A pukul 07.40.'])
  // 07.00-07.45 and 07.45-08.25.
  data.bells[1].days[1] = day('07.05-07.45 07.45-08.25')
  expect(put(data, [[1, 1, 1], [2, 1, 2]]).rules).toEqual([])
  expect(put(data, [[1, 1, 2], [2, 1, 2]]).rules).toEqual(['H2'])
})

test('TC-07: a lesson over a break leaves its teacher free during the break', () => {
  const data = school([{ classes: [1], teachers: [1], blocks: [2], acrossBreak: true }, { classes: [3], teachers: [1] }])
  data.bells[1].days[1] = day('08.30-08.45')
  expect(put(data, [[1, 1, 2], [2, 1, 1]]).rules).toEqual([])
})

test('TC-08: a mark made through one pattern applies to a class with another', () => {
  // The second period of 1A, 07.40-08.20, touches both first periods of 7A.
  const data = school([{ classes: [1], teachers: [1] }], { times: [{ kind: 'teacher', id: 1, marks: [{ day: 1, start: at('07.40'), end: at('08.20'), mark: 'no' }] }] })
  expect(put(data, [[1, 1, 1]]).rules).toEqual(['H4'])
  expect(put(data, [[1, 1, 2]]).rules).toEqual(['H4'])
  expect(put(data, [[1, 1, 3]]).rules).toEqual([])
})

test('TC-09: a room for two lessons takes two at once and refuses a third', () => {
  const data = school([1, 2, 4].map(id => ({ classes: [id], teachers: [Math.min(id, 3)], rooms: [2] })))
  expect(put(data, [[1, 1, 1, 0, 2], [2, 1, 1, 0, 2], [3, 1, 2, 0, 2]]).rules).toEqual([])
  expect(put(data, [[1, 1, 1, 0, 2], [2, 1, 1, 0, 2], [3, 1, 1, 0, 2]]).rules).toEqual(['H3'])
})

describe('soft rules', () => {
  test('empty periods of a class count from the first period, not after its last lesson', () => {
    const data = school([{ classes: [1], teachers: [1] }, { classes: [1], teachers: [2] }])
    expect(put(data, [[1, 1, 1], [2, 1, 2]]).timetable.classGaps).toBe(0)
    expect(put(data, [[1, 1, 1], [2, 1, 4]]).timetable.classGaps).toBe(2)
    expect(put(data, [[1, 1, 2]]).timetable.classGaps).toBe(1)
    data.times = [{ kind: 'class', id: 1, marks: [{ day: 1, start: at('07.00'), end: at('07.45'), mark: 'no' }] }]
    expect(put(data, [[1, 1, 2]]).timetable.classGaps).toBe(0)
  })

  test('idle periods of a teacher count between lessons, without breaks', () => {
    const data = school([{ classes: [1], teachers: [1] }, { classes: [2], teachers: [1] }])
    expect(put(data, [[1, 1, 2], [2, 1, 3]]).timetable.teacherGaps).toBe(0)
    expect(put(data, [[1, 1, 1], [2, 1, 4]]).timetable.teacherGaps).toBe(2)
    expect(put(data, [[1, 1, 1], [2, 2, 4]]).timetable.teacherGaps).toBe(0)
  })

  test('neighbouring days count only when the week has room to avoid them', () => {
    const week = { 1: UPPER, 2: UPPER, 3: UPPER, 4: UPPER }
    const data = school([{ classes: [1], teachers: [1], blocks: [1, 1] }], { bells: [{ id: 1, days: week }, { id: 2, days: week }] })
    expect(put(data, [[1, 1, 1, 0], [1, 2, 1, 1]]).timetable.spread).toBe(1)
    expect(put(data, [[1, 1, 1, 0], [1, 3, 1, 1]]).timetable.spread).toBe(0)
    data.lessons[0].blocks = [1, 1, 1]
    expect(put(data, [[1, 1, 1, 0], [1, 2, 1, 1], [1, 4, 1, 2]]).timetable.spread).toBe(0)
  })
})

describe('TC-38: rules of the school', () => {
  const rule = (more: Partial<SchoolRule> & Pick<SchoolRule, 'kind'>): SchoolRule => ({ id: 1, strict: true, subjects: [], classes: [], teachers: [], edge: 'first', n: 0, ...more })
  /** Fisika with teacher 1 and Matematika with teacher 2 in 7A; Fisika with teacher 3 in 7B. */
  const lessons = [{ classes: [1], teachers: [1] }, { classes: [1], teachers: [2], subject: 2 }, { classes: [2], teachers: [3] }]
  /** The rule as it is, and as a wish: then nothing is refused, and it is counted. */
  const both = (own: SchoolRule, places: Short[], data: Parameters<typeof school>[0] = lessons, more = {}) => ({ ...put(school(data, { rules: [own], ...more }), places), wish: put(school(data, { rules: [{ ...own, strict: false }], ...more }), places) })

  test('H10: subjects that are not on one day of a class', () => {
    const own = rule({ kind: 'apart', subjects: [1, 2] })
    expect(both(own, [[1, 1, 1], [2, 2, 1], [3, 2, 1]]).rules).toEqual([])
    const { texts, wish } = both(own, [[1, 1, 1], [2, 1, 4]])
    expect(texts).toEqual(['Fisika tidak boleh sehari dengan Matematika di 7A.'])
    expect([wish.rules, wish.timetable.broken]).toEqual([[], 1])
    // Not for a class that was not chosen.
    expect(both({ ...own, classes: [2] }, [[1, 1, 1], [2, 1, 4]]).rules).toEqual([])
  })

  test('H11: subjects that are not right after each other; a break in between is enough', () => {
    const own = rule({ kind: 'next', subjects: [1, 2] })
    expect(both(own, [[1, 1, 2], [2, 1, 1]]).texts).toEqual(['Fisika tidak boleh berurutan dengan Matematika di 7A.'])
    expect(both(own, [[1, 1, 1], [2, 1, 2]]).wish.timetable.broken).toBe(1)
    expect(both(own, [[1, 1, 2], [2, 1, 3]]).rules).toEqual([])
    expect(both(own, [[1, 1, 1], [2, 1, 3]]).rules).toEqual([])
  })

  test('H12: a subject only in the first or last periods', () => {
    const own = rule({ kind: 'only', subjects: [1], n: 2 })
    expect(both(own, [[1, 1, 2], [2, 1, 4]]).rules).toEqual([])
    const { texts, wish } = both(own, [[1, 1, 3]])
    expect([texts, wish.timetable.broken]).toEqual([['Fisika tidak boleh di jam ini menurut aturan.'], 1])
    expect(both({ ...own, edge: 'last' }, [[1, 1, 3], [3, 1, 2]]).rules).toEqual(['H12'])
  })

  test('H13: a subject at the same time in several classes', () => {
    const own = rule({ kind: 'together', subjects: [1] })
    expect(both(own, [[1, 1, 2], [3, 1, 2]]).rules).toEqual([])
    const { texts, wish } = both(own, [[1, 1, 2], [3, 1, 3]])
    expect([texts, wish.timetable.broken]).toEqual([['Harus bersamaan dengan 7B, yang ada di Senin jam 3.'], 1])
    expect(both(own, [[1, 1, 2]]).rules).toEqual([])
    // Blocks of different lengths have nothing to be together with.
    expect(both(own, [[1, 1, 1], [3, 2, 1]], [lessons[0]!, lessons[1]!, { classes: [2], teachers: [3], blocks: [2] }]).rules).toEqual([])
  })

  test('H14: days on which a teacher is in two bell patterns', () => {
    const data = [{ classes: [1], teachers: [1], blocks: [1, 1] }, { classes: [3], teachers: [1], blocks: [1, 1] }], own = rule({ kind: 'patterns', n: 1 })
    const one: Short[] = [[1, 1, 1], [2, 1, 4], [2, 2, 4, 1]], two: Short[] = [...one, [1, 2, 1, 1]]
    expect(both(own, one, data).rules).toEqual([])
    const { texts, wish } = both(own, two, data)
    expect([texts, wish.timetable.broken]).toEqual([['Guru 1 sudah 1 hari mengajar di lebih dari satu pola jam.'], 1])
    expect(both({ ...own, teachers: [2] }, two, data).rules).toEqual([])
    const never = both({ ...own, n: 0 }, one, data)
    expect([never.texts[0], never.wish.timetable.broken]).toEqual(['Guru 1 tidak boleh mengajar di lebih dari satu pola jam sehari.', 1])
  })

  test('a rule about what is gone is about nothing', () => {
    expect(both(rule({ kind: 'apart', subjects: [1, 99] }), [[1, 1, 1], [2, 1, 2]]).rules).toEqual([])
    expect(both(rule({ kind: 'apart', subjects: [1, 2], classes: [99] }), [[1, 1, 1], [2, 1, 2]]).rules).toEqual([])
  })
})

test('the periods of a class are even when no day has more than it needs, or much less', () => {
  // Four periods in two days: two and two is even, three and one is not.
  const data = school([1, 2, 3, 4].map(id => ({ classes: [1], teachers: [], subject: id % 2 + 1 })))
  expect(put(data, [[1, 1, 1], [2, 1, 2], [3, 2, 1], [4, 2, 2]]).timetable.uneven).toBe(0)
  expect(put(data, [[1, 1, 1], [2, 1, 2], [3, 1, 3], [4, 2, 2]]).timetable.uneven).toBe(1)
  expect(put(data, [[1, 1, 1], [2, 1, 2], [3, 1, 3], [4, 1, 4]]).timetable.uneven).toBe(3)
})

test('counts stay right however blocks come and go, also with conflicts', () => {
  const { school: data, solution } = makeSchool({ seed: 5, classes: 8, fill: 0.8, bells: 2, pairs: 2, coTaught: 0.2, labs: 1, sites: 2, fixed: 0.1, rules: 'mixed' })
  const model = compile(data)
  const timetable = open(model, solution)
  // Every block to another place without asking, then back.
  const were = [...timetable.at]
  const rooms = [...timetable.room]
  model.blocks.forEach((block, b) => { timetable.remove(b); timetable.place(b, (were[b] * 7 + b) % block.spots.length, block.rooms[0]) })
  const again = open(model, placementsOf(timetable))
  const numbers = ({ classGaps, teacherGaps, spread, avoided, siteDays, uneven, broken }: typeof timetable) => ({ classGaps, teacherGaps, spread, avoided, siteDays, uneven, broken })
  expect(numbers(timetable)).toEqual(numbers(again))
  // The wishes counted along the way are those counted at the end.
  expect(timetable.broken).toBe(timetable.brokenRules().reduce((sum, n, r) => sum + (data.rules[r].strict ? 0 : n), 0))
  expect(timetable.broken).toBeGreaterThan(0)
  expect(new Set(conflicts(timetable).map(({ rule, owner }) => `${rule} ${owner}`))).toEqual(new Set(conflicts(again).map(({ rule, owner }) => `${rule} ${owner}`)))
  const kinds = [...new Set(conflicts(timetable).map(({ rule }) => rule))].sort()
  expect(kinds).toEqual([...new Set(broken(data, placementsOf(timetable)).map(text => text.split(' ')[0]))])
  expect(kinds.length).toBeGreaterThan(4)

  model.blocks.forEach((_, b) => timetable.remove(b))
  expect(numbers(timetable)).toEqual({ classGaps: 0, teacherGaps: 0, spread: 0, avoided: 0, siteDays: 0, uneven: numbers(new Timetable(model)).uneven, broken: 0 })
  expect(timetable.brokenRules().every(n => n === 0)).toBe(true)
  model.blocks.forEach((_, b) => timetable.place(b, were[b], rooms[b]))
  expect(conflicts(timetable)).toEqual([])
  expect(numbers(timetable)).toEqual(numbers(open(model, solution)))
})

test('a stored placement that points to nothing counts as not placed', () => {
  const data = school([{ classes: [1], teachers: [1], blocks: [2, 1], rooms: [1] }])
  const good: Placement = { lesson: 1, block: 0, length: 2, day: 1, period: 1, room: 1, locked: true }
  const model = compile(data)
  expect(placementsOf(open(model, [good]))).toEqual([good])
  for (const change of [{ lesson: 9 }, { block: 5 }, { length: 1 }, { day: 5 }, { period: 9 }, { room: 2 }, { room: null }]) expect(placementsOf(open(model, [{ ...good, ...change }])), JSON.stringify(change)).toEqual([])
})

test('why a block has no place, and which lesson could make room', () => {
  // 7A is full on day 1 with lesson 1; its teacher 2 teaches 7B all day 2 but for the last period.
  const data = school([{ classes: [1], teachers: [1], blocks: [2, 2] }, { classes: [2], teachers: [2], blocks: [1, 1, 1] }, { classes: [1], teachers: [2], subject: 2 }, { classes: [1], teachers: [3] }])
  const { timetable } = put(data, [[1, 1, 1, 0], [2, 2, 1, 0], [2, 2, 2, 1], [2, 2, 3, 2], [4, 2, 4]])
  timetable.place(1, 2, -1)
  const block = timetable.model.blocks.findIndex(({ lesson }) => lesson === 2)
  const reasons = why(timetable, block)
  expect(whyText(timetable.model, block, reasons)).toBe('Matematika 7A (1 jam): dari 8 tempat, 5 karena 7A sudah terisi, 3 karena Guru 2 sudah mengajar.')
  // Lesson 4 alone holds day 2, period 4; every place is held by exactly one lesson here.
  expect(reasons.moves).toHaveLength(8)
  expect(reasons.moves.find(({ spot }) => spot === 7)!.by).toBe(6)
  timetable.pinned[6] = 1
  expect(why(timetable, block).moves).toHaveLength(7)
})

test('no hint moves a lesson that has a fixed time', () => {
  const data = school([{ classes: [1], teachers: [1], blocks: [2], fixed: [{ day: 1, period: 1 }] }, { classes: [1], teachers: [2] }])
  const { timetable } = put(data, [[1, 1, 1]])
  expect(why(timetable, 1)).toMatchObject({ places: 8, free: 6, moves: [] })
  data.lessons[0].fixed = []
  expect(why(put(data, [[1, 1, 1]]).timetable, 1).moves).toHaveLength(2)
})
