import { describe, expect, it } from 'vitest'
import { RateWindows } from './limits'
import { CALLS_PER_MINUTE, authenticate as authenticateAt } from './server'
import { inMain, issue, mcpWorld } from './testing'

describe('RateWindows', () => {
  it('allows `limit` hits per window, then says how long to wait', () => {
    const windows = new RateWindows()
    for (let i = 0; i < 3; i++) expect(windows.hit('a', 3, 60_000, 1_000)).toBeNull()
    expect(windows.hit('a', 3, 60_000, 1_000)).toBe(60)
    expect(windows.hit('a', 3, 60_000, 31_000)).toBe(30)
    expect(windows.hit('b', 3, 60_000, 31_000)).toBeNull()
  })

  it('starts a new window when the old one ends', () => {
    const windows = new RateWindows()
    windows.hit('a', 1, 1_000, 0)
    expect(windows.hit('a', 1, 1_000, 500)).toBe(1)
    expect(windows.hit('a', 1, 1_000, 1_000)).toBeNull()
  })

  it('never holds more than its maximum number of keys: the oldest window goes first', () => {
    const windows = new RateWindows(3)
    for (const key of ['a', 'b', 'c', 'd', 'e']) windows.hit(key, 1, 60_000, 0)
    expect(windows.size).toBe(3)
    // 'a' and 'b' were evicted, so they count from zero again; 'e' is still limited.
    expect(windows.hit('a', 1, 60_000, 1)).toBeNull()
    expect(windows.hit('e', 1, 60_000, 1)).not.toBeNull()
  })
})

describe('per-user MCP call limit', () => {
  it('stops a user after the per-minute ceiling without affecting another user', async () => {
    const { adminId, aliceId } = await mcpWorld()
    const alice = await issue(aliceId)
    const admin = await issue(adminId)
    const at = (token: string, now: number) => inMain(state => authenticateAt(state.storage.sql, state, token, now))
    const start = Date.now() + 10 * 60_000
    for (let i = 0; i < CALLS_PER_MINUTE; i++) expect((await at(alice.accessToken, start)).ok).toBe(true)
    const limited = await at(alice.accessToken, start + 1_000)
    expect(limited).toMatchObject({ ok: false, reason: 'rate_limited' })
    expect((limited as { retryAfter: number }).retryAfter).toBeGreaterThan(0)
    expect((await at(admin.accessToken, start + 1_000)).ok).toBe(true)
    expect((await at(alice.accessToken, start + 61_000)).ok).toBe(true)
  })
})
