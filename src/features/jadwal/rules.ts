// The rules of the timetable (SPEC 8 and the soft rules of SPEC 9), and nowhere else: the solver, the board, and the
// server all use this file. Pure: no storage, no browser code.
//
// Bell patterns differ, so lessons are compared by clock time. `compile` cuts each day at every start and end of a
// lesson period in any pattern; the pieces are "atoms". A period covers one or more whole atoms, and two periods
// overlap exactly when they share an atom. Lessons that end when another starts share none.

export type OwnerKind = 'class' | 'teacher' | 'room' | 'subject'
/** Minutes after midnight; days are 1 (Senin) to 7 (Ahad). */
export type Mark = { day: number; start: number; end: number; mark: 'no' | 'avoid' }
export type BellEntry = { start: number; end: number; kind: 'lesson' | 'other'; label: string }
export type Bell = { id: number; days: Record<number, BellEntry[]> }
export type Teacher = { id: number; name: string; maxPerDay: number | null }
export type Subject = { id: number; name: string }
export type Room = { id: number; name: string; capacity: number; site: number | null }
export type Class = { id: number; name: string; bell: number; room: number | null; site: number | null }
/** Buildings far apart. A school has none, or two or more. */
export type Site = { id: number; name: string }
/** A block with a fixed time has that first period. */
export type FixedTime = { day: number; period: number }
export type Lesson = { id: number; subject: number; classes: number[]; teachers: number[]; rooms: number[]; blocks: number[]; acrossBreak: boolean
  /** Takes all of `rooms` at once instead of one of them. */
  allRooms: boolean
  /** Per block, in the order of `blocks`; a missing one is free. */
  fixed: (FixedTime | null)[]
}
/**
 * A rule of the school besides those that always hold (SPEC 13). `apart`: no two of the subjects on one day of a class.
 * `next`: no two of them right after each other. `only`: the subjects are in the first or last `n` periods of a day.
 * `together`: a subject is at the same time in all of the classes. `patterns`: a teacher has lessons in more than one
 * bell pattern on at most `n` days a week.
 */
export type SchoolRule = {
  id: number; kind: 'apart' | 'next' | 'only' | 'together' | 'patterns'
  /** Never broken; otherwise the solver only tries. */
  strict: boolean
  subjects: number[]
  /** For these classes, or teachers for `patterns`; none is all. */
  classes: number[]; teachers: number[]
  edge: 'first' | 'last'; n: number
}
export type School = {
  bells: Bell[]; teachers: Teacher[]; subjects: Subject[]; rooms: Room[]; classes: Class[]; sites: Site[]
  /** Minutes a teacher needs from one site to another. */
  travel: number
  times: { kind: OwnerKind; id: number; marks: Mark[] }[]
  lessons: Lesson[]
  rules: SchoolRule[]
}
/** `period` counts the lesson periods of the day from 1. `room` is null when the lesson does not choose rooms itself. */
export type Placement = { lesson: number; block: number; length: number; day: number; period: number; room: number | null; locked: boolean }

export type Rule = 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6' | 'H7' | 'H8' | 'H9' | 'H10' | 'H11' | 'H12' | 'H13' | 'H14'
/** Why a block cannot be somewhere. `owner` is an index in `Model.owners`, `by` in `Model.blocks`; -1 is none. */
export type Refusal = { rule: Rule; owner: number; by: number }
export type Weights = { classGaps: number; teacherGaps: number; spread: number; even: number; avoid: number; rules: number }
export type Priority = keyof typeof PRIORITY
export const PRIORITY = { ignore: 0, important: 2, veryImportant: 10 }
export const WEIGHTS: Weights = { classGaps: PRIORITY.veryImportant, teacherGaps: PRIORITY.important, spread: PRIORITY.important, even: PRIORITY.important, avoid: 5, rules: PRIORITY.veryImportant }

type Owner = { kind: OwnerKind; id: number; name: string; capacity: number; maxPerDay: number }
/** One possible start of a block. When `fits` is false the block runs past the day or over a break (H5). */
export type Spot = { day: number; period: number; fits: boolean; mask: number; atoms: number[]; from: number; to: number; minutes: number; start: number; end: number }
export type Block = {
  lesson: number; index: number; length: number; bell: number
  /** Owners of the block besides its room: classes, then teachers. */
  owners: number[]
  subject: number
  /** Rooms to choose one from, as owners; [-1] when it chooses none. */
  rooms: number[]
  /** Rooms it takes all of, as owners. */
  held: number[]
  fixed: FixedTime | null
  /** The site when it has no room, as a bit; 0 is none. */
  site: number
  spots: Spot[]
  /** The rules `apart` and `next` about its subject, as bits by their place in `School.rules`. */
  apart: number; next: number
  /** Per day the periods that `only` leaves open, as bits: when it is strict, and when it is a wish. */
  must: number[] | null; wish: number[] | null
  /** Blocks of other classes that are to be at the same time. */
  partners: { b: number; strict: boolean; rule: number }[]
}
type LessonInfo = { id: number; first: number; count: number; oncePerDay: boolean; leastAdjacent: number; choosesRoom: boolean }
export type Model = {
  school: School; owners: Owner[]; sites: Int32Array; blocks: Block[]; lessons: LessonInfo[]; atoms: number; bells: number
  /** The index in `lessons` by id. */
  lessonAt: Map<number, number>
  /** Periods marked "no" and "avoid", as bits, by owner, bell pattern, and day. */
  no: Int32Array; avoid: Int32Array
  /** Per teacher: minutes before each atom in which one of the teacher's bell patterns has a lesson period. */
  live: Int32Array
  /** Which rules are about a class, and which are strict, as bits. */
  scope: Int32Array; strict: number
  /** Per teacher: the days with several bell patterns that are allowed, and wished; 7 is any. */
  mostPatterns: Uint8Array; wishPatterns: Uint8Array
  /** Per class: the most periods a day needs when they are shared evenly; other days have at most one less. */
  level: Uint8Array
  /** Per owner and day: periods that are not marked "no" in its own pattern. Classes only. */
  roomy: Uint8Array
  /** The usual length of a period, to count a teacher's idle minutes as periods. */
  usualPeriod: number
}

