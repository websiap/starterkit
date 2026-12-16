import type { BoardFilter } from './board/BoardTools'

/** Shared with destination queries; invalidation still refreshes immediately. */
export const NAVIGATION_STALE_TIME = 15_000

type BoardMemory = { view: string; filter: BoardFilter }
export type Continuity = { x: number; y: number; scroll: Map<string, [number, number]>; focus?: string }
const boards = new Map<number, BoardMemory>()
const positions = new Map<string, Continuity>()
let generation = 0
export const navigationGeneration = () => generation
const prepared = new Set<string>()
let preparations = 0
let hits = 0

export const recalledBoard = (roomId: number) => boards.get(roomId)
export const rememberBoard = (roomId: number, state: BoardMemory) => { boards.set(roomId, state) }
export const recalledPosition = (key: string) => positions.get(key)
export const rememberPosition = (key: string, state: Continuity) => { positions.set(key, state) }
export const shouldPrepare = ({ online, saveData, fetching, fresh }: { online: boolean; saveData: boolean; fetching: boolean; fresh: boolean }) => online && !saveData && !fetching && !fresh
export function recordPreparation(key: string) {
  prepared.add(key)
  preparations++
}
export function recordVisit(key: string) {
  if (prepared.delete(key)) hits++
}
/** Null means a key or unavailable neighbour must leave the current card untouched. */
export function cardNavigation(key: string, neighbours?: { previous: number | null; next: number | null }) {
  if (key === 'Escape') return 'close'
  return key === 'ArrowUp' ? neighbours?.previous ?? null : key === 'ArrowDown' ? neighbours?.next ?? null : null
}

/** Requests prepared but not used. ponytail: no adjacent reads until measured opens justify them. */
export const navigationMetrics = () => ({ prepared: preparations, hits, unused: preparations - hits })

/** Session-local only: never persist filters, focus or speculative results across accounts. */
export function clearNavigation() {
  generation++
  boards.clear()
  positions.clear()
  prepared.clear()
  preparations = 0
  hits = 0
}
