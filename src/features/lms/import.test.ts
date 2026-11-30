import { describe, expect, it } from 'vitest'
import type { CourseState, ImportResult } from '@/features/lms/contract'
import { database } from '@/server/db'
import { env } from 'cloudflare:workers'
import { call } from '../../../tests/helpers'
import { admin, createCourse, member } from './testing'

const T = '2025-01-02T03:04:05.000Z'
const bundle = (overrides: Record<string, unknown> = {}) => ({
  courses: [
    { slug: 'tajwid-santri', title: 'Tajwid', description: '', image_url: 'data:image/png;base64,AAAA', status: 'published', created_at: T, topics: [
      { title: 'Dasar', lessons: [
        { slug: '-syarthiyah-bersama-', title: 'Syarthiyah', content: '', video_url: 'https://youtu.be/aaaaaaaaaaa', duration_seconds: 754 },
        { slug: 'kedua', title: 'Kedua', content: '', video_url: '', duration_seconds: null },
      ] },
    ] },
    { slug: 'fiqih', title: 'Fiqih', description: 'x', image_url: '', status: 'draft', created_at: T, topics: [] },
  ],
  enrollments: [{ username: 'Alice', course: 'tajwid-santri', enrolled_at: T }],
  completions: [{ username: 'alice', course: 'tajwid-santri', lesson: '-syarthiyah-bersama-', completed_at: T }],
  notes: [],
  ...overrides,
})

describe('one-time import', () => {
  it('imports courses, enrollments and completions in one write, keeping old slugs', async () => {
    const cookie = await admin()
    const alice = await member(cookie, 'alice')
    const response = await call('/api/admin/lms/import', { method: 'POST', cookie, body: bundle() })
    expect(response.status).toBe(201)
    expect(await response.json<ImportResult>()).toEqual({ courses: 2, topics: 1, lessons: 2, enrollments: 1, completions: 1, notes: 0 })
    expect((await call('/courses/tajwid-santri/lessons/-syarthiyah-bersama-')).status).toBe(200)
    const course = await database(env).lmsPublicCourse('tajwid-santri', false)
    const state = await (await call(`/api/lms/courses/${course!.course.id}/state`, { cookie: alice })).json<CourseState>()
    expect(state).toEqual({ enrolled: true, completed: [course!.topics[0]!.lessons[0]!.id] })
    // Only once: a second run is refused.
    expect((await call('/api/admin/lms/import', { method: 'POST', cookie, body: bundle() })).status).toBe(409)
  })

  it('refuses unknown accounts, an existing course, and references outside the bundle', async () => {
    const cookie = await admin()
    const unknown = await call('/api/admin/lms/import', { method: 'POST', cookie, body: bundle() })
    expect(unknown.status).toBe(409)
    expect((await unknown.json<{ error: string }>()).error).toContain('alice')
    expect((await call('/api/admin/lms/import', { method: 'POST', cookie, body: bundle({ completions: [{ username: 'alice', course: 'fiqih', lesson: 'x', completed_at: T }] }) })).status).toBe(400)
    expect((await call('/api/admin/lms/import', { method: 'POST', cookie, body: bundle({ enrollments: [{ username: 'alice', course: 'nope', enrolled_at: T }], completions: [] }) })).status).toBe(400)
    await member(cookie, 'alice')
    await createCourse(cookie, 'ada')
    const existing = await call('/api/admin/lms/import', { method: 'POST', cookie, body: bundle() })
    expect(existing.status).toBe(409)
    expect((await database(env).lmsListCourses(true)).map((course) => course.slug)).toEqual(['ada'])
  })

  it('is for admins only', async () => {
    const cookie = await admin()
    const alice = await member(cookie, 'alice')
    expect((await call('/api/admin/lms/import', { method: 'POST', cookie: alice, body: bundle() })).status).toBe(403)
  })
})
