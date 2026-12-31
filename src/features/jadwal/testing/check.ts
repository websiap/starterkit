// The hard rules of SPEC 8 and 13 written a second time, slowly and only for tests: two lessons at a time, by clock time,
// without anything from rules.ts but its types. A mistake in rules.ts then shows as a difference.
import type { OwnerKind, Placement, School } from '../rules'

/** The rules that a list of placements breaks, as "H2 teacher 4". */
export function broken(school: School, placements: Placement[]): string[] {
  const found = new Set<string>()
  const items = placements.map(placement => {
    const lesson = school.lessons.find(({ id }) => id === placement.lesson)!
    const own = lesson.classes.map(id => school.classes.find(item => item.id === id)!)
    const entries = school.bells.find(({ id }) => id === own[0].bell)!.days[placement.day] ?? []
    const periods = entries.filter(({ kind }) => kind === 'lesson').slice(placement.period - 1, placement.period - 1 + placement.length)
    const home = own.length === 1 && !lesson.rooms.length ? own[0].room : null
    const rooms = lesson.allRooms ? lesson.rooms : [placement.room ?? home].filter(id => id !== null)
    const sites = new Set(rooms.length ? rooms.map(id => school.rooms.find(item => item.id === id)!.site) : [own[0].site])
    const time = lesson.fixed[placement.block]
    if (time && (time.day !== placement.day || time.period !== placement.period)) found.add(`H8 lesson ${lesson.id}`)
    const between = entries.filter(({ kind, start, end }) => kind === 'other' && start >= periods[0].start && end <= periods[periods.length - 1].end)
    if (periods.length < placement.length || (between.length && !lesson.acrossBreak)) found.add(`H5 lesson ${lesson.id}`)
    const owners: [OwnerKind, number][] = [...lesson.classes.map((id): [OwnerKind, number] => ['class', id]), ...lesson.teachers.map((id): [OwnerKind, number] => ['teacher', id]), ['subject', lesson.subject], ...rooms.map((id): [OwnerKind, number] => ['room', id])]
    for (const [kind, id] of owners) for (const time of school.times) if (time.kind === kind && time.id === id) for (const mark of time.marks) {
      if (mark.mark === 'no' && mark.day === placement.day && periods.some(({ start, end }) => start < mark.end && mark.start < end)) found.add(`H4 ${kind} ${id}`)
    }
    return { placement, lesson, periods, rooms, sites }
  })
  const meet = (a: typeof items[number], b: typeof items[number]) => a.placement.day === b.placement.day && a.periods.some(x => b.periods.some(y => x.start < y.end && y.start < x.end))
  items.forEach((a, i) => {
    for (const b of items.slice(i + 1)) {
      if (a.placement.day !== b.placement.day) continue
      if (a.lesson === b.lesson) {
        const bell = school.bells.find(({ id }) => id === school.classes.find(item => item.id === a.lesson.classes[0])!.bell)!
        if (a.lesson.blocks.length <= Object.values(bell.days).filter(entries => entries.some(({ kind }) => kind === 'lesson')).length) found.add(`H7 lesson ${a.lesson.id}`)
      }
      if (school.sites.length > 1 && !meet(a, b) && new Set([...a.sites, ...b.sites]).size > 1) {
        const [first, second] = a.periods[0].start < b.periods[0].start ? [a, b] : [b, a]
        const between = second.periods[0].start - first.periods[first.periods.length - 1].end
        if (between < school.travel) for (const id of a.lesson.teachers) if (b.lesson.teachers.includes(id)) found.add(`H9 teacher ${id}`)
      }
      // The rules of the school between two lessons of one class.
      for (const rule of school.rules) {
        if (!rule.strict || !rule.subjects.includes(a.lesson.subject) || !rule.subjects.includes(b.lesson.subject) || a.lesson.subject === b.lesson.subject) continue
        const beside = a.periods.at(-1)!.end === b.periods[0].start || b.periods.at(-1)!.end === a.periods[0].start
        for (const id of a.lesson.classes) if (b.lesson.classes.includes(id) && (!rule.classes.length || rule.classes.includes(id))) {
          if (rule.kind === 'apart') found.add(`H10 class ${id}`)
          if (rule.kind === 'next' && beside) found.add(`H11 class ${id}`)
        }
      }
      if (!meet(a, b)) continue
      for (const id of a.lesson.classes) if (b.lesson.classes.includes(id)) found.add(`H1 class ${id}`)
      for (const id of a.lesson.teachers) if (b.lesson.teachers.includes(id)) found.add(`H2 teacher ${id}`)
    }
    // Lessons at once in a room are the most when one of them starts.
    for (const room of a.rooms) for (const { start } of a.periods) {
      const here = items.filter(b => b.rooms.includes(room) && b.placement.day === a.placement.day && b.periods.some(y => y.start <= start && start < y.end))
      if (here.length > school.rooms.find(({ id }) => id === room)!.capacity) found.add(`H3 room ${room}`)
    }
  })
  for (const rule of school.rules) {
    if (!rule.strict) continue
    const own = items.filter(({ lesson }) => rule.subjects.includes(lesson.subject) && (!rule.classes.length || lesson.classes.some(id => rule.classes.includes(id))))
    if (rule.kind === 'only') for (const { lesson, placement } of own) {
      const bell = school.bells.find(({ id }) => id === school.classes.find(item => item.id === lesson.classes[0])!.bell)!, count = bell.days[placement.day].filter(({ kind }) => kind === 'lesson').length
      if (rule.edge === 'first' ? placement.period + placement.length - 1 > rule.n : placement.period <= count - rule.n) found.add(`H12 lesson ${lesson.id}`)
    }
    // Only the first lesson of a subject in a class counts.
    if (rule.kind === 'together') for (const a of own) for (const b of own) {
      const first = ({ lesson }: typeof a) => lesson.classes.every(id => school.lessons.find(item => item.subject === lesson.subject && item.classes.includes(id))!.id === lesson.id)
      if (a.lesson.id >= b.lesson.id || a.lesson.subject !== b.lesson.subject || a.placement.block !== b.placement.block || a.placement.length !== b.placement.length || !first(a) || !first(b)) continue
      if (a.placement.day !== b.placement.day || a.periods[0].start !== b.periods[0].start) found.add(`H13 lesson ${a.lesson.id}`)
    }
    if (rule.kind === 'patterns') for (const { id } of school.teachers) if (!rule.teachers.length || rule.teachers.includes(id)) {
      const mixed = [1, 2, 3, 4, 5, 6, 7].filter(day => new Set(items.filter(({ lesson, placement }) => placement.day === day && lesson.teachers.includes(id)).map(({ lesson }) => school.classes.find(item => item.id === lesson.classes[0])!.bell)).size > 1)
      if (mixed.length > rule.n) found.add(`H14 teacher ${id}`)
    }
  }
  for (const { id, maxPerDay } of school.teachers) if (maxPerDay) for (let day = 1; day <= 7; day++) {
    const total = placements.filter(placement => placement.day === day && school.lessons.find(lesson => lesson.id === placement.lesson)!.teachers.includes(id)).reduce((sum, { length }) => sum + length, 0)
    if (total > maxPerDay) found.add(`H6 teacher ${id}`)
  }
  return [...found].sort()
}
