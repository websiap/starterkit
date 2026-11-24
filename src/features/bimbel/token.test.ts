import { describe, expect, it } from 'vitest'
import { accepts, safeEqual, tokensFor, windowEnds, windowOf } from './token'

const SECRET = 'ab'.repeat(32)
const SECONDS = 30
const at = (window: number, offsetMs = 0) => window * SECONDS * 1000 + offsetMs

describe('attendance token', () => {
  it('is deterministic, ten letters or digits, and a six-digit code', async () => {
    const a = await tokensFor(SECRET, 3, 1000)
    expect(a).toEqual(await tokensFor(SECRET, 3, 1000))
    expect(a.token).toMatch(/^[A-Z2-7]{10}$/)
    expect(a.code).toMatch(/^\d{6}$/)
  })

  it('differs by window, by branch and by secret', async () => {
    const base = await tokensFor(SECRET, 3, 1000)
    expect((await tokensFor(SECRET, 3, 1001)).token).not.toBe(base.token)
    expect((await tokensFor(SECRET, 4, 1000)).token).not.toBe(base.token)
    expect((await tokensFor('cd'.repeat(32), 3, 1000)).token).not.toBe(base.token)
  })

  it('accepts the current and the previous window at their edges, and refuses window − 2 (TC-14)', async () => {
    const w = 5000
    const { token, code } = await tokensFor(SECRET, 7, w)
    expect(windowOf(at(w), SECONDS)).toBe(w)
    expect(windowOf(at(w, SECONDS * 1000 - 1), SECONDS)).toBe(w)
    for (const now of [at(w), at(w, SECONDS * 1000 - 1), at(w + 1), at(w + 1, SECONDS * 1000 - 1)]) {
      expect(await accepts(SECRET, 7, SECONDS, now, { token }), `token at ${now}`).toBe(true)
      expect(await accepts(SECRET, 7, SECONDS, now, { code }), `code at ${now}`).toBe(true)
    }
    expect(await accepts(SECRET, 7, SECONDS, at(w + 2), { token })).toBe(false)
    expect(await accepts(SECRET, 7, SECONDS, at(w + 2), { code })).toBe(false)
    expect(await accepts(SECRET, 7, SECONDS, at(w - 1, SECONDS * 1000 - 1), { token })).toBe(false) // not yet valid
  })

  it('refuses another branch’s token, a lowercase-insensitive match is fine, and junk is refused', async () => {
    const w = 42
    const { token } = await tokensFor(SECRET, 7, w)
    expect(await accepts(SECRET, 8, SECONDS, at(w), { token })).toBe(false)
    expect(await accepts(SECRET, 7, SECONDS, at(w), { token: token.toLowerCase() })).toBe(true)
    for (const given of [{}, { token: '' }, { code: '000000x' }, { token: 123 }, { code: null }]) expect(await accepts(SECRET, 7, SECONDS, at(w), given as never)).toBe(false)
  })

  it('compares in constant length and ends the window at the right instant', () => {
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
    expect(safeEqual('', '')).toBe(true)
    expect(windowEnds(at(10, 5), SECONDS)).toBe(new Date(at(11)).toISOString())
  })
})
