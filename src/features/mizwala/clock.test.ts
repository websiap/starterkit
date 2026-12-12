import { describe, expect, it } from 'vitest'
import { advanceClock, type ClockState, CLOCK_FLOOR_MS, parseClockState, readClock, RESET_MARGIN_MS, syncClock } from './tv/clock'

const SERVER = Date.UTC(2026, 11, 12, 4, 0, 0)

describe('clock guard', () => {
  it('corrects a device clock by the server offset, halfway through the request', () => {
    const state = syncClock(SERVER, SERVER - 60_000, SERVER - 59_000) // device 59.5 s slow, 1 s round trip
    expect(state).toEqual({ offsetMs: 59_500, lastGoodMs: SERVER })
    expect(readClock(state, SERVER - 59_500 + 10_000)).toEqual({ nowMs: SERVER + 10_000, trusted: true, synced: true })
  })

  it('distrusts a clock that went back past the last good time (power cut, no battery clock)', () => {
    const state = syncClock(SERVER, SERVER, SERVER)
    expect(readClock(state, SERVER - RESET_MARGIN_MS + 1).trusted).toBe(true)
    expect(readClock(state, SERVER - RESET_MARGIN_MS - 1).trusted).toBe(false)
    expect(readClock(state, Date.UTC(2000, 0, 1)).trusted).toBe(false)
  })

  it('catches a reset days into an offline stretch, because the last good time moves forward', () => {
    let state: ClockState | null = syncClock(SERVER, SERVER, SERVER)
    const threeDaysLater = SERVER + 3 * 86_400_000
    state = advanceClock(state, readClock(state, threeDaysLater))
    expect(state?.lastGoodMs).toBe(threeDaysLater)
    // Reset to a time after the first sync but before what the TV last saw.
    expect(readClock(state, SERVER + 86_400_000).trusted).toBe(false)
  })

  it('never moves the last good time from an untrusted or older reading', () => {
    const state = syncClock(SERVER, SERVER, SERVER)
    expect(advanceClock(state, readClock(state, Date.UTC(2000, 0, 1)))).toBe(state)
    expect(advanceClock(state, readClock(state, SERVER - 1000))).toBe(state)
    expect(advanceClock(null, readClock(null, SERVER))).toBeNull()
  })

  it('before any sync, trusts only a device clock after the floor', () => {
    expect(readClock(null, CLOCK_FLOOR_MS)).toEqual({ nowMs: CLOCK_FLOOR_MS, trusted: true, synced: false })
    expect(readClock(null, CLOCK_FLOOR_MS - 1).trusted).toBe(false)
  })

  it('reads back only a well-formed saved state', () => {
    expect(parseClockState(JSON.stringify({ offsetMs: 5, lastGoodMs: SERVER }))).toEqual({ offsetMs: 5, lastGoodMs: SERVER })
    expect(parseClockState(null)).toBeNull()
    expect(parseClockState('{')).toBeNull()
    expect(parseClockState(JSON.stringify({ offsetMs: 'x', lastGoodMs: SERVER }))).toBeNull()
  })
})