const DAYS = 8 // index 0 is unused
const bits = (n: number) => { let count = 0; for (; n; n &= n - 1) count++; return count }
/** Pairs of days next to each other in a set of days (bit 0 is Senin). Ahad and Senin are next to each other. */
const adjacent = (days: number) => bits(days & ((days << 1 | days >> 6) & 127))

export function compile(school: School): Model {
  const lessonPeriods = (bell: Bell, day: number) => (bell.days[day] ?? []).filter(entry => entry.kind === 'lesson')

  // Atoms, numbered over the whole week.
  const cuts: number[][] = [[]]
  const firstAtom = [0, 0]
  for (let day = 1; day < DAYS; day++) {
    const times = school.bells.flatMap(bell => lessonPeriods(bell, day).flatMap(({ start, end }) => [start, end]))
    cuts[day] = [...new Set(times)].sort((a, b) => a - b)
    firstAtom[day + 1] = firstAtom[day] + Math.max(0, cuts[day].length - 1)
  }
  const atoms = firstAtom[DAYS]
  const atomOf = (day: number, time: number) => firstAtom[day] + cuts[day].indexOf(time)

  const owners: Owner[] = [
    ...school.classes.map(({ id, name }): Owner => ({ kind: 'class', id, name, capacity: 1, maxPerDay: 0 })),
    ...school.teachers.map(({ id, name, maxPerDay }): Owner => ({ kind: 'teacher', id, name, capacity: 1, maxPerDay: maxPerDay ?? 0 })),
    ...school.rooms.map(({ id, name, capacity }): Owner => ({ kind: 'room', id, name, capacity, maxPerDay: 0 })),
    ...school.subjects.map(({ id, name }): Owner => ({ kind: 'subject', id, name, capacity: 0, maxPerDay: 0 })),
  ]
  const ownerIndex = new Map(owners.map((owner, index) => [`${owner.kind}${owner.id}`, index]))
  const find = (kind: OwnerKind, id: number) => {
    const index = ownerIndex.get(`${kind}${id}`)
    if (index === undefined) throw new Error(`Unknown ${kind} ${id}`)
    return index
  }
  const severalSites = school.sites.length > 1
  const siteBit = (id: number | null) => { const index = severalSites ? school.sites.findIndex(site => site.id === id) : -1; return index < 0 ? 0 : 1 << index }
  /** The site of each room, as a bit. */
  const sites = new Int32Array(owners.length)
  school.rooms.forEach(({ id, site }) => { sites[find('room', id)] = siteBit(site) })
  const bellIndex = new Map(school.bells.map((bell, index) => [bell.id, index]))
  const classes = new Map(school.classes.map(item => [item.id, item]))

  // A period counts as marked when it overlaps the mark, even by a minute.
  const no = new Int32Array(owners.length * school.bells.length * DAYS)
  const avoid = new Int32Array(no.length)
  for (const { kind, id, marks } of school.times) {
    const owner = ownerIndex.get(`${kind}${id}`)
    if (owner === undefined) continue
    school.bells.forEach((bell, b) => marks.forEach(mark => lessonPeriods(bell, mark.day).forEach((period, p) => {
      if (period.start < mark.end && mark.start < period.end) (mark.mark === 'no' ? no : avoid)[(owner * school.bells.length + b) * DAYS + mark.day] |= 1 << p
    })))
  }

  const spotLists = new Map<string, Spot[]>()
  const spotsFor = (b: number, length: number, acrossBreak: boolean) => {
    const key = `${b} ${length} ${acrossBreak}`
    let spots = spotLists.get(key)
    if (spots) return spots
    spots = []
    for (let day = 1; day < DAYS; day++) {
      const entries = school.bells[b].days[day] ?? []
      const periods = lessonPeriods(school.bells[b], day)
      periods.forEach((first, p) => {
        const covered = periods.slice(p, p + length)
        const last = covered[covered.length - 1]
        const overBreak = entries.some(entry => entry.kind === 'other' && entry.start >= first.end && entry.end <= last.start)
        const list = covered.flatMap(({ start, end }) => { const from = atomOf(day, start); return Array.from({ length: atomOf(day, end) - from }, (_, i) => from + i) })
        spots!.push({
          day, period: p + 1, fits: covered.length === length && (acrossBreak || !overBreak), mask: ((1 << covered.length) - 1) << p,
          atoms: list, from: list[0], to: list[list.length - 1] + 1, minutes: covered.reduce((sum, { start, end }) => sum + end - start, 0), start: first.start, end: last.end,
        })
      })
    }
    spotLists.set(key, spots)
    return spots
  }

  const blocks: Block[] = []
  const lessons = school.lessons.map((lesson, index): LessonInfo => {
    const own = lesson.classes.map(id => classes.get(id)!)
    const bell = bellIndex.get(own[0].bell)!
    const home = own.length === 1 ? own[0].room : null
    const allRooms = lesson.allRooms && lesson.rooms.length > 0
    const held = allRooms ? lesson.rooms.map(id => find('room', id)) : []
    const rooms = lesson.rooms.length && !allRooms ? lesson.rooms.map(id => find('room', id)) : [home === null || allRooms ? -1 : find('room', home)]
    const first = blocks.length
    lesson.blocks.forEach((length, i) => blocks.push({
      lesson: index, index: i, length, bell, rooms, held, fixed: lesson.fixed[i] ?? null, site: siteBit(own[0].site), subject: find('subject', lesson.subject), spots: spotsFor(bell, length, lesson.acrossBreak), apart: 0, next: 0, must: null, wish: null, partners: [],
      owners: [...lesson.classes.map(id => find('class', id)), ...lesson.teachers.map(id => find('teacher', id))],
    }))
    let days = 0
    for (let day = 1; day < DAYS; day++) if (lessonPeriods(school.bells[bell], day).length) days |= 1 << (day - 1)
    // How few neighbouring days this many blocks can have in this week; only what is above it costs.
    const count = Math.min(lesson.blocks.length, bits(days))
    let least = 7
    for (let set = 0; set < 128; set++) if ((set & ~days) === 0 && bits(set) === count) least = Math.min(least, adjacent(set))
    return { id: lesson.id, first, count: lesson.blocks.length, oncePerDay: lesson.blocks.length <= bits(days), leastAdjacent: least, choosesRoom: lesson.rooms.length > 0 && !allRooms }
  })

  // The school's own rules. What they name may be gone; a rule about chosen classes that are gone is about none.
  const scope = new Int32Array(owners.length), mostPatterns = new Uint8Array(owners.length).fill(7), wishPatterns = new Uint8Array(owners.length).fill(7)
  let strict = 0
  school.rules.forEach((rule, r) => {
    const bit = 1 << r, subjects = new Set(rule.subjects.map(id => ownerIndex.get(`subject${id}`))), about = (lesson: Lesson) => !rule.classes.length || lesson.classes.some(id => rule.classes.includes(id))
    if (rule.strict) strict |= bit
    if (rule.kind === 'patterns') {
      const most = rule.strict ? mostPatterns : wishPatterns
      owners.forEach((owner, o) => { if (owner.kind === 'teacher' && (!rule.teachers.length || rule.teachers.includes(owner.id))) most[o] = Math.min(most[o], rule.n) })
      return
    }
    owners.forEach((owner, o) => { if (owner.kind === 'class' && (!rule.classes.length || rule.classes.includes(owner.id))) scope[o] |= bit })
    const own = blocks.filter(block => subjects.has(block.subject) && about(school.lessons[block.lesson]))
    if (rule.kind === 'apart' || rule.kind === 'next') for (const block of own) block[rule.kind] |= bit
    if (rule.kind === 'only') for (const block of own) {
      const key = rule.strict ? 'must' : 'wish', open = block[key] ??= Array<number>(DAYS).fill(-1)
      for (let day = 1; day < DAYS; day++) { const count = lessonPeriods(school.bells[block.bell], day).length, few = Math.min(rule.n, count); open[day] &= ((1 << few) - 1) << (rule.edge === 'first' ? 0 : count - few) }
    }
    // The first lesson of each class, block by block; blocks of another length have no partner.
    if (rule.kind === 'together') for (const subject of subjects) {
      const seen = new Set<number>(), group = school.lessons.flatMap((lesson, l) => {
        if (!lesson.blocks.length || blocks[lessons[l].first].subject !== subject || !about(lesson) || lesson.classes.some(id => seen.has(id))) return []
        for (const id of lesson.classes) seen.add(id)
        return [lessons[l]]
      })
      for (const one of group) for (const other of group) if (one !== other) for (let i = 0; i < Math.min(one.count, other.count); i++) {
        const block = blocks[one.first + i], b = other.first + i
        if (block.length === blocks[b].length && !block.partners.some(partner => partner.b === b && partner.strict >= rule.strict)) block.partners = [...block.partners.filter(partner => partner.b !== b), { b, strict: rule.strict, rule: r }]
      }
    }
  })

  const level = new Uint8Array(owners.length), roomy = new Uint8Array(owners.length * DAYS)
  school.classes.forEach((item, o) => {
    const bell = bellIndex.get(item.bell)!, hours = blocks.reduce((sum, block) => sum + (block.owners.includes(o) ? block.length : 0), 0)
    let most = 0
    for (let day = 1; day < DAYS; day++) most = Math.max(most, roomy[o * DAYS + day] = lessonPeriods(school.bells[bell], day).length - bits(no[(o * school.bells.length + bell) * DAYS + day]))
    const holds = (n: number) => { let sum = 0; for (let day = 1; day < DAYS; day++) sum += Math.min(n, roomy[o * DAYS + day]); return sum }
    while (level[o] < most && holds(level[o]) < hours) level[o]++
  })

  const live = new Int32Array(owners.length * (atoms + 1))
  owners.forEach((owner, o) => {
    if (owner.kind !== 'teacher') return
    const minutes = new Int32Array(atoms)
    const used = new Set(blocks.filter(block => block.owners.includes(o)).map(block => block.bell))
    for (const b of used) for (let day = 1; day < DAYS; day++) for (const { start, end } of lessonPeriods(school.bells[b], day)) {
      for (let atom = atomOf(day, start); atom < atomOf(day, end); atom++) minutes[atom] = cuts[day][atom - firstAtom[day] + 1] - cuts[day][atom - firstAtom[day]]
    }
    for (let atom = 0; atom < atoms; atom++) live[o * (atoms + 1) + atom + 1] = live[o * (atoms + 1) + atom] + minutes[atom]
  })
  const lengths = school.bells.flatMap(bell => Object.values(bell.days).flat().filter(entry => entry.kind === 'lesson').map(({ start, end }) => end - start)).sort((a, b) => a - b)

  return { school, owners, sites, blocks, lessons, lessonAt: new Map(lessons.map(({ id }, l) => [id, l])), atoms, bells: school.bells.length, no, avoid, live, scope, strict, mostPatterns, wishPatterns, level, roomy, usualPeriod: lengths[lengths.length >> 1] ?? 45 }
}

