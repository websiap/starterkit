import { expect, it } from 'vitest'
import { dueAt } from './format'

const at = (day: number, hour: number, minute = 0) => Math.floor(new Date(2026, 11, day, hour, minute).getTime() / 1000)

it('knows when a shift is due to end, over midnight and for a whole day', () => {
  expect(dueAt({ started_at: at(14, 22), starts: '22:00', ends: '06:00' })).toBe(at(15, 6))
  expect(dueAt({ started_at: at(14, 6, 50), starts: '07:00', ends: '15:00' })).toBe(at(14, 15))
  expect(dueAt({ started_at: at(14, 6, 50), starts: '07:00', ends: '07:00' })).toBe(at(15, 7))
  expect(dueAt({ started_at: at(14, 7, 5), starts: '07:00', ends: '07:00' })).toBe(at(15, 7))
})
