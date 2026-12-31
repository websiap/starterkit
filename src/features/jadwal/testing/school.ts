// Makes schools for tests and the benchmark. It first plans a timetable and then derives the data from it, so every
// school has a solution without conflicts. Names are invented numbers, never those of real people.
import { randomFrom } from '../random'
import type { Bell, BellEntry, Lesson, Mark, Placement, School, SchoolRule } from '../rules'

export type Options = {
  seed: number
  classes: number
  days?: number
  periods?: number
  /** Share of a class's periods that have a lesson. */
  fill: number
  /** The most periods a teacher gets in a week. */
  load?: number
  /** Teachers to share the lessons among. Once there are this many, they also teach other subjects. Fewer is harder. */
  teachers?: number
  /** Share of a teacher's spare periods that are marked "cannot". With 0.7 a teacher has little choice left. */
  busy?: number
  /** With 2, the second half of the classes has shorter periods and breaks at other times. */
  bells?: 1 | 2
  /** Pairs of classes that have one lesson together, in a hall for two lessons at once. */
  pairs?: number
  /** Share of lessons with a second teacher. */
  coTaught?: number
  /** Laboratories shared by the whole school. */
  labs?: number
  /** With 2, the second half of the classes is at another site, and teachers need `travel` minutes to get there. */
  sites?: 1 | 2
  travel?: number
  /** Share of lessons with all their blocks at a fixed time. */
  fixed?: number
  /** Rules of the school that the solution keeps; with `mixed`, a third of them are only wishes, broken or not. */
  rules?: 'kept' | 'mixed'
}

const SHAPES = [[2, 2, 1], [2, 2], [2, 2, 2], [2, 1], [2], [1, 1], [3], [2, 2], [1], [1, 1, 1]]

/** `sections` are the lengths of the parts between breaks. */
function makeBell(id: number, days: number, sections: number[], minutes: number): Bell {
  const entries: BellEntry[] = []
  let time = 7 * 60
  sections.forEach((length, s) => {
    if (s) { entries.push({ start: time, end: time + 20, kind: 'other', label: 'Istirahat' }); time += 20 }
    for (let i = 0; i < length; i++, time += minutes) entries.push({ start: time, end: time + minutes, kind: 'lesson', label: '' })
  })
  return { id, days: Object.fromEntries(Array.from({ length: days }, (_, day) => [day + 1, entries])) }
}