/** Blocks on the week. It accepts any placement, also one that breaks a rule: a draft can have conflicts after its data changed. */
export class Timetable {
  /** Per block: the index of its spot, -1 when not placed, and its room as an owner, -1 for none. */
  readonly at: Int16Array
  readonly room: Int16Array
  /** Blocks that must not move. Among equals, a clash names one that can. */
  readonly pinned: Uint8Array
  // The soft rules, counted: empty periods of classes, idle periods of teachers, neighbouring days, "avoid" periods,
  // days on which a teacher is at more than one site, periods that make the days of a class uneven, and the times that
  // a rule of the school which is only a wish is broken.
  classGaps = 0
  teacherGaps = 0
  spread = 0
  avoided = 0
  siteDays = 0
  uneven = 0
  broken = 0
  private readonly count: Uint8Array
  private readonly who: Int16Array
  private readonly onDay: number[][]
  private readonly load: Uint8Array
  private readonly gaps: Uint8Array
  private readonly spreads: Uint8Array
  private readonly moves: Uint8Array
  private readonly tilt: Uint8Array
  /** Per teacher and day 1 when it has several bell patterns, and per teacher how many such days. */
  private readonly mixed: Uint8Array
  private readonly mixedDays: Uint8Array
  private readonly hits: number[] = []
  private readonly found: number[] = []

