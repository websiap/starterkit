import { expect, test } from 'vitest'
import { NEW_BELL, daysOf, planProblem, readClock } from './bells'
import { periodsOf } from './data'
import type { Mark } from './rules'
import { cycle, markAt, only, setMark } from './times'

const no = (day: number, start: number, end: number): Mark => ({ day, start, end, mark: 'no' })
const at = (day: number, start: number, end: number) => ({ day, start, end })

test('one period of a whole day off opens, and closes again', () => {
  const opened = setMark([no(2, 0, 1440)], at(2, 480, 520), 'free')
  expect(opened).toEqual([no(2, 0, 480), no(2, 520, 1440)])
  expect(setMark(opened, at(2, 480, 520), 'no')).toEqual([no(2, 0, 1440)])
})

test('a click goes from free to better not to cannot, and back', () => {
  const steps = [cycle([], [at(1, 420, 460)])]
  for (let i = 0; i < 2; i++) steps.push(cycle(steps.at(-1)!, [at(1, 420, 460)]))
  expect(steps.map(marks => marks.map(({ mark }) => mark))).toEqual([['avoid'], ['no'], []])
  // A header over times that differ makes them the same first.
  expect(cycle([no(1, 420, 460)], [at(1, 420, 460), at(3, 420, 460)])).toEqual([no(1, 420, 460), no(3, 420, 460)])
})

test('a mark counts for a period it overlaps by a minute, and "cannot" goes first', () => {
  expect(markAt([no(1, 0, 421)], at(1, 420, 460))).toBe('no')
  expect(markAt([no(1, 0, 420)], at(1, 420, 460))).toBe('free')
  expect(markAt([{ ...no(1, 420, 440), mark: 'avoid' }, no(1, 440, 460)], at(1, 420, 460))).toBe('no')
})

test('only one pattern leaves exactly its periods', () => {
  const bell = { id: 1, name: 'Pagi', days: daysOf(NEW_BELL) }, marks = only(bell)
  for (let day = 1; day <= 6; day++) for (const { start, end } of periodsOf(bell, day)) expect(markAt(marks, at(day, start, end))).toBe('free')
  expect([markAt(marks, at(1, 780, 820)), markAt(marks, at(7, 420, 460)), markAt(marks, at(1, 0, 420))]).toEqual(['no', 'no', 'no'])
})

test('clock times as people type them', () => {
  expect(['7', '07.00', '7:15', '715', '1315', ' 23.59 '].map(readClock)).toEqual([420, 420, 435, 435, 795, 1439])
  expect(['24.00', '7.60', 'abc', '', '7.5'].map(readClock)).toEqual([null, null, null, null, null])
})

test('a plan that cannot be is said before it is sent', () => {
  expect(planProblem(NEW_BELL)).toBeNull()
  expect(planProblem({ ...NEW_BELL, counts: [24, 0, 0, 0, 0, 0, 0] })).toMatch(/Paling banyak 24/)
  expect(planProblem({ ...NEW_BELL, minutes: 180 })).toMatch(/tengah malam/)
})
