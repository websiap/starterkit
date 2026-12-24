// What the device keeps of an attempt, so nothing is lost when the connection or the page is (SPEC 8, "Saving").
export type Work = { answers: Record<string, unknown>; flags: Record<string, true>; plays: Record<string, number> }
export type Kept = Work & {
  /** The last revision given to a save, whether or not the server answered. */
  revision: number
  /** Something here was not confirmed by the server. */
  dirty: boolean
  at: number
}
const key = (id: number) => `ujian.${id}`

export function readKept(id: number): Kept | null {
  try {
    const kept = JSON.parse(localStorage.getItem(key(id)) ?? 'null') as Kept | null
    return kept && typeof kept.revision === 'number' && kept.answers && typeof kept.answers === 'object' ? { ...kept, flags: kept.flags ?? {}, plays: kept.plays ?? {} } : null
  } catch { return null }
}
/** False when the device refuses (a private window, a full store): the page then counts on the server alone. */
export function writeKept(id: number, kept: Kept): boolean {
  try { localStorage.setItem(key(id), JSON.stringify(kept)); return true } catch { return false }
}
export const forgetKept = (id: number) => { try { localStorage.removeItem(key(id)) } catch { /* nothing kept */ } }
/** Copies of attempts nobody came back to. */
export function sweepKept(now = Date.now()) {
  try {
    for (const name of Object.keys(localStorage)) if (/^ujian\.\d+$/.test(name)) { const kept = readKept(Number(name.slice(6))); if (!kept || now - (kept.at ?? 0) > 14 * 86400_000) localStorage.removeItem(name) }
  } catch { /* storage blocked */ }
}

/**
 * Which copy to go on with after a reload: the device's, unless the server knows a later one (saved by another device
 * after a reset). A save whose answer was lost has the device's revision too, and the same or older content.
 */
export function merge(server: Work & { revision: number }, kept: Kept | null): Kept {
  if (!kept || kept.revision < server.revision) return { answers: server.answers, flags: server.flags, plays: server.plays, revision: server.revision, dirty: false, at: Date.now() }
  const plays = { ...server.plays }
  for (const [clip, n] of Object.entries(kept.plays)) plays[clip] = Math.max(n, plays[clip] ?? 0)
  return { ...kept, plays, dirty: kept.dirty || kept.revision > server.revision }
}
/** When to send: at most once a minute, and not at the very first tap. */
export const SAVE_EVERY = 60_000
export const nextSave = (now: number, lastSent: number) => Math.max(now + 3_000, lastSent + SAVE_EVERY)
/** The wait before trying again after `failures` in a row: 8 to 12 seconds, doubling to about a minute. The spread keeps the phones of a room apart. */
export const retryIn = (failures: number, spread = Math.random()) => Math.min(48_000, 8_000 * 2 ** (Math.max(1, failures) - 1)) * (1 + spread / 2)