  constructor(readonly model: Model) {
    const { owners, blocks, atoms, lessons } = model
    this.at = new Int16Array(blocks.length).fill(-1)
    this.room = new Int16Array(blocks.length).fill(-1)
    this.pinned = new Uint8Array(blocks.length)
    this.count = new Uint8Array(owners.length * atoms)
    this.who = new Int16Array(owners.length * atoms).fill(-1)
    this.onDay = Array.from({ length: owners.length * DAYS }, () => [])
    this.load = new Uint8Array(owners.length * DAYS)
    this.gaps = new Uint8Array(owners.length * DAYS)
    this.spreads = new Uint8Array(lessons.length)
    this.moves = new Uint8Array(owners.length * DAYS)
    this.tilt = new Uint8Array(owners.length * DAYS)
    this.mixed = new Uint8Array(owners.length * DAYS)
    this.mixedDays = new Uint8Array(owners.length)
    owners.forEach(({ kind }, o) => { if (kind === 'class') for (let day = 1; day < DAYS; day++) this.uneven += this.tilt[o * DAYS + day] = this.tiltOf(o, day) })
  }

  /** Periods an owner has on a day. */
  periodsOn(owner: number, day: number) { return this.load[owner * DAYS + day] }
  /** Empty periods of a class or teacher between the lessons of a day. */
  gapsOn(owner: number, day: number) { return this.gaps[owner * DAYS + day] }
  /** 1 on a day that a teacher is at more than one site. */
  movesOn(owner: number, day: number) { return this.moves[owner * DAYS + day] }

  spotOf(b: number): Spot | null { return this.at[b] < 0 ? null : this.model.blocks[b].spots[this.at[b]] }

  place(b: number, s: number, room: number) {
    const block = this.model.blocks[b]
    this.at[b] = s
    this.room[b] = room
    for (const owner of block.owners) this.occupy(owner, b, block.spots[s])
    if (room >= 0) this.occupy(room, b, block.spots[s])
    for (const owner of block.held) this.occupy(owner, b, block.spots[s])
    this.avoided += this.avoidedBy(b)
    this.broken += this.wishesBroken(b)
    this.countSpread(block.lesson)
  }

  remove(b: number) {
    const block = this.model.blocks[b]
    const spot = block.spots[this.at[b]]
    this.avoided -= this.avoidedBy(b)
    this.broken -= this.wishesBroken(b)
    this.at[b] = -1
    for (const owner of block.owners) this.release(owner, b, spot)
    if (this.room[b] >= 0) this.release(this.room[b], b, spot)
    for (const owner of block.held) this.release(owner, b, spot)
    this.room[b] = -1
    this.countSpread(block.lesson)
  }

  cost(weights: Weights) {
    return this.classGaps * weights.classGaps + (this.teacherGaps + this.siteDays) * weights.teacherGaps + this.spread * weights.spread + this.uneven * weights.even + this.avoided * weights.avoid + this.broken * weights.rules
  }

  /** Periods too many on a day of a class, or too few. */
  private tiltOf(owner: number, day: number) {
    const { level, roomy } = this.model, i = owner * DAYS + day, load = this.load[i], most = level[owner]
    return load > most ? load - most : Math.max(0, Math.min(roomy[i], most - 1) - load)
  }

  /** The times that a placed block breaks a wish: `apart`, `next`, and `together` with each other block, `only` per period. */
  private wishesBroken(b: number) {
    const { blocks, strict } = this.model, { apart, next, wish, partners, spots } = blocks[b], spot = spots[this.at[b]]
    let count = wish ? bits(spot.mask & ~wish[spot.day]) : 0
    if ((apart | next) & ~strict) this.eachRelated(b, spot, (_owner, _by, day, beside) => { count += bits((day | beside) & ~strict) })
    for (const partner of partners) if (!partner.strict && this.at[partner.b] >= 0 && !this.sameTime(partner.b, spot)) count++
    return count
  }
  private sameTime(b: number, spot: Spot) { const other = this.spotOf(b)!; return other.day === spot.day && other.start === spot.start }

  /** The other blocks on the day of a class that `apart` (as bits in `day`) or `next` (`beside`) is about. */
  private eachRelated(b: number, spot: Spot, visit: (owner: number, by: number, day: number, beside: number) => boolean | void) {
    const { blocks, scope, owners } = this.model, { apart, next, subject } = blocks[b]
    for (const owner of blocks[b].owners) {
      if (owners[owner].kind !== 'class' || !((apart | next) & scope[owner])) continue
      for (const by of this.onDay[owner * DAYS + spot.day]) {
        const other = blocks[by]
        if (by === b || other.subject === subject) continue
        const day = apart & other.apart & scope[owner], near = next & other.next & scope[owner]
        if (!day && !near) continue
        // A break in between is a pause, so lessons are next to each other only when their clock times meet.
        const { start, end } = other.spots[this.at[by]], beside = near && (end === spot.start || start === spot.end) ? near : 0
        if ((day || beside) && visit(owner, by, day, beside)) return
      }
    }
  }

