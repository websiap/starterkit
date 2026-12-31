// Two timetables side by side (SPEC 11): the lessons that are at another time, in another room, or with another teacher.
// Pure. Each side has its own data, because a published timetable keeps the data of its day.
import type { State } from './contract'
import { DAY_NAMES, roomsOf, type Timetable } from './rules'

export type Side = { state: State; timetable: Timetable }
export type Difference = { lesson: number; name: string; classes: number[]; a: string; b: string }
/** A block without a place has the order Infinity, and its length as `time`. */
type Place = { order: number; time: string; rooms: string }

function read({ state, timetable }: Side) {
  const names = <T extends { id: number; name: string }>(list: T[]) => new Map(list.map(({ id, name }) => [id, name]))
  const teachers = names(state.teachers), classes = names(state.classes), subjects = names(state.subjects), { model } = timetable
  return new Map(state.lessons.map((lesson, l) => {
    const { first, count } = model.lessons[l]!, places = Array.from({ length: count }, (_, i): Place => {
      const spot = timetable.spotOf(first + i), { length } = model.blocks[first + i]!
      if (!spot) return { order: Infinity, time: `${length}`, rooms: '' }
      return { order: spot.day * 1440 + spot.start, time: `${DAY_NAMES[spot.day]} jam ${spot.period}${length > 1 ? `–${spot.period + length - 1}` : ''}`, rooms: roomsOf(timetable, first + i).map(({ name }) => name).join(' + ') }
    })
    return [lesson.id, { name: `${subjects.get(lesson.subject)} ${lesson.classes.map(id => classes.get(id)).join(' + ')}`, classes: lesson.classes, teachers: lesson.teachers.map(id => teachers.get(id)).join(' + ') || 'tanpa guru', places }] as const
  }))
}

/** The places of `all` that `others` does not have. Blocks of the same length are alike, so it does not matter which is where. */
function besides(all: Place[], others: Place[]) {
  const left = others.map(({ time, rooms }) => `${time}|${rooms}`)
  return all.filter(({ time, rooms }) => { const at = left.indexOf(`${time}|${rooms}`); if (at >= 0) left.splice(at, 1); return at < 0 })
}

/** The lessons that differ. Lessons are the same when they have the same record, also when their name changed since. */
export function differences(a: Side, b: Side): Difference[] {
  const left = read(a), right = read(b)
  return [...new Set([...left.keys(), ...right.keys()])].flatMap(lesson => {
    const one = left.get(lesson), two = right.get(lesson), { name, classes } = (one ?? two)!
    if (!one || !two) return [{ lesson, name, classes, a: one ? text(one.places) : 'tidak ada', b: two ? text(two.places) : 'tidak ada' }]
    const onlyA = besides(one.places, two.places), onlyB = besides(two.places, one.places), teachers = one.teachers !== two.teachers
    if (!onlyA.length && !onlyB.length && !teachers) return []
    // The room is worth saying only when that is what changed.
    const rooms = onlyA.some(place => onlyB.some(({ time }) => time === place.time))
    const say = (places: Place[], teacher: string) => [teachers && teacher, places.length > 0 && text(places, rooms)].filter(Boolean).join(': ')
    return [{ lesson, name, classes, a: say(onlyA, one.teachers), b: say(onlyB, two.teachers) }]
  })
}
function text(places: Place[], rooms = false) {
  const placed = places.filter(({ order }) => order < Infinity).sort((a, b) => a.order - b.order), left = places.length - placed.length
  return [...placed.map(place => place.time + (rooms ? ` (${place.rooms || 'tanpa ruang'})` : '')), ...(left ? [`${left} pertemuan belum mendapat tempat`] : [])].join(', ')
}
