import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { groupImport, slugify, youtubeId } from '@/features/lms/contract'
import { durationFromWatchPage } from '@/features/lms/youtube'
import { database } from '@/server/db'
import type { Curriculum, Lesson } from '@/features/lms/contract'
import { call } from '../../../tests/helpers'
import { admin, courseBody, createCourse, lessons, member, sampleCourse, shape } from './testing'

describe('courses', () => {
  it('refuses a slug that another course has, on create and on update', async () => {
    const cookie = await admin()
    const first = await createCourse(cookie, 'tajwid')
    const second = await createCourse(cookie, 'fiqih')
    expect((await call('/api/admin/lms/courses', { method: 'POST', cookie, body: courseBody('tajwid') })).status).toBe(409)
    expect((await call(`/api/admin/lms/courses/${second.id}`, { method: 'PUT', cookie, body: courseBody('tajwid') })).status).toBe(409)
    expect((await call(`/api/admin/lms/courses/${first.id}`, { method: 'PUT', cookie, body: { ...courseBody('tajwid'), title: 'Baru' } })).status).toBe(200)
    expect((await call('/api/admin/lms/courses', { method: 'POST', cookie, body: courseBody('Bad Slug') })).status).toBe(400)
  })

  it('is for admins only', async () => {
    const cookie = await admin()
    const alice = await member(cookie)
    expect((await call('/api/admin/lms/courses', { cookie: alice })).status).toBe(403)
    expect((await call('/api/admin/lms/courses', { method: 'POST', cookie: alice, body: courseBody('x') })).status).toBe(403)
  })

  it('hides drafts from everyone but an admin', async () => {
    const cookie = await admin()
    await sampleCourse(cookie, 'draf', 'draft')
    await sampleCourse(cookie, 'terbit')
    const db = database(env)
    expect((await db.lmsListCourses(false)).map((course) => course.slug)).toEqual(['terbit'])
    expect((await db.lmsListCourses(true)).map((course) => course.slug).sort()).toEqual(['draf', 'terbit'])
    expect(await db.lmsPublicCourse('draf', false)).toBeNull()
    expect((await db.lmsPublicCourse('draf', true))?.lesson_count).toBe(3)
    expect(await db.lmsPublicLesson('draf', 'a1', false)).toBeNull()
    expect((await db.lmsPublicLesson('terbit', 'a1', false))?.lesson.title).toBe('a1')
  })
})