  /** Each rule of the school with the times that it is broken, strict or not. Slow: to show, not to search. */
  brokenRules(): number[] {
    const { blocks, school, owners } = this.model, counts = school.rules.map(() => 0)
    blocks.forEach(({ must, wish, partners, spots, lesson, subject }, b) => {
      const spot = this.spotOf(b)
      if (!spot) return
      this.eachRelated(b, spot, (_owner, by, day, beside) => { if (by > b) school.rules.forEach((_, r) => { if ((day | beside) & (1 << r)) counts[r]++ }) })
      for (const partner of partners) if (partner.b > b && this.at[partner.b] >= 0 && !this.sameTime(partner.b, spot)) counts[partner.rule]++
      if (must || wish) school.rules.forEach((rule, r) => {
        if (rule.kind !== 'only' || !rule.subjects.includes(owners[subject].id) || (rule.classes.length && !school.lessons[lesson].classes.some(id => rule.classes.includes(id)))) return
        const count = spots.filter(({ day }) => day === spot.day).length, few = Math.min(rule.n, count)
        counts[r] += bits(spot.mask & ~(((1 << few) - 1) << (rule.edge === 'first' ? 0 : count - few)))
      })
    })
    school.rules.forEach((rule, r) => { if (rule.kind === 'patterns') owners.forEach((owner, o) => { if (owner.kind === 'teacher' && (!rule.teachers.length || rule.teachers.includes(owner.id))) counts[r] += Math.max(0, this.mixedDays[o] - rule.n) }) })
    return counts
  }

  /** The sites where a block is held in this room, as bits. */
  private sitesOf(b: number, room: number) {
    const { blocks, sites } = this.model
    const { held, site } = blocks[b]
    if (!held.length) return room < 0 ? site : sites[room]
    let all = 0
    for (const owner of held) all |= sites[owner]
    return all
  }

  /** Where a placed block is held, when the school has several sites. */
  siteNames(b: number) { const all = this.sitesOf(b, this.room[b]); return this.model.school.sites.filter((_, i) => all & (1 << i)).map(({ name }) => name).join(' + ') }

  /** Whether a block must not be moved: the user locked it, or its time is fixed. */
  stays(b: number) { return this.pinned[b] === 1 || this.model.blocks[b].fixed !== null }

  /** H4, H5, H8, and H12, and a block longer than a teacher's day (H6): what no other lesson can change. Null when open. */
  closed(b: number, s: number, room: number): Refusal | null {
    const { no, bells, owners } = this.model
    const block = this.model.blocks[b]
    const spot = block.spots[s]
    if (!spot.fits) return { rule: 'H5', owner: -1, by: -1 }
    if (block.fixed && (block.fixed.day !== spot.day || block.fixed.period !== spot.period)) return { rule: 'H8', owner: -1, by: -1 }
    const marked = (owner: number) => (no[(owner * bells + block.bell) * DAYS + spot.day] & spot.mask) !== 0
    for (const owner of block.owners) if (marked(owner)) return { rule: 'H4', owner, by: -1 }
    if (marked(block.subject)) return { rule: 'H4', owner: block.subject, by: -1 }
    if (block.must && spot.mask & ~block.must[spot.day]) return { rule: 'H12', owner: block.subject, by: -1 }
    for (const owner of block.owners) if (owners[owner].maxPerDay && block.length > owners[owner].maxPerDay) return { rule: 'H6', owner, by: -1 }
    if (room >= 0 && marked(room)) return { rule: 'H4', owner: room, by: -1 }
    for (const owner of block.held) if (marked(owner)) return { rule: 'H4', owner, by: -1 }
    return null
  }

  /**
   * H1, H2, H7, H9, H10, H11, H13, H14, H6, and H3, in this order: calls `hit` for every other block that would have to go before `b` (which
   * must not be placed itself) can have this spot and room. Taking them all away makes the place free. `hit` may be
   * called twice for a block, and stops the search by returning true.
   */
  clashes(b: number, s: number, room: number, hit: (rule: Rule, owner: number, by: number) => boolean | void) {
    const { blocks, lessons, owners, atoms } = this.model
    const block = blocks[b]
    const spot = block.spots[s]
    const hits = this.hits
    hits.length = 0

    for (const owner of block.owners) {
      const rule = owners[owner].kind === 'class' ? 'H1' : 'H2'
      for (const by of this.occupants(owner, spot)) { hits.push(by); if (hit(rule, owner, by)) return }
    }

    const lesson = lessons[block.lesson]
    if (lesson.oncePerDay) for (let other = lesson.first; other < lesson.first + lesson.count; other++) {
      if (other !== b && this.at[other] >= 0 && blocks[other].spots[this.at[other]].day === spot.day) { hits.push(other); if (hit('H7', -1, other)) return }
    }

    if (this.model.school.travel && this.model.school.sites.length > 1) {
      const here = this.sitesOf(b, room)
      for (const owner of block.owners) if (owners[owner].kind === 'teacher') for (const by of this.onDay[owner * DAYS + spot.day]) {
        if (hits.includes(by)) continue
        const there = this.sitesOf(by, this.room[by]), all = here | there, other = blocks[by].spots[this.at[by]]
        const between = other.start < spot.start ? spot.start - other.end : other.start - spot.end
        if (here && there && all & (all - 1) && between < this.model.school.travel) { hits.push(by); if (hit('H9', owner, by)) return }
      }
    }

    if ((block.apart | block.next) & this.model.strict) {
      const { strict } = this.model
      let stopped = false
      this.eachRelated(b, spot, (owner, by, day, beside) => {
        if (!((day | beside) & strict) || hits.includes(by)) return
        hits.push(by)
        return stopped = (day & strict && hit('H10', owner, by) === true) || (beside & strict && hit('H11', owner, by) === true) || false
      })
      if (stopped) return
    }
    for (const { b: by, strict } of block.partners) if (strict && this.at[by] >= 0 && !hits.includes(by) && !this.sameTime(by, spot)) { hits.push(by); if (hit('H13', -1, by)) return }

    for (const owner of block.owners) {
      const most = this.model.mostPatterns[owner]
      if (most === 7) continue
      const i = owner * DAYS + spot.day
      if (this.mixedDays[owner] - this.mixed[i] < most) continue
      for (const by of this.onDay[i]) if (blocks[by].bell !== block.bell && !hits.includes(by)) { hits.push(by); if (hit('H14', owner, by)) return }
    }

    for (const owner of block.owners) {
      const most = owners[owner].maxPerDay
      if (!most) continue
      let over = this.load[owner * DAYS + spot.day] + block.length - most
      if (over <= 0) continue
      const list = this.onDay[owner * DAYS + spot.day]
      for (const by of list) if (hits.includes(by)) over -= blocks[by].length
      for (const pinned of [0, 1]) for (const by of list) if (over > 0 && this.pinned[by] === pinned && !hits.includes(by)) { over -= blocks[by].length; hits.push(by); if (hit('H6', owner, by)) return }
    }

    if (room >= 0) this.roomClashes(spot, room, hit)
    else for (const owner of block.held) if (this.roomClashes(spot, owner, hit)) return
  }

