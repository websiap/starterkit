import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { CourseState, MyCourse } from '@/features/lms/contract'
import { call } from '../../../tests/helpers'
import { admin, lessons, member, sampleCourse } from './testing'

const json = async <T>(response: Response) => ({ status: response.status, body: await response.json<T>() })

describe('enrollment, completion and notes', () => {
  it('refuses completion and notes without the enrollment, then tracks progress once joined', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const a1 = lessons(curriculum)[0]!
    const a2 = lessons(curriculum)[1]!
    const alice = await member(cookie)
    const courseId = curriculum.course.id

    expect((await json<CourseState>(await call(`/api/lms/courses/${courseId}/state`, { cookie: alice }))).body).toEqual({ enrolled: false, completed: [] })
    expect((await call(`/api/lms/lessons/${a1.id}/completion`, { method: 'PUT', cookie: alice, body: { done: true } })).status).toBe(403)
    expect((await call(`/api/lms/lessons/${a1.id}/note`, { method: 'PUT', cookie: alice, body: { note: 'x' } })).status).toBe(403)

    expect((await json<CourseState>(await call(`/api/lms/courses/${courseId}/enrollment`, { method: 'POST', cookie: alice }))).body.enrolled).toBe(true)
    const marked = await json<CourseState>(await call(`/api/lms/lessons/${a1.id}/completion`, { method: 'PUT', cookie: alice, body: { done: true } }))
    expect(marked.body.completed).toEqual([a1.id])
    expect((await call(`/api/lms/lessons/${a2.id}/note`, { method: 'PUT', cookie: alice, body: { note: '  hafalkan  ' } })).status).toBe(200)
    expect((await json<{ note: string }>(await call(`/api/lms/lessons/${a2.id}/note`, { cookie: alice }))).body.note).toBe('hafalkan')

    const mine = (await json<MyCourse[]>(await call('/api/lms/my-courses', { cookie: alice }))).body
    expect(mine).toMatchObject([{ slug: 'tajwid', lesson_count: 3, completed_count: 1, next_lesson: 'a2', first_lesson: 'a1' }])
    // `/courses/:slug/lessons` continues where the member stopped.
    expect((await call('/courses/tajwid/lessons', { cookie: alice })).headers.get('location')).toBe('/courses/tajwid/lessons/a2')
    expect((await call('/courses/tajwid/lessons')).headers.get('location')).toBe('/courses/tajwid/lessons/a1')

    // Leaving forgets the completions and keeps the note.
    expect((await json<CourseState>(await call(`/api/lms/courses/${courseId}/enrollment`, { method: 'DELETE', cookie: alice }))).body).toEqual({ enrolled: false, completed: [] })
    await call(`/api/lms/courses/${courseId}/enrollment`, { method: 'POST', cookie: alice })
    expect((await json<CourseState>(await call(`/api/lms/courses/${courseId}/state`, { cookie: alice }))).body.completed).toEqual([])
    expect((await json<{ note: string }>(await call(`/api/lms/lessons/${a2.id}/note`, { cookie: alice }))).body.note).toBe('hafalkan')
  })

  it('keeps each member’s progress and notes to themselves, and needs a session', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const a1 = lessons(curriculum)[0]!
    const alice = await member(cookie, 'alice')
    const bob = await member(cookie, 'bob')
    for (const who of [alice, bob]) await call(`/api/lms/courses/${curriculum.course.id}/enrollment`, { method: 'POST', cookie: who })
    await call(`/api/lms/lessons/${a1.id}/completion`, { method: 'PUT', cookie: alice, body: { done: true } })
    await call(`/api/lms/lessons/${a1.id}/note`, { method: 'PUT', cookie: alice, body: { note: 'rahasia alice' } })
    expect((await json<CourseState>(await call(`/api/lms/courses/${curriculum.course.id}/state`, { cookie: bob }))).body.completed).toEqual([])
    expect((await json<{ note: string }>(await call(`/api/lms/lessons/${a1.id}/note`, { cookie: bob }))).body.note).toBe('')
    expect((await call(`/api/lms/courses/${curriculum.course.id}/state`)).status).toBe(401)
    expect((await call('/api/lms/my-courses')).status).toBe(401)
  })

  it('cannot join a draft course', async () => {
    const cookie = await admin()
    const draft = await sampleCourse(cookie, 'draf', 'draft')
    const alice = await member(cookie)
    expect((await call(`/api/lms/courses/${draft.course.id}/enrollment`, { method: 'POST', cookie: alice })).status).toBe(404)
    expect((await call(`/api/lms/courses/${draft.course.id}/state`, { cookie: alice })).status).toBe(404)
  })

  it('removes a member’s enrollments, completions and notes when an admin deletes the account', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const a1 = lessons(curriculum)[0]!
    const alice = await member(cookie)
    await call(`/api/lms/courses/${curriculum.course.id}/enrollment`, { method: 'POST', cookie: alice })
    await call(`/api/lms/lessons/${a1.id}/completion`, { method: 'PUT', cookie: alice, body: { done: true } })
    await call(`/api/lms/lessons/${a1.id}/note`, { method: 'PUT', cookie: alice, body: { note: 'x' } })
    const users = await (await call('/api/admin/users?q=alice', { cookie })).json<{ items: { id: number }[] }>()
    expect((await call(`/api/admin/users/${users.items[0]!.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    const counts = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      ['lms_enrollments', 'lms_completions', 'lms_notes'].map((table) => state.storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n))
    expect(counts).toEqual([0, 0, 0])
  })
})
