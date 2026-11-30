import { describe, expect, it } from 'vitest'
import { moveLesson, moveTopic, stepLesson } from '@/features/lms/admin/order'

const order = [{ id: 1, lessons: [11, 12] }, { id: 2, lessons: [21] }, { id: 3, lessons: [] }]

describe('curriculum moves', () => {
  it('moves topics and lessons, across topics too', () => {
    expect(moveTopic(order, 0, 2).map((topic) => topic.id)).toEqual([2, 3, 1])
    expect(moveTopic(order, 0, 5)).toBe(order)
    expect(moveLesson(order, 12, 2, 0)).toEqual([{ id: 1, lessons: [11] }, { id: 2, lessons: [12, 21] }, { id: 3, lessons: [] }])
    expect(moveLesson(order, 11, 3, 99)).toEqual([{ id: 1, lessons: [12] }, { id: 2, lessons: [21] }, { id: 3, lessons: [11] }])
  })

  it('steps a lesson over a topic edge', () => {
    expect(stepLesson(order, 11, 1)).toEqual([{ id: 1, lessons: [12, 11] }, { id: 2, lessons: [21] }, { id: 3, lessons: [] }])
    expect(stepLesson(order, 12, 1)).toEqual([{ id: 1, lessons: [11] }, { id: 2, lessons: [12, 21] }, { id: 3, lessons: [] }])
    expect(stepLesson(order, 21, -1)).toEqual([{ id: 1, lessons: [11, 12, 21] }, { id: 2, lessons: [] }, { id: 3, lessons: [] }])
    expect(stepLesson(order, 11, -1)).toBe(order)
  })
})