  /** H3 for one room, after `hits` has the blocks that have to go anyway. True when `hit` stopped the search. */
  private roomClashes(spot: Spot, room: number, hit: (rule: Rule, owner: number, by: number) => boolean | void): boolean {
    const { blocks, owners, atoms } = this.model
    const { hits } = this
    const { capacity } = owners[room]
    if (capacity === 1) {
      for (const by of this.occupants(room, spot)) if (hit('H3', room, by)) return true
      return false
    }
    for (const atom of spot.atoms) {
      let over = this.count[room * atoms + atom] + 1 - capacity
      if (over <= 0) continue
      const here = this.onDay[room * DAYS + spot.day].filter(by => blocks[by].spots[this.at[by]].atoms.includes(atom))
      for (const by of here) if (hits.includes(by)) over--
      for (const pinned of [0, 1]) for (const by of here) if (over > 0 && this.pinned[by] === pinned && !hits.includes(by)) { over--; hits.push(by); if (hit('H3', room, by)) return true }
    }
    return false
  }

  /** The first reason why a block that is not placed cannot be here, or null when it can. */
  refusal(b: number, s: number, room: number): Refusal | null {
    let first = this.closed(b, s, room)
    if (!first) this.clashes(b, s, room, (rule, owner, by) => { first = { rule, owner, by }; return true })
    return first
  }

  /** The blocks that have the owner during the spot. The list is reused by the next call. */
  private occupants(owner: number, spot: Spot): number[] {
    const base = owner * this.model.atoms
    const found = this.found
    found.length = 0
    let last = -1
    for (const atom of spot.atoms) {
      const n = this.count[base + atom]
      // Two blocks at once are rare (a conflict in a draft), and only then the day's list is needed.
      if (n > 1) return this.onDay[owner * DAYS + spot.day].filter(by => this.model.blocks[by].spots[this.at[by]].atoms.some(other => spot.atoms.includes(other)))
      if (n === 0 || this.who[base + atom] === last) continue
      last = this.who[base + atom]
      found.push(last)
    }
    return found
  }

  private occupy(owner: number, b: number, spot: Spot) {
    const base = owner * this.model.atoms
    for (const atom of spot.atoms) { this.count[base + atom]++; this.who[base + atom] = b }
    this.onDay[owner * DAYS + spot.day].push(b)
    this.load[owner * DAYS + spot.day] += this.model.blocks[b].length
    this.countGaps(owner, spot.day)
  }

  private release(owner: number, b: number, spot: Spot) {
    const { blocks, atoms } = this.model
    const list = this.onDay[owner * DAYS + spot.day]
    list[list.indexOf(b)] = list[list.length - 1]
    list.pop()
    for (const atom of spot.atoms) {
      const i = owner * atoms + atom
      this.count[i]--
      if (this.who[i] === b) this.who[i] = this.count[i] ? list.find(by => blocks[by].spots[this.at[by]].atoms.includes(atom))! : -1
    }
    this.load[owner * DAYS + spot.day] -= blocks[b].length
    this.countGaps(owner, spot.day)
  }

  private avoidedBy(b: number) {
    const { avoid, bells } = this.model
    const block = this.model.blocks[b]
    const { day, mask } = block.spots[this.at[b]]
    const marks = (owner: number) => avoid[(owner * bells + block.bell) * DAYS + day]
    let marked = marks(block.subject) | (this.room[b] >= 0 ? marks(this.room[b]) : 0)
    for (const owner of block.held) marked |= marks(owner)
    for (const owner of block.owners) marked |= marks(owner)
    return bits(marked & mask)
  }

