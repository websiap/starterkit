// What the board does with a timetable (SPEC 10): the places a block can go to, swapping, and the teachers' week. Pure;
// every rule comes from rules.ts. The functions try things on the timetable they get and leave it as it was.
import { DAY_NAMES, className, open, placementsOf, refusalText, subjectName, type OwnerKind, type Placement, type Refusal, type Timetable } from './rules'
import type { State } from './contract'
import { loadOf, sum } from './data'

type Put = { b: number; s: number; room: number }
/** One start of a block. `free` and `swap` can be done at once; `no` says why not, and who may be taken out for it. */
export type Place = {
  s: number; kind: 'free' | 'swap' | 'no'; text: string
  /** Where every block goes that this moves. */
  puts: Put[]
  /** For `no`: the blocks in the way, when taking them out is all it needs. */
  out: number[]
}

export const blockName = ({ model }: Timetable, b: number) => `${subjectName(model, b)} ${className(model, b)}`
export const spotText = ({ model }: Timetable, b: number, s: number) => { const { day, period } = model.blocks[b]!.spots[s]!; return `${DAY_NAMES[day]} jam ${period}` }

/** A block with a fixed time that stands there, or that is locked, does not move. */
export function held(timetable: Timetable, b: number): 'locked' | 'fixed' | null {
  if (timetable.at[b]! >= 0 && timetable.pinned[b]) return 'locked'
  const { fixed } = timetable.model.blocks[b]!, spot = timetable.spotOf(b)
  return fixed && spot && spot.day === fixed.day && spot.period === fixed.period ? 'fixed' : null
}

/** Every place for a block that may move, besides the one it has. */
export function placesFor(timetable: Timetable, b: number): Place[] {
  const { model } = timetable, block = model.blocks[b]!, old = timetable.at[b]!, room = timetable.room[b]!
  if (held(timetable, b)) return []
  if (old >= 0) timetable.remove(b)
  // The room it has goes first, so a move changes the room only when it must.
  const rooms = [...block.rooms].sort((x, y) => Number(y === room) - Number(x === room))
  const places = block.spots.flatMap((_, s) => (s === old ? [] : [placeAt(timetable, b, s, rooms, old)]))
  if (old >= 0) timetable.place(b, old, room)
  return places
}

function placeAt(timetable: Timetable, b: number, s: number, rooms: number[], old: number): Place {
  const { model } = timetable, spot = model.blocks[b]!.spots[s]!
  let first: Refusal | null = null, out: number[] | null = null
  const ways: { room: number; by: number[] }[] = []
  for (const room of rooms) {
    const refusal = timetable.refusal(b, s, room)
    if (!refusal) {
      const named = model.lessons[model.blocks[b]!.lesson]!.choosesRoom && rooms.length > 1
      return { s, kind: 'free', text: named ? `Bisa di sini, ruang ${model.owners[room]!.name}.` : 'Bisa di sini.', puts: [{ b, s, room }], out: [] }
    }
    first ??= refusal
    if (timetable.closed(b, s, room)) continue
    const by = new Set<number>()
    timetable.clashes(b, s, room, (_rule, _owner, other) => { by.add(other) })
    if (![...by].some(other => timetable.stays(other))) ways.push({ room, by: [...by] })
  }
  const group = along(timetable, b, s, rooms)
  if (group) return { s, kind: 'swap', text: `Pindah bersama ${group.slice(1).map(put => className(model, put.b)).join(', ')}.`, puts: group, out: [] }
  ways.sort((x, y) => x.by.length - y.by.length)
  if (old >= 0) for (const { room, by } of ways) {
    if (by.length > 1) break
    const other = swap(timetable, { b, s, room }, by[0]!, old)
    if (other) return { s, kind: 'swap', text: `Tukar tempat dengan ${blockName(timetable, by[0]!)}.`, puts: [{ b, s, room }, other], out: [] }
  }
  const best = ways[0]
  if (best) out = best.by
  return { s, kind: 'no', text: refusalText(timetable, b, first!, spot), puts: best ? [{ b, s, room: best.room }] : [], out: out ?? [] }
}

/** Moves a block and those that must be at the same time together, when all of them then fit. The block itself comes first. */
function along(timetable: Timetable, b: number, s: number, rooms: number[]): Put[] | null {
  const { blocks } = timetable.model, spot = blocks[b]!.spots[s]!
  const group = blocks[b]!.partners.filter(({ b: other, strict }) => strict && timetable.at[other]! >= 0).map(({ b: other }) => ({ b: other, s: timetable.at[other]!, room: timetable.room[other]! }))
  if (!group.length || group.some(({ b: other }) => held(timetable, other))) return null
  for (const { b: other } of group) timetable.remove(other)
  const puts: Put[] = []
  for (const [own, starts, choices] of [[b, [s], rooms], ...group.map(({ b: other, room }) => [other, blocks[other]!.spots.flatMap(({ day, start }, i) => (day === spot.day && start === spot.start ? [i] : [])), [room, ...blocks[other]!.rooms.filter(owner => owner !== room)]])] as [number, number[], number[]][]) {
    const put = starts.flatMap(i => choices.filter(room => !timetable.refusal(own, i, room)).map(room => ({ b: own, s: i, room })))[0]
    if (!put) break
    timetable.place(put.b, put.s, put.room)
    puts.push(put)
  }
  for (const put of puts) timetable.remove(put.b)
  for (const { b: other, s: was, room } of group) timetable.place(other, was, room)
  return puts.length === group.length + 1 ? puts : null
}

