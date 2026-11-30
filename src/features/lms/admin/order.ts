// Moves in the curriculum editor, on the order sent to PUT /api/admin/lms/courses/:id/order. Pure, for tests.
import type { CurriculumOrder, Topic } from '@/features/lms/contract'

export const orderOf = (topics: Topic[]): CurriculumOrder => topics.map((topic) => ({ id: topic.id, lessons: topic.lessons.map((lesson) => lesson.id) }))

/** Moves the topic at `from` to index `to`. */
export function moveTopic(order: CurriculumOrder, from: number, to: number): CurriculumOrder {
  if (from === to || to < 0 || to >= order.length) return order
  const next = [...order]
  const [topic] = next.splice(from, 1)
  next.splice(to, 0, topic!)
  return next
}

/** Moves a lesson to `index` in the topic `topicId` (the end when `index` is past it). */
export function moveLesson(order: CurriculumOrder, lessonId: number, topicId: number, index: number): CurriculumOrder {
  const without = order.map((topic) => ({ ...topic, lessons: topic.lessons.filter((id) => id !== lessonId) }))
  return without.map((topic) => {
    if (topic.id !== topicId) return topic
    const lessons = [...topic.lessons]
    lessons.splice(Math.max(0, Math.min(index, lessons.length)), 0, lessonId)
    return { ...topic, lessons }
  })
}

/** One step up (-1) or down (+1); at a topic's edge the lesson goes to the end of the previous or the start of the next topic. */
export function stepLesson(order: CurriculumOrder, lessonId: number, step: -1 | 1): CurriculumOrder {
  const topicIndex = order.findIndex((topic) => topic.lessons.includes(lessonId))
  if (topicIndex < 0) return order
  const topic = order[topicIndex]!
  const index = topic.lessons.indexOf(lessonId)
  const target = index + step
  if (target >= 0 && target < topic.lessons.length) return moveLesson(order, lessonId, topic.id, target)
  const neighbour = order[topicIndex + step]
  if (!neighbour) return order
  return moveLesson(order, lessonId, neighbour.id, step < 0 ? neighbour.lessons.length : 0)
}

export const sameOrder = (a: CurriculumOrder, b: CurriculumOrder) => JSON.stringify(a) === JSON.stringify(b)