  private countGaps(owner: number, day: number) {
    const { owners, blocks, no, bells, live, atoms, usualPeriod } = this.model
    const { kind } = owners[owner]
    if (kind !== 'class' && kind !== 'teacher') return
    const list = this.onDay[owner * DAYS + day]
    let gaps = 0
    if (kind === 'class') {
      // Free periods belong at the end of the day, so an empty first period counts too; one marked "no" does not.
      let used = 0
      for (const b of list) used |= blocks[b].spots[this.at[b]].mask
      if (used) gaps = bits(((1 << (31 - Math.clz32(used))) - 1) & ~used & ~no[(owner * bells + blocks[list[0]].bell) * DAYS + day])
    } else if (list.length > 1) {
      let from = atoms, to = 0, taught = 0
      for (const b of list) { const spot = blocks[b].spots[this.at[b]]; from = Math.min(from, spot.from); to = Math.max(to, spot.to); taught += spot.minutes }
      const base = owner * (atoms + 1)
      gaps = Math.max(0, Math.round((live[base + to] - live[base + from] - taught) / usualPeriod))
    }
    const i = owner * DAYS + day
    if (kind === 'class') {
      const tilt = this.tiltOf(owner, day)
      this.uneven += tilt - this.tilt[i]
      this.tilt[i] = tilt
    } else if (bells > 1) {
      const mixed = list.some(b => blocks[b].bell !== blocks[list[0]].bell) ? 1 : 0, wish = this.model.wishPatterns[owner], days = this.mixedDays[owner]
      this.mixedDays[owner] += mixed - this.mixed[i]
      this.broken += Math.max(0, this.mixedDays[owner] - wish) - Math.max(0, days - wish)
      this.mixed[i] = mixed
    }
    if (kind === 'teacher' && this.model.school.sites.length > 1) {
      let all = 0
      for (const b of list) all |= this.sitesOf(b, this.room[b])
      const moves = all & (all - 1) ? 1 : 0
      this.siteDays += moves - this.moves[i]
      this.moves[i] = moves
    }
    this[kind === 'class' ? 'classGaps' : 'teacherGaps'] += gaps - this.gaps[i]
    this.gaps[i] = gaps
  }

  private countSpread(l: number) {
    const { first, count, leastAdjacent } = this.model.lessons[l]
    if (count < 2) return
    let days = 0
    for (let b = first; b < first + count; b++) if (this.at[b] >= 0) days |= 1 << (this.model.blocks[b].spots[this.at[b]].day - 1)
    const spread = Math.max(0, adjacent(days) - leastAdjacent)
    this.spread += spread - this.spreads[l]
    this.spreads[l] = spread
  }
}

/** The spot and room of a stored placement, or null when it counts as not placed: its lesson, block, or period is gone. */
export function locate(model: Model, { lesson, block, length, day, period, room }: Placement): { b: number; s: number; room: number } | null {
  const info = model.lessons[model.lessonAt.get(lesson) ?? -1]
  if (!info || block < 0 || block >= info.count) return null
  const b = info.first + block
  const { spots, rooms, length: wanted } = model.blocks[b]
  const s = spots.findIndex(spot => spot.day === day && spot.period === period)
  const chosen = info.choosesRoom ? rooms.find(owner => model.owners[owner].id === room) : rooms[0]
  return length !== wanted || s < 0 || chosen === undefined ? null : { b, s, room: chosen }
}

/** A timetable with the placements that still point to something; a block named twice keeps its first place. */
export function open(model: Model, placements: Placement[]): Timetable {
  const timetable = new Timetable(model)
  for (const placement of placements) {
    const place = locate(model, placement)
    if (!place || timetable.at[place.b] >= 0) continue
    timetable.place(place.b, place.s, place.room)
    if (placement.locked) timetable.pinned[place.b] = 1
  }
  return timetable
}

export function placementsOf(timetable: Timetable): Placement[] {
  const { blocks, lessons, owners } = timetable.model
  return blocks.flatMap((block, b) => {
    const spot = timetable.spotOf(b)
    const lesson = lessons[block.lesson]
    return spot ? [{ lesson: lesson.id, block: block.index, length: block.length, day: spot.day, period: spot.period, room: lesson.choosesRoom ? owners[timetable.room[b]].id : null, locked: timetable.pinned[b] === 1 }] : []
  })
}

export type Conflict = Refusal & { block: number }
/** Every conflict of a timetable once: two lessons that clash are one conflict, not two. */
export function conflicts(timetable: Timetable): Conflict[] {
  const found = new Map<string, Conflict>()
  timetable.model.blocks.forEach((block, b) => {
    const spot = timetable.spotOf(b)
    if (!spot) return
    const s = timetable.at[b], room = timetable.room[b]
    const add = ({ rule, owner, by }: Refusal) => {
      const about = by < 0 ? b : ['H1', 'H2', 'H9', 'H10', 'H11', 'H13'].includes(rule) ? `${Math.min(b, by)} ${Math.max(b, by)}` : rule === 'H7' ? `${block.lesson} ${spot.day}` : rule === 'H14' ? '' : spot.day
      const key = `${rule} ${owner} ${about}`
      if (!found.has(key)) found.set(key, { block: b, rule, owner, by })
    }
    timetable.remove(b)
    const closed = timetable.closed(b, s, room)
    if (closed) add(closed)
    timetable.clashes(b, s, room, (rule, owner, by) => { add({ rule, owner, by }) })
    timetable.place(b, s, room)
  })
  return [...found.values()]
}

export type Reason = { rule: Rule; owner: number; places: number }
export type Why = {
  /** Places in the week where the block fits by length; `free` of them are open now, and each other one has one reason. */
  places: number; free: number; reasons: Reason[]
  /** Places that open up when one other lesson moves. */
  moves: { spot: number; room: number; by: number }[]
}
/** Why a block that is not placed has no place. */
export function why(timetable: Timetable, b: number): Why {
  const { spots, rooms } = timetable.model.blocks[b]
  const reasons = new Map<string, Reason>()
  const result: Why = { places: 0, free: 0, reasons: [], moves: [] }
  spots.forEach((spot, s) => {
    if (!spot.fits) return
    result.places++
    // A reason that is not about the room comes first and is the same for each room.
    const refusals = rooms.map(room => timetable.refusal(b, s, room))
    if (refusals.includes(null)) { result.free++; return }
    const { rule, owner } = refusals[0]!
    const key = `${rule} ${owner}`
    const reason = reasons.get(key) ?? { rule, owner, places: 0 }
    reason.places++
    reasons.set(key, reason)
    for (const room of rooms) {
      if (timetable.closed(b, s, room)) continue
      const blockers = new Set<number>()
      timetable.clashes(b, s, room, (_rule, _owner, by) => { blockers.add(by) })
      const [by] = blockers
      if (blockers.size === 1 && !timetable.stays(by)) { result.moves.push({ spot: s, room, by }); break }
    }
  })
  result.reasons = [...reasons.values()].sort((a, b) => b.places - a.places)
  return result
}