export function makeSchool({ seed, classes, days = 6, periods = 10, fill, load = 30, teachers: staff = classes * 2, busy = 0.3, bells = 1, pairs = 0, coTaught = 0, labs = 0, sites = 1, travel = 20, fixed = 0, rules }: Options): { school: School; solution: Placement[] } {
  const random = randomFrom(seed)
  const below = (n: number) => Math.floor(random() * n)
  const shuffled = <T>(list: T[]) => { const copy = [...list]; for (let i = copy.length - 1; i > 0; i--) { const j = below(i + 1); [copy[i], copy[j]] = [copy[j], copy[i]] } return copy }

  const third = Math.floor(periods / 3)
  const sections = [[periods - 2 * third, third, third], [third, third, periods - 2 * third]]
  const patterns = [makeBell(1, days, sections[0], 45), makeBell(2, days, sections[1], 40)].slice(0, bells)
  const patternOf = (k: number) => (bells === 2 && k >= classes / 2 ? 1 : 0)
  const siteOf = (k: number) => (sites === 2 ? (k >= classes / 2 ? 2 : 1) : null)
  const lessonTimes = patterns.map(bell => bell.days[1].filter(entry => entry.kind === 'lesson'))
  const sectionOf = sections.map(lengths => lengths.flatMap((length, s) => Array<number>(length).fill(s)))

  const subjects = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, name: `Mapel ${i + 1}` }))
  const HALL_SUBJECT = 1, LAB_SUBJECTS = [2, 3]
  const rooms = [
    ...Array.from({ length: classes }, (_, k) => ({ id: k + 1, name: `R${k + 1}`, capacity: 1, site: siteOf(k) })),
    { id: classes + 1, name: 'Aula', capacity: 2, site: siteOf(0) },
    ...Array.from({ length: labs }, (_, i) => ({ id: classes + 2 + i, name: `Lab ${i + 1}`, capacity: 1, site: sites === 2 ? 1 + i % 2 : null })),
  ]
  const laboratories = rooms.slice(classes + 1)

  type Start = { day: number; period: number }
  type Planned = { classes: number[]; subject: number; blocks: number[]; starts: Start[] }
  const planned: Planned[] = []
  let taken: Uint8Array[] = Array.from({ length: classes }, () => new Uint8Array(days * periods))
  /** Plans the lessons for `who`, or nothing when a block finds no place. */
  const plan = (who: number[], lessons: { subject: number; blocks: number[] }[]): Planned[] | null => {
    const pattern = patternOf(who[0])
    const grids = who.map(k => taken[k].slice())
    const result = lessons.map((lesson): Planned => ({ ...lesson, classes: who, starts: [] }))
    const order = shuffled(result.flatMap(item => item.blocks.map((length, i) => ({ item, i, length })))).sort((a, b) => b.length - a.length)
    for (const { item, i, length } of order) {
      const options: Start[] = []
      for (let day = 0; day < days; day++) {
        if (item.starts.some(start => start?.day === day)) continue
        for (let period = 0; period + length <= periods; period++) {
          if (sectionOf[pattern][period] !== sectionOf[pattern][period + length - 1]) continue
          if (grids.every(grid => grid.subarray(day * periods + period, day * periods + period + length).every(used => !used))) options.push({ day, period })
        }
      }
      if (!options.length) return null
      const start = item.starts[i] = options[below(options.length)]
      for (const grid of grids) grid.fill(1, start.day * periods + start.period, start.day * periods + start.period + length)
    }
    who.forEach((k, i) => { taken[k] = grids[i] })
    return result
  }

  for (let p = 0; p < pairs; p++) {
    const k = p * 2
    if (k + 1 < classes && patternOf(k) === patternOf(k + 1)) planned.push(...plan([k, k + 1], [{ subject: HALL_SUBJECT, blocks: [2] }]) ?? [])
  }
  const target = Math.round(days * periods * fill)
  for (let k = 0; k < classes; k++) {
    const missing = target - taken[k].reduce((sum, used) => sum + used, 0)
    let found: Planned[] | null = null
    for (let attempt = 0; attempt < 2000 && !found; attempt++) {
      const lessons: { subject: number; blocks: number[] }[] = []
      let left = missing
      for (const { id } of shuffled(subjects.slice(1))) {
        const fitting = SHAPES.filter(shape => shape.reduce((a, b) => a + b, 0) <= left)
        if (!fitting.length) break
        const blocks = fitting[below(fitting.length)]
        left -= blocks.reduce((a, b) => a + b, 0)
        lessons.push({ subject: id, blocks })
      }
      if (!left) found = plan([k], lessons)
    }
    if (!found) throw new Error(`No plan for class ${k + 1} (seed ${seed})`)
    planned.push(...found)
  }

  // Teachers and rooms, from the planned times.
  type Busy = { day: number; start: number; end: number; site?: number | null }
  const times = ({ classes: [k], blocks, starts }: Planned): Busy[] => starts.map(({ day, period }, i) => {
    const list = lessonTimes[patternOf(k)]
    return { day: day + 1, start: list[period].start, end: list[period + blocks[i] - 1].end, site: siteOf(k) }
  })
  /** Too close for one teacher: at once, or at two sites without the time to get there. */
  const meet = (a: Busy, b: Busy) => { const way = a.site && b.site && a.site !== b.site ? travel : 0; return a.day === b.day && a.start < b.end + way && b.start < a.end + way }
  const teachers: { id: number; subject: number; load: number; busy: Busy[]; perDay: number[] }[] = []
  const hire = (lesson: Planned, except?: number) => {
    const total = lesson.blocks.reduce((a, b) => a + b, 0)
    const when = times(lesson)
    const able = teachers.filter(teacher => teacher.id !== except && teacher.load + total <= load && !teacher.busy.some(a => when.some(b => meet(a, b))))
    const same = able.filter(teacher => teacher.subject === lesson.subject)
    const free = same.length || teachers.length < staff ? same : able
    const teacher = free.sort((a, b) => b.load - a.load)[0] ?? { id: teachers.length + 1, subject: lesson.subject, load: 0, busy: [], perDay: Array<number>(8).fill(0) }
    if (!free.length) teachers.push(teacher)
    teacher.load += total
    teacher.busy.push(...when)
    when.forEach(({ day }, i) => { teacher.perDay[day] += lesson.blocks[i] })
    return teacher.id
  }
  const labBusy = new Map(laboratories.map(({ id }) => [id, [] as Busy[]]))
  const solution: Placement[] = []
  const lessons = shuffled(planned).map((lesson, index): Lesson => {
    const id = index + 1
    const own = [hire(lesson)]
    if (random() < coTaught) own.push(hire(lesson, own[0]))
    const when = times(lesson)
    let chosen: (number | null)[] = when.map(() => null)
    let allowed: number[] = []
    if (lesson.classes.length > 1 && siteOf(lesson.classes[0]) === siteOf(0)) { allowed = [classes + 1]; chosen = when.map(() => classes + 1) }
    else if (LAB_SUBJECTS.includes(lesson.subject)) {
      const labIds = laboratories.filter(({ site }) => site === siteOf(lesson.classes[0])).map(({ id }) => id)
      const labsFree = when.map(time => labIds.find(lab => !labBusy.get(lab)!.some(other => meet(time, other))))
      if (labsFree.length && labsFree.every(lab => lab !== undefined)) {
        allowed = labIds
        chosen = labsFree as number[]
        when.forEach((time, i) => labBusy.get(chosen[i]!)!.push(time))
      }
    }
    lesson.starts.forEach(({ day, period }, block) => solution.push({ lesson: id, block, length: lesson.blocks[block], day: day + 1, period: period + 1, room: chosen[block], locked: false }))
    return { id, subject: lesson.subject, classes: lesson.classes.map(k => k + 1), teachers: own, rooms: allowed, blocks: lesson.blocks, acrossBreak: false, allRooms: false, fixed: fixed && random() < fixed ? lesson.starts.map(({ day, period }) => ({ day: day + 1, period: period + 1 })) : [] }
  })
  // More than two pairs in the hall at once would break the plan: those use no room.
  for (const placement of solution.filter(({ room }) => room === classes + 1)) {
    const together = solution.filter(other => other.room === classes + 1 && other.day === placement.day && Math.abs(other.period - placement.period) < 3)
    if (together.length > 2) { placement.room = null; lessons[placement.lesson - 1].rooms = [] }
  }

  const spare = (teacher: typeof teachers[number]): Mark[] => {
    const marks: Mark[] = []
    for (let day = 1; day <= days; day++) for (const { start, end } of lessonTimes[0]) {
      const wanted = random() < busy
      if (wanted && !teacher.busy.some(other => meet({ day, start, end }, other))) marks.push({ day, start, end, mark: 'no' })
    }
    return marks
  }

  /** One rule of each kind at a time, for the classes in which the solution keeps it. */
  const makeRules = (): SchoolRule[] => {
    const made: Omit<SchoolRule, 'id'>[] = [], blank = { strict: true, subjects: [], classes: [], teachers: [], edge: 'first' as const, n: 0 }
    const lessonOf = (placement: Placement) => lessons[placement.lesson - 1]
    const bellPeriods = (k: number) => lessonTimes[patternOf(k)]
    const timeOf = (placement: Placement) => { const list = bellPeriods(lessonOf(placement).classes[0] - 1); return { start: list[placement.period - 1].start, end: list[placement.period + placement.length - 2].end } }
    const has = (k: number, subject: number) => solution.filter(placement => lessonOf(placement).subject === subject && lessonOf(placement).classes.includes(k + 1))
    const keeping = (test: (k: number) => boolean) => Array.from({ length: classes }, (_, k) => k).filter(test).map(k => k + 1)
    const add = (rule: Partial<SchoolRule> & Pick<SchoolRule, 'kind'>) => { if (made.length < 30) made.push({ ...blank, ...rule }) }
    for (let i = 0; i < 6; i++) {
      const [a, b] = shuffled(subjects.slice(1)).map(({ id }) => id), subject = a
      const both = (k: number) => has(k, a).length > 0 && has(k, b).length > 0
      const apart = keeping(k => both(k) && !has(k, a).some(x => has(k, b).some(y => x.day === y.day)))
      if (apart.length) add({ kind: 'apart', subjects: [a, b], classes: apart })
      const next = keeping(k => both(k) && !has(k, a).some(x => has(k, b).some(y => x.day === y.day && (timeOf(x).end === timeOf(y).start || timeOf(y).end === timeOf(x).start))))
      if (next.length) add({ kind: 'next', subjects: [a, b], classes: next })
      const n = Math.ceil(periods / 2), early = keeping(k => has(k, subject).length > 0 && has(k, subject).every(x => x.period + x.length - 1 <= n)), late = keeping(k => has(k, subject).length > 0 && has(k, subject).every(x => x.period > periods - n))
      if (early.length) add({ kind: 'only', subjects: [subject], classes: early, edge: 'first', n })
      if (late.length) add({ kind: 'only', subjects: [subject], classes: late, edge: 'last', n })
    }
    // Lessons with one block that happen to be at the same time in two classes.
    const single = solution.filter(x => lessonOf(x).blocks.length === 1 && lessonOf(x).classes.length === 1)
    for (const x of single) for (const y of single) {
      if (x.lesson >= y.lesson || made.filter(({ kind }) => kind === 'together').length > 4 || lessonOf(x).subject !== lessonOf(y).subject || x.length !== y.length || x.day !== y.day || timeOf(x).start !== timeOf(y).start) continue
      add({ kind: 'together', subjects: [lessonOf(x).subject], classes: [...lessonOf(x).classes, ...lessonOf(y).classes] })
    }
    if (bells === 2) {
      const mixedDays = (id: number) => { let count = 0; for (let day = 1; day <= days; day++) if (new Set(solution.filter(x => x.day === day && lessonOf(x).teachers.includes(id)).map(x => patternOf(lessonOf(x).classes[0] - 1))).size > 1) count++; return count }
      add({ kind: 'patterns', teachers: teachers.map(({ id }) => id).filter(id => mixedDays(id) <= 1), n: 1 })
    }
    if (rules === 'mixed') {
      made.length = Math.min(made.length, 24)
      made.forEach((rule, i) => { rule.strict = i % 3 > 0 })
      const wish = { strict: false }
      add({ kind: 'apart', subjects: [2, 3, 4, 5], ...wish }); add({ kind: 'next', subjects: [6, 7, 8, 9], ...wish }); add({ kind: 'only', subjects: [10, 11], n: 3, ...wish }); add({ kind: 'together', subjects: [12, 13], ...wish })
      add({ kind: 'patterns', n: 0, ...wish })
    }
    return made.map((rule, i) => ({ id: i + 1, ...rule }))
  }

  return {
    solution,
    school: {
      bells: patterns, subjects, rooms, travel: sites === 2 ? travel : 0,
      sites: sites === 2 ? [{ id: 1, name: 'Lokasi 1' }, { id: 2, name: 'Lokasi 2' }] : [],
      teachers: teachers.map(({ id, perDay }) => ({ id, name: `Guru ${id}`, maxPerDay: Math.min(16, Math.max(8, ...perDay)) })),
      classes: Array.from({ length: classes }, (_, k) => ({ id: k + 1, name: `Kelas ${k + 1}`, bell: patternOf(k) + 1, room: k + 1, site: siteOf(k) })),
      rules: rules ? makeRules() : [],
      times: teachers.map(teacher => ({ kind: 'teacher' as const, id: teacher.id, marks: spare(teacher) })),
      lessons,
    },
  }
}
