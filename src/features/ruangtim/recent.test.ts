import { describe, expect, it } from 'vitest'
import { steadyOrder } from './app/recent'

describe('the order of recently opened rooms', () => {
  it('starts with the most recent', () => {
    expect(steadyOrder([], [3, 1, 2, 4], 3)).toEqual([3, 1, 2])
  })

  it('keeps every room in place when a listed one is opened', () => {
    expect(steadyOrder([1, 2, 3], [3, 1, 2], 3)).toEqual([1, 2, 3])
  })

  it('puts a newly opened room on top and drops the one opened longest ago', () => {
    // 1 is shown first but was opened longest ago.
    expect(steadyOrder([1, 2, 3], [4, 3, 2, 1], 3)).toEqual([4, 2, 3])
  })

  it('fills a free place at the bottom', () => {
    // 2 became a favorite, so the older 9 is listed.
    expect(steadyOrder([1, 2, 3], [3, 1, 9], 3)).toEqual([1, 3, 9])
  })
})