// Texts of SPEC 8 and 9.

export const DAY_NAMES = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad']

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}.${String(minutes % 60).padStart(2, '0')}`
const names = (model: Model, b: number, kind: OwnerKind) => model.blocks[b].owners.filter(owner => model.owners[owner].kind === kind).map(owner => model.owners[owner].name).join(' + ')
export const subjectName = (model: Model, b: number) => model.owners[model.blocks[b].subject].name
export const className = (model: Model, b: number) => names(model, b, 'class')
/** The rooms a placed block is held in. */
export const roomsOf = ({ model, room }: Timetable, b: number) => [...model.blocks[b].held, ...(room[b] >= 0 ? [room[b]] : [])].map(owner => model.owners[owner])

/** Says why `block` cannot have this spot; blocks named in it must be placed. */
export function refusalText(timetable: Timetable, block: number, { rule, owner, by }: Refusal, spot: Spot): string {
  const { model } = timetable
  const name = owner < 0 ? '' : model.owners[owner].name
  switch (rule) {
    case 'H1': return `${name} sudah ada ${subjectName(model, by)}.`
    case 'H2': return `${name} sudah mengajar ${className(model, by)} pukul ${clock(timetable.spotOf(by)!.start)}.`
    case 'H3': return `Ruang ${name} sudah dipakai ${className(model, by)}.`
    case 'H4': return `${name} tidak bisa pada jam ini.`
    case 'H5': return `Tidak cukup ${model.blocks[block].length} jam berurutan.`
    case 'H6': return `${name} sudah ${timetable.periodsOn(owner, spot.day)} jam pada hari ini.`
    case 'H7': return `${subjectName(model, by)} sudah ada pada hari ini.`
    case 'H8': { const { fixed } = model.blocks[block]; return `${subjectName(model, block)} sudah ditetapkan ${DAY_NAMES[fixed!.day]} jam ${fixed!.period}.` }
    case 'H9': {
      const other = timetable.spotOf(by)!
      const when = other.start < spot.start ? `sampai pukul ${clock(other.end)}` : `mulai pukul ${clock(other.start)}`
      return `${name} mengajar di ${timetable.siteNames(by)} ${when}, perlu ${model.school.travel} menit untuk pindah.`
    }
    case 'H10': return `${subjectName(model, block)} tidak boleh sehari dengan ${subjectName(model, by)} di ${name}.`
    case 'H11': return `${subjectName(model, block)} tidak boleh berurutan dengan ${subjectName(model, by)} di ${name}.`
    case 'H12': return `${name} tidak boleh di jam ini menurut aturan.`
    case 'H13': { const { day, period } = timetable.spotOf(by)!; return `Harus bersamaan dengan ${className(model, by)}, yang ada di ${DAY_NAMES[day]} jam ${period}.` }
    case 'H14': return model.mostPatterns[owner] ? `${name} sudah ${model.mostPatterns[owner]} hari mengajar di lebih dari satu pola jam.` : `${name} tidak boleh mengajar di lebih dari satu pola jam sehari.`
  }
}

/** "Matematika 7A (2 jam): dari 40 tempat, 22 karena Pak Ahmad sudah mengajar, 18 karena 7A sudah terisi." */
export function whyText(model: Model, block: number, { places, free, reasons }: Why): string {
  const { length, lesson } = model.blocks[block]
  const about = `${subjectName(model, block)} ${className(model, block)} (${length} jam): `
  if (!places) return `${about}tidak ada hari dengan ${length} jam berurutan.`
  const text = ({ rule, owner }: Reason) => {
    const { kind, name } = model.owners[owner] ?? { kind: 'subject', name: model.owners[model.blocks[model.lessons[lesson].first].subject].name }
    switch (rule) {
      case 'H1': return `${name} sudah terisi`
      case 'H2': return `${name} sudah mengajar`
      case 'H3': return `ruang ${name} sudah dipakai`
      case 'H4': return kind === 'room' ? `ruang ${name} tidak bisa` : `${name} tidak bisa`
      case 'H6': { const { maxPerDay } = model.owners[owner]; return length > maxPerDay ? `${name} paling banyak ${maxPerDay} jam sehari` : `${name} sudah penuh pada hari itu` }
      case 'H8': return 'waktunya sudah ditetapkan'
      case 'H9': return `${name} perlu waktu pindah lokasi`
      case 'H10': return `aturan hari di ${name}`
      case 'H11': return `aturan berurutan di ${name}`
      case 'H12': return 'aturan jam mapel'
      case 'H13': return 'harus bersamaan dengan kelas lain'
      case 'H14': return `${name} sudah terlalu banyak hari di dua pola jam`
      default: return `${name} sudah ada pada hari itu`
    }
  }
  const parts = reasons.map(reason => `${reason.places} karena ${text(reason)}`)
  if (free) parts.unshift(`${free} masih kosong`)
  return `${about}dari ${places} tempat, ${parts.join(', ')}.`
}

/** "Bisa di Senin jam 3 kalau Fisika 8B dipindah.", or '' when no single other lesson is all that is in the way. */
export function moveText(model: Model, block: number, { moves }: Why): string {
  const move = moves.find(({ by }) => model.blocks[by].lesson !== model.blocks[block].lesson)
  if (!move) return ''
  const { day, period } = model.blocks[block].spots[move.spot]
  return `Bisa di ${DAY_NAMES[day]} jam ${period} kalau ${subjectName(model, move.by)} ${className(model, move.by)} dipindah.`
}
