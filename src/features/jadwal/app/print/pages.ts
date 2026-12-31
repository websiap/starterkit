// What goes on each sheet of paper (SPEC 12). Pure; sizes are in millimetres.
import { blocksOf } from '../../board'
import type { FullBell, FullClass, State } from '../../contract'
import { openDays, periodsOf } from '../../data'
import type { Timetable } from '../../rules'

export type Kind = 'class' | 'teacher' | 'room'
/** Who has lessons in this timetable: a page of the others would be empty. */
export const withLessons = (state: State, timetable: Timetable, kind: Kind): { id: number; name: string }[] =>
  ({ class: state.classes, teacher: state.teachers, room: state.rooms })[kind].filter(({ id }) => blocksOf(timetable, kind, id).length)

/** The week of one class, teacher, or room by the clock, from the first lesson period to the last of the patterns in use. */
export function weekOf(state: State, timetable: Timetable, kind: Kind, id: number) {
  const own = blocksOf(timetable, kind, id), used = [...new Set(own.map(({ b }) => timetable.model.blocks[b]!.bell))].map(index => state.bells[index]!)
  const days = openDays(state).filter(day => used.some(bell => periodsOf(bell, day).length)), periods = used.flatMap(bell => days.flatMap(day => periodsOf(bell, day)))
  return { own, days, bell: used.length === 1 ? used[0]! : null, from: Math.min(...periods.map(({ start }) => start)), to: Math.max(...periods.map(({ end }) => end)) }
}

// The large table on A4 lying down. A period is at least so wide, and a class so high, that two lines of code fit.
export const WIDE = { width: 277, height: 189, name: 17, row: 7.4, head: 9.5, top: 27, period: 8.6, most: 15 }
export type Section = { bell: FullBell; classes: FullClass[] }
export type Page = { days: number[]; period: number; sections: Section[] }
/** All classes: days next to each other as far as they fit on a page, and as many classes below each other. */
export function tablePages(state: State, timetable: Timetable): Page[] {
  const shown = new Set(withLessons(state, timetable, 'class').map(({ id }) => id)), groups = state.bells.map((bell): Section => ({ bell, classes: state.classes.filter(item => item.bell === bell.id && shown.has(item.id)) })).filter(({ classes }) => classes.length)
  const count = (day: number) => Math.max(0, ...groups.map(({ bell }) => periodsOf(bell, day).length)), room = WIDE.width - WIDE.name, days = openDays(state).filter(count)
  const parts: number[][] = []
  // The days are shared evenly: 3 and 3, not 5 and 1.
  const total = days.reduce((n, day) => n + count(day), 0), needed = Math.ceil(total * WIDE.period / room), target = total / Math.max(1, needed)
  for (const day of days) {
    const last = parts.at(-1), now = last?.reduce((n, day) => n + count(day), 0) ?? 0
    if (last && (now + count(day)) * WIDE.period <= room && now + count(day) / 2 <= target) last.push(day); else parts.push([day])
  }
  const stacks: Section[][] = [[]]
  let left = WIDE.height - WIDE.top
  for (const { bell, classes } of groups) for (let from = 0; from < classes.length;) {
    let fit = Math.floor((left - WIDE.head) / WIDE.row)
    if (fit < 1) { stacks.push([]); left = WIDE.height - WIDE.top; fit = Math.floor((left - WIDE.head) / WIDE.row) }
    const taken = classes.slice(from, from + fit)
    stacks.at(-1)!.push({ bell, classes: taken })
    left -= WIDE.head + taken.length * WIDE.row
    from += taken.length
  }
  return stacks.flatMap(sections => (sections.length ? parts.map(days => ({ days, sections, period: Math.min(WIDE.most, room / Math.max(1, ...sections.map(({ bell }) => days.reduce((n, day) => n + periodsOf(bell, day).length, 0)))) })) : []))
}