/** Where `by` goes when `put` takes its place: during the time that came free, as near its start as it fits. */
function swap(timetable: Timetable, put: Put, by: number, old: number): Put | null {
  const { blocks } = timetable.model, a = blocks[put.b]!, other = blocks[by]!, free = a.spots[old]!
  if (a.lesson === other.lesson && a.length === other.length) return null // the same card twice: nothing would change
  const s = timetable.at[by]!, room = timetable.room[by]!
  timetable.remove(by)
  timetable.place(put.b, put.s, put.room)
  const starts = other.spots.flatMap((spot, i) => (spot.fits && spot.day === free.day && spot.start < free.end && free.start < spot.end ? [i] : []))
    .sort((x, y) => Math.abs(other.spots[x]!.start - free.start) - Math.abs(other.spots[y]!.start - free.start))
  const rooms = [room, ...other.rooms.filter(owner => owner !== room)]
  let found: Put | null = null
  for (const i of starts) {
    const to = rooms.find(owner => !timetable.refusal(by, i, owner))
    if (to !== undefined) { found = { b: by, s: i, room: to }; break }
  }
  timetable.remove(put.b)
  timetable.place(by, s, room)
  return found
}

/** The placements after a place of `placesFor` is taken; for a refused one the blocks in the way go to the tray. */
export function take(timetable: Timetable, { puts, out }: Place): Placement[] {
  const next = open(timetable.model, placementsOf(timetable))
  for (const b of new Set([...puts.map(put => put.b), ...out])) if (next.at[b]! >= 0) next.remove(b)
  for (const { b, s, room } of puts) next.place(b, s, room)
  return placementsOf(next)
}

/** The placements without this block, or with these blocks locked or open. */
export function without(timetable: Timetable, b: number): Placement[] {
  const { id } = timetable.model.lessons[timetable.model.blocks[b]!.lesson]!, { index } = timetable.model.blocks[b]!
  return placementsOf(timetable).filter(placement => placement.lesson !== id || placement.block !== index)
}
export function lock(timetable: Timetable, blocks: number[], locked: boolean): Placement[] {
  const { model } = timetable, chosen = new Set(blocks.map(b => `${model.lessons[model.blocks[b]!.lesson]!.id} ${model.blocks[b]!.index}`))
  return placementsOf(timetable).map(placement => (chosen.has(`${placement.lesson} ${placement.block}`) ? { ...placement, locked } : placement))
}

/** The placed blocks of one class, teacher, or room, with their time. */
export function blocksOf(timetable: Timetable, kind: OwnerKind, id: number) {
  const { model } = timetable, owner = model.owners.findIndex(item => item.kind === kind && item.id === id)
  return model.blocks.flatMap(({ owners, held }, b) => {
    const spot = timetable.spotOf(b)
    return spot && (owners.includes(owner) || held.includes(owner) || timetable.room[b] === owner) ? [{ b, day: spot.day, start: spot.start, end: spot.end }] : []
  })
}

/** Things side by side: which column each one gets, and how many columns there are where it stands. */
export function lanes<T extends { start: number; end: number }>(items: T[]): { item: T; lane: number; lanes: number }[] {
  const found: { item: T; lane: number; lanes: number }[] = []
  let group: typeof found = [], end = -1
  const close = () => { const lanes = Math.max(0, ...group.map(({ lane }) => lane + 1)); for (const row of group) row.lanes = lanes; found.push(...group); group = [] }
  for (const item of [...items].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (item.start >= end) close()
    const busy = new Set(group.filter(row => row.item.end > item.start).map(({ lane }) => lane))
    let lane = 0
    while (busy.has(lane)) lane++
    group.push({ item, lane, lanes: 1 })
    end = Math.max(end, item.end)
  }
  close()
  return found
}

export type Week = { id: number; name: string; days: number[]; total: number; load: number; gaps: number; bothBells: number; bothSites: number }
/** Rekap guru: the periods of each teacher per day (Senin first), and the days in more than one pattern or at more than one site. */
export function recap(state: State, timetable: Timetable): Week[] {
  const { model } = timetable, days = [1, 2, 3, 4, 5, 6, 7], bells = new Map<string, Set<number>>()
  model.blocks.forEach(({ owners, bell }, b) => {
    const spot = timetable.spotOf(b)
    if (spot) for (const owner of owners) { const key = `${owner} ${spot.day}`; bells.set(key, (bells.get(key) ?? new Set()).add(bell)) }
  })
  return model.owners.flatMap((owner, o) => {
    const teacher = owner.kind === 'teacher' && state.teachers.find(({ id }) => id === owner.id)
    if (!teacher) return []
    const own = days.map(day => timetable.periodsOn(o, day))
    return [{ id: teacher.id, name: teacher.name, days: own, total: sum(own), load: loadOf(state, teacher), gaps: sum(days.map(day => timetable.gapsOn(o, day))), bothBells: days.filter(day => (bells.get(`${o} ${day}`)?.size ?? 0) > 1).length, bothSites: sum(days.map(day => timetable.movesOn(o, day))) }]
  })
}
