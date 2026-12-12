// The TV's clock guard (docs/mizwala/SPEC.md, "The clock"). Pure: the device time is passed in.
//
// Many Android STBs have no battery clock: after a power cut with no network they restart in the past. The TV keeps
// the offset between the server and the device, and the latest time it knew to be right (`lastGoodMs`). A clock that
// reads earlier than that was reset, and the TV must not show prayer times from it.

export type ClockState = { offsetMs: number; lastGoodMs: number }
export type ClockReading = { nowMs: number; trusted: boolean; synced: boolean }

/** How far before `lastGoodMs` a reading may fall and still be trusted (a slow-running device clock, a late save). */
export const RESET_MARGIN_MS = 5 * 60_000
/** Before the first sync, a device clock earlier than this is certainly wrong. */
export const CLOCK_FLOOR_MS = Date.UTC(2026, 0, 1)

/** The state after a server answer: `deviceSentMs` and `deviceReceivedMs` bracket the request. */
export function syncClock(serverMs: number, deviceSentMs: number, deviceReceivedMs: number): ClockState {
  const midpoint = deviceSentMs + (deviceReceivedMs - deviceSentMs) / 2
  return { offsetMs: Math.round(serverMs - midpoint), lastGoodMs: serverMs }
}

export function readClock(state: ClockState | null, deviceMs: number): ClockReading {
  if (!state) return { nowMs: deviceMs, trusted: deviceMs >= CLOCK_FLOOR_MS, synced: false }
  const nowMs = deviceMs + state.offsetMs
  return { nowMs, trusted: nowMs >= state.lastGoodMs - RESET_MARGIN_MS, synced: true }
}

/** Moves `lastGoodMs` forward while the clock is trusted, so a reset days into an offline stretch is still caught. */
export function advanceClock(state: ClockState | null, reading: ClockReading): ClockState | null {
  if (!state || !reading.trusted || reading.nowMs <= state.lastGoodMs) return state
  return { ...state, lastGoodMs: reading.nowMs }
}

export function parseClockState(raw: string | null): ClockState | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<ClockState>
    return Number.isFinite(value.offsetMs) && Number.isFinite(value.lastGoodMs) ? { offsetMs: value.offsetMs!, lastGoodMs: value.lastGoodMs! } : null
  } catch {
    return null
  }
}
