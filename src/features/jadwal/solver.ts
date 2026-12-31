// Places the blocks of a timetable (SPEC 9). It runs in a Web Worker in the browser and in tests; it knows no clock:
// the caller runs a number of steps at a time and decides when to stop. The same seed and steps give the same result.
//
// Two kinds of work take turns. `insert` places what is missing: when no place is free, it takes out the blocks that
// were easiest to place until now and places them again later (guided ejection search). `polish` improves a timetable
// by moving a block and finding new places for those in its way (simulated annealing).
import { randomFrom } from './random'
import { Timetable, WEIGHTS, locate, type Model, type Placement, type Weights } from './rules'

/** A block (by index in the model) with its spot and room, and whether the user locked it. */
export type Fixed = { b: number; s: number; room: number; locked: boolean }
export type SolverOptions = {
  seed: number
  weights?: Weights
  /** Blocks that must stay where they are. */
  fixed?: Fixed[]
  /** Blocks to leave alone: not placed and not reported. */
  skip?: number[]
}
export type Progress = { steps: number; placed: number; total: number; cost: number; classGaps: number; teacherGaps: number; settled: boolean }
type Saved = { at: Int16Array; room: Int16Array; missing: number; cost: number; classGaps: number; teacherGaps: number }

/** An unplaced block costs more than all soft rules together can. */
const UNPLACED = 1_000_000
const START = 20, END = 0.5

/**
 * What stays when a timetable is made from an existing one for some classes (all when null): locked blocks, and every
 * block with a class that was not chosen.
 */
export function keep(model: Model, placements: Placement[], chosen: number[] | null): Required<Pick<SolverOptions, 'fixed' | 'skip'>> {
  const left = new Set(chosen && model.blocks.flatMap((block, b) => (model.school.lessons[block.lesson].classes.every(id => chosen.includes(id)) ? [] : [b])))
  const fixed = new Map<number, Fixed>()
  for (const placement of placements) {
    const place = locate(model, placement)
    if (place && !fixed.has(place.b) && (placement.locked || left.has(place.b))) fixed.set(place.b, { ...place, locked: placement.locked })
  }
  return { fixed: [...fixed.values()], skip: [...left].filter(b => !fixed.has(b)) }
}

