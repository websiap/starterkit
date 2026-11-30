// Test helpers of the lms plugin (imported by its *.test.ts only).
import { expect } from 'vitest'
import type { Course, Curriculum, LessonSummary } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

export const courseBody = (slug: string, status: 'draft' | 'published' = 'published') => ({ slug, title: `Kursus ${slug}`, description: '', image_url: '', status })

export async function admin() {
  return (await bootstrapAdmin()).cookie
}

export const member = (adminCookie: string, name = 'alice') => accountSession(adminCookie, name)

export async function createCourse(cookie: string, slug: string, status: 'draft' | 'published' = 'published') {
  const response = await call('/api/admin/lms/courses', { method: 'POST', cookie, body: courseBody(slug, status) })
  expect(response.status).toBe(201)
  return response.json<Course>()
}

/** A course with topics `A` (lessons a1, a2) and `B` (lesson b1). */
export async function sampleCourse(cookie: string, slug = 'tajwid', status: 'draft' | 'published' = 'published') {
  const course = await createCourse(cookie, slug, status)
  const response = await call(`/api/admin/lms/courses/${course.id}/import`, { method: 'POST', cookie, body: { topics: [
    { title: 'A', lessons: [{ title: 'a1', video_url: 'https://youtu.be/aaaaaaaaaaa', duration_seconds: 60 }, { title: 'a2', video_url: '', duration_seconds: null }] },
    { title: 'B', lessons: [{ title: 'b1', video_url: '', duration_seconds: 30 }] },
  ] } })
  expect(response.status).toBe(201)
  return response.json<Curriculum>()
}

export const lessons = (curriculum: Curriculum): LessonSummary[] => curriculum.topics.flatMap((topic) => topic.lessons)
export const shape = (curriculum: Curriculum) => curriculum.topics.map((topic) => `${topic.title}:${topic.lessons.map((lesson) => lesson.title).join(',')}`)