describe('curriculum', () => {
  it('adds topics and lessons, numbering a slug that is taken', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const topicA = curriculum.topics[0]!
    const added = await call(`/api/admin/lms/topics/${topicA.id}/lessons`, { method: 'POST', cookie, body: { title: 'A1', video_url: '', duration_seconds: 5 } })
    expect(added.status).toBe(201)
    const { lesson } = await added.json<{ lesson: Lesson }>()
    expect(lesson.slug).toBe('a1-2')
    // A long title makes a long slug: numbering it must still work.
    const long = 'Al-Lisan bagian pertama dengan judul yang cukup panjang untuk menguji batas'
    for (const expected of ['', '-2']) {
      const made = await call(`/api/admin/lms/topics/${topicA.id}/lessons`, { method: 'POST', cookie, body: { title: long } })
      expect((await made.json<{ lesson: Lesson }>()).lesson.slug).toBe(`al-lisan-bagian-pertama-dengan-judul-yang-cukup-panjang-untuk-menguji-batas${expected}`)
    }
    expect((await call(`/api/admin/lms/topics/${topicA.id}/lessons`, { method: 'POST', cookie, body: { title: 'X', slug: 'a1' } })).status).toBe(409)
    expect((await call(`/api/admin/lms/lessons/${lesson.id}`, { method: 'PUT', cookie, body: { title: 'A1', slug: 'b1' } })).status).toBe(409)
    const renamed = await call(`/api/admin/lms/lessons/${lesson.id}`, { method: 'PUT', cookie, body: { title: 'A1 baru', slug: '', content: '**isi**', video_url: '', duration_seconds: 7 } })
    expect((await renamed.json<{ lesson: Lesson }>()).lesson).toMatchObject({ slug: 'a1-2', title: 'A1 baru', content: '**isi**', duration_seconds: 7 })
  })

  it('rewrites the whole order, moving a lesson across topics, and refuses a stale order', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const [a, b] = curriculum.topics as [Curriculum['topics'][0], Curriculum['topics'][0]]
    const [a1, a2] = a.lessons.map((lesson) => lesson.id) as [number, number]
    const b1 = b.lessons[0]!.id
    const order = { topics: [{ id: b.id, lessons: [a2, b1] }, { id: a.id, lessons: [a1] }] }
    const response = await call(`/api/admin/lms/courses/${curriculum.course.id}/order`, { method: 'PUT', cookie, body: order })
    expect(response.status).toBe(200)
    expect(shape(await response.json<Curriculum>())).toEqual(['B:a2,b1', 'A:a1'])
    const stale = { topics: [{ id: b.id, lessons: [b1] }, { id: a.id, lessons: [a1] }] }
    expect((await call(`/api/admin/lms/courses/${curriculum.course.id}/order`, { method: 'PUT', cookie, body: stale })).status).toBe(409)
    const other = await sampleCourse(cookie, 'fiqih')
    const foreign = { topics: [{ id: b.id, lessons: [a2, b1, lessons(other)[0]!.id] }, { id: a.id, lessons: [a1] }] }
    expect((await call(`/api/admin/lms/courses/${curriculum.course.id}/order`, { method: 'PUT', cookie, body: foreign })).status).toBe(409)
  })

  it('sets many durations at once, skipping lessons of other courses', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const other = await sampleCourse(cookie, 'fiqih')
    const [a1, a2] = lessons(curriculum) as [Lesson, Lesson]
    const foreign = lessons(other)[0]!
    const url = `/api/admin/lms/courses/${curriculum.course.id}/durations`
    const response = await call(url, { method: 'PUT', cookie, body: { durations: [{ id: a1.id, seconds: 65 }, { id: a2.id, seconds: 0 }, { id: foreign.id, seconds: 9 }] } })
    expect(response.status).toBe(200)
    expect(lessons(await response.json<Curriculum>()).slice(0, 2).map((lesson) => lesson.duration_seconds)).toEqual([65, 0])
    expect((await database(env).lmsGetLesson(foreign.id))?.duration_seconds).toBe(foreign.duration_seconds)
    expect((await call(url, { method: 'PUT', cookie, body: { durations: [{ id: a1.id, seconds: -1 }] } })).status).toBe(400)
    expect((await call(url, { method: 'PUT', cookie, body: { durations: [] } })).status).toBe(400)
    expect((await call('/api/admin/lms/courses/999999/durations', { method: 'PUT', cookie, body: { durations: [{ id: a1.id, seconds: 1 }] } })).status).toBe(404)
    expect((await call(url, { method: 'PUT', cookie: await member(cookie), body: { durations: [{ id: a1.id, seconds: 1 }] } })).status).toBe(403)
  })

  it('appends imported rows to the topic of the same title', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const response = await call(`/api/admin/lms/courses/${curriculum.course.id}/import`, { method: 'POST', cookie, body: { topics: [
      { title: 'B', lessons: [{ title: 'b2', video_url: '', duration_seconds: null }] },
      { title: 'C', lessons: [{ title: 'c1', video_url: '', duration_seconds: null }] },
    ] } })
    expect(shape(await response.json<Curriculum>())).toEqual(['A:a1,a2', 'B:b1,b2', 'C:c1'])
  })

  it('deletes a topic with its lessons, and a course with everything under it', async () => {
    const cookie = await admin()
    const curriculum = await sampleCourse(cookie)
    const removed = await call(`/api/admin/lms/topics/${curriculum.topics[0]!.id}`, { method: 'DELETE', cookie })
    expect(shape(await removed.json<Curriculum>())).toEqual(['B:b1'])
    expect((await call(`/api/admin/lms/courses/${curriculum.course.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/lms/courses/${curriculum.course.id}`, { cookie })).status).toBe(404)
    expect((await call(`/api/admin/lms/lessons/${lessons(curriculum)[2]!.id}`, { cookie })).status).toBe(404)
  })
})

describe('pure helpers', () => {
  it('makes slugs and reads YouTube ids', () => {
    expect(slugify('Belajar Tajwid: Dasar!')).toBe('belajar-tajwid-dasar')
    expect(slugify('Ṣalāh  & Zakāh')).toBe('salah-zakah')
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?si=x')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
  })

  it('reads a duration from a watch page', () => {
    expect(durationFromWatchPage('..."lengthSeconds":"754"...')).toBe(754)
    expect(durationFromWatchPage('"approxDurationMs":"61500"')).toBe(62)
    expect(durationFromWatchPage('"duration":"PT1H2M3S"')).toBe(3723)
    expect(durationFromWatchPage('nothing')).toBeNull()
  })

  it('groups pasted rows by topic and reports bad cells', () => {
    const rows = [
      { topic: 'Dasar', title: 'Pengantar', video_url: 'https://youtu.be/aaaaaaaaaaa', duration: '12:30' },
      { topic: 'Lanjut', title: 'Idgham', video_url: '', duration: '' },
      { topic: 'Dasar', title: 'Makhraj', video_url: 'https://youtu.be/bbbbbbbbbbb', duration: '1:02:03' },
      { topic: '', title: 'Tanpa topik', video_url: '', duration: '' },
      { topic: 'Lanjut', title: 'Iqlab', video_url: 'http://x.test', duration: '12:99' },
    ]
    const result = groupImport(rows)
    expect(result.topics).toEqual([
      { title: 'Dasar', lessons: [{ title: 'Pengantar', video_url: 'https://youtu.be/aaaaaaaaaaa', duration_seconds: 750 }, { title: 'Makhraj', video_url: 'https://youtu.be/bbbbbbbbbbb', duration_seconds: 3723 }] },
      { title: 'Lanjut', lessons: [{ title: 'Idgham', video_url: '', duration_seconds: null }] },
    ])
    expect(result.issues).toEqual([
      { row: 3, field: 'topic', message: 'Topik kosong.' },
      { row: 4, field: 'video_url', message: 'URL video harus diawali https://.' },
      { row: 4, field: 'duration', message: 'Pakai j:mm:dd, m:dd, atau detik.' },
    ])
  })
})