export function createSolver(model: Model, { seed, weights = WEIGHTS, fixed = [], skip = [] }: SolverOptions) {
  const random = randomFrom(seed)
  const below = (n: number) => Math.floor(random() * n)
  const { blocks } = model
  const timetable = new Timetable(model)
  for (const { b, s, room } of fixed) { timetable.place(b, s, room); timetable.pinned[b] = 1 }
  const out = new Set([...fixed.map(({ b }) => b), ...skip])
  const mine = blocks.map((_, b) => b).filter(b => !out.has(b))
  // Blocks with a fixed time come next. One that clashes there is not placed at all.
  const timed: number[] = []
  for (const b of mine) {
    const { fixed: time, spots, rooms } = blocks[b]
    if (!time) continue
    const s = spots.findIndex(({ day, period }) => day === time.day && period === time.period)
    const room = s < 0 ? undefined : rooms.find(room => !timetable.refusal(b, s, room))
    if (room === undefined) continue
    timetable.place(b, s, room)
    timetable.pinned[b] = 1
    timed.push(b)
  }

  // The places a block can ever have: what the marks, the bells, and the fixed blocks leave open.
  type Option = { s: number; room: number }
  const options: Option[][] = blocks.map(() => [])
  for (const b of mine) if (!blocks[b].fixed) blocks[b].spots.forEach((spot, s) => {
    if (spot.fits) for (const room of blocks[b].rooms) if (!timetable.refusal(b, s, room)) options[b].push({ s, room })
  })
  const able = mine.filter(b => options[b].length)

  const missing: number[] = []
  const effort = new Float64Array(blocks.length).fill(1)
  const total = () => missing.length * UNPLACED + timetable.cost(weights)

  function save(): Saved { return { at: timetable.at.slice(), room: timetable.room.slice(), missing: missing.length, cost: total(), classGaps: timetable.classGaps, teacherGaps: timetable.teacherGaps } }
  function restore({ at, room }: Saved) {
    for (const b of able) if (timetable.at[b] >= 0) timetable.remove(b)
    missing.length = 0
    for (const b of able) if (at[b] >= 0) timetable.place(b, at[b], room[b]); else missing.push(b)
  }

  const blockers: number[] = []
  const collect = (_rule: unknown, _owner: number, by: number) => { if (!blockers.includes(by)) blockers.push(by) }
  function findBlockers(b: number, { s, room }: Option) { blockers.length = 0; timetable.clashes(b, s, room, collect); return blockers }

  let taken = false
  const stop = () => (taken = true)
  function isFree(b: number, { s, room }: Option) { taken = false; timetable.clashes(b, s, room, stop); return !taken }

  /** The free place with the lowest cost, or null. Leaves the timetable as it was. */
  function cheapest(b: number): Option | null {
    let found: Option | null = null, lowest = Infinity
    for (const option of options[b]) {
      if (!isFree(b, option)) continue
      timetable.place(b, option.s, option.room)
      const cost = timetable.cost(weights) + random()
      timetable.remove(b)
      if (cost < lowest) { lowest = cost; found = option }
    }
    return found
  }

  /** Places a block that is missing if a place is free. */
  function placeFree(b: number) {
    const free = cheapest(b)
    if (free) timetable.place(b, free.s, free.room)
    return free !== null
  }
  /** Keeps the timetable when it is the best so far. No block is left out of it that still has a free place. */
  function keepBest() {
    if (total() >= best.cost) return
    const left = missing.filter(b => !placeFree(b))
    missing.splice(0, missing.length, ...left)
    best = save()
  }

  function insert() {
    const b = missing.pop()!
    if (placeFree(b)) return
    effort[b]++
    let least = Infinity, same = 0, choice: Option | null = null, away: number[] = []
    for (const option of options[b]) {
      let sum = 0
      for (const by of findBlockers(b, option)) sum += timetable.pinned[by] ? Infinity : effort[by]
      if (sum > least || sum === Infinity) continue
      same = sum < least ? 1 : same + 1
      least = sum
      if (random() * same < 1) { choice = option; away = [...blockers] }
    }
    if (!choice) { missing.unshift(b); return }
    for (const by of away) timetable.remove(by)
    timetable.place(b, choice.s, choice.room)
    missing.push(...away)
    // Shake the rest a little, so the same blocks do not push each other out in a circle.
    for (let i = 0; i < 10; i++) move(START)
  }

  /** Moves one block, and what is in its way, when that is good enough at this temperature. */
  function move(temperature: number) {
    const b = able[below(able.length)]
    const old = { s: timetable.at[b], room: timetable.room[b] }
    if (old.s < 0) return
    const option = options[b][below(options[b].length)]
    if (option.s === old.s && option.room === old.room) return
    const before = timetable.cost(weights)
    timetable.remove(b)
    const away = [...findBlockers(b, option)]
    if (away.length > 3 + blocks[b].partners.length || away.some(by => timetable.pinned[by])) { timetable.place(b, old.s, old.room); return }
    const were = away.map(by => ({ b: by, s: timetable.at[by], room: timetable.room[by] }))
    for (const by of away) timetable.remove(by)
    timetable.place(b, option.s, option.room)
    let done = 0
    for (const by of away) {
      const place = cheapest(by)
      if (!place) break
      timetable.place(by, place.s, place.room)
      done++
    }
    const worse = timetable.cost(weights) - before
    if (done === away.length && (worse <= 0 || random() < Math.exp(-worse / temperature))) return
    for (let i = 0; i < done; i++) timetable.remove(away[i])
    timetable.remove(b)
    timetable.place(b, old.s, old.room)
    for (const { b: by, s, room } of were) timetable.place(by, s, room)
  }

  // First every block goes to its best free place, the ones with the least choice first.
  for (const b of [...able].sort((a, b) => options[a].length / blocks[a].length - options[b].length / blocks[b].length || a - b)) if (!placeFree(b)) missing.unshift(b)
  let steps = 0
  let settled = able.length === 0
  let best = save()

  // `insert` runs until all is placed or it stopped helping; then `polish` cools down once, from the best so far,
  // each time twice as slowly.
  let phase: 'insert' | 'polish' = 'insert'
  let patience = 60 * able.length + 2000
  let phaseStep = 0, phaseBest = best.missing
  // A block that fits nowhere pushes others out without end. After `longest` steps without a better result, `insert`
  // goes back to the best and begins with the missing block it tried least. One short round over all that is missing
  // soon leaves only the blocks that cannot be placed; a school that just fits needs the long ones after it.
  let chain = 0, short = best.missing, long = 4 * able.length + 500, longest = 300
  // When not all can be placed the first round is short, so a search that is stopped early is tidy too.
  let cooling = (best.missing ? 60 : 400) * able.length + 4000
  let costBefore = Infinity

  function step() {
    steps++
    phaseStep++
    if (phase === 'insert') {
      if (missing.length) insert()
      keepBest()
      if (best.missing < phaseBest) { phaseBest = best.missing; phaseStep = 0; chain = 0 }
      if (missing.length && ++chain > longest) {
        chain = 0
        longest = --short > 0 ? 300 : long *= 1.1
        restore(best)
        missing.sort((a, b) => effort[b] - effort[a])
      }
      if (missing.length && phaseStep < patience) return
      patience *= 2
      phase = 'polish'
      phaseStep = 0
      costBefore = best.cost
      restore(best)
    } else {
      move(START * (END / START) ** (phaseStep / cooling))
      if (missing.length && phaseStep % 20 === 0) {
        const i = below(missing.length)
        if (placeFree(missing[i])) missing.splice(i, 1)
      }
      keepBest()
      if (phaseStep < cooling) return
      restore(best)
      phaseStep = 0
      cooling *= 2
      if (best.missing) { phase = 'insert'; phaseBest = best.missing } else if (best.cost === 0 || best.cost > costBefore * 0.98) settled = true
      costBefore = best.cost
    }
  }

  return {
    /** Works for up to `count` steps; less when it is settled: everything placed, and polishing no longer helps. */
    run(count: number) { for (let i = 0; i < count && !settled; i++) step() },
    progress(): Progress {
      return { steps, placed: timed.length + able.length - best.missing, total: mine.length, cost: best.cost - best.missing * UNPLACED, classGaps: best.classGaps, teacherGaps: best.teacherGaps, settled }
    },
    /** The best timetable so far, with the fixed blocks. */
    result(): Timetable {
      const result = new Timetable(model)
      for (const { b, s, room, locked } of fixed) { result.place(b, s, room); if (locked) result.pinned[b] = 1 }
      for (const b of timed) result.place(b, timetable.at[b], timetable.room[b])
      for (const b of able) if (best.at[b] >= 0) result.place(b, best.at[b], best.room[b])
      return result
    },
  }
}
