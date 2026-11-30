import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { Course, CourseSummary, Curriculum, Lesson } from '@/features/lms/contract'
import type { McpScope } from '@/features/mcp/contract'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller } from '@/server/tools'
import { call } from '../../../tests/helpers'
import { admin, member, sampleCourse, shape } from './testing'

// The lms tools through the real registry and Durable Object, as an MCP call runs them. Every one is admin only.

const BOTH: McpScope[] = ['mcp:read', 'mcp:write']
async function callerOf(cookie: string): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes: BOTH }
}
const run = (who: ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), who, name, args)
async function data<T>(who: ToolCaller, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}
const code = async (who: ToolCaller, name: string, args?: unknown) => {
  const outcome = await run(who, name, args)
  return outcome.ok ? 'ok' : outcome.code
}

describe('lms tools', () => {
  it('are for admins only', async () => {
    const cookie = await admin()
    const alice = await callerOf(await member(cookie))
    const lmsTools = [...tools.keys()].filter((id) => id.startsWith('lms.'))
    expect(lmsTools.length).toBeGreaterThan(10)
    for (const id of lmsTools) expect(tools.get(id)!.access).toBe('admin')
    expect(await code(alice, 'lms.courses_list')).toBe('forbidden')
    expect(await code(alice, 'lms.course_create', { title: 'X' })).toBe('forbidden')
  })

  it('reads courses, drafts included, and their curriculum, within the output schemas', async () => {
    const cookie = await admin()
    const boss = await callerOf(cookie)
    const course = await sampleCourse(cookie, 'tajwid', 'draft')
    const list = await data<{ items: CourseSummary[] }>(boss, 'lms.courses_list')
    expect(list.items.map((item) => item.slug)).toEqual(['tajwid'])
    const curriculum = await data<Curriculum>(boss, 'lms.course_get', { id: course.course.id })
    expect(shape(curriculum)).toEqual(['A:a1,a2', 'B:b1'])
    const lesson = await data<Lesson>(boss, 'lms.lesson_get', { id: curriculum.topics[0]!.lessons[0]!.id })
    expect(lesson.title).toBe('a1')
    expect((await data<{ courses: number }>(boss, 'lms.dashboard')).courses).toBe(1)
    expect(await code(boss, 'lms.course_get', { id: 999999 })).toBe('not_found')
  })

  it('builds a course, changes only the fields given, reorders, and deletes', async () => {
    const boss = await callerOf(await admin())
    const course = await data<Course>(boss, 'lms.course_create', { title: 'Fiqih Dasar' })
    expect(course).toMatchObject({ slug: 'fiqih-dasar', status: 'draft' })
    expect(await code(boss, 'lms.course_create', { title: 'Lain', slug: 'fiqih-dasar' })).toBe('slug_taken')
    expect(await code(boss, 'lms.course_create', { title: 'X', owner: 1 })).toBe('invalid_input')

    const published = await data<Course>(boss, 'lms.course_update', { id: course.id, status: 'published' })
    expect(published).toMatchObject({ title: 'Fiqih Dasar', slug: 'fiqih-dasar', status: 'published' })
    expect(await code(boss, 'lms.course_update', { id: course.id, slug: 'Bad Slug' })).toBe('invalid_input')

    let curriculum = await data<Curriculum>(boss, 'lms.topic_create', { course_id: course.id, title: 'Thaharah' })
    curriculum = await data<Curriculum>(boss, 'lms.topic_create', { course_id: course.id, title: 'Shalat' })
    const [thaharah, shalat] = curriculum.topics.map((topic) => topic.id) as [number, number]
    const wudhu = await data<Lesson>(boss, 'lms.lesson_create', { topic_id: thaharah, title: 'Wudhu', video_url: 'https://youtu.be/abcdefghijk', duration_seconds: 300 })
    const niat = await data<Lesson>(boss, 'lms.lesson_create', { topic_id: thaharah, title: 'Niat' })
    expect(wudhu).toMatchObject({ slug: 'wudhu', duration_seconds: 300, content: '' })

    const edited = await data<Lesson>(boss, 'lms.lesson_update', { id: wudhu.id, content: '**Rukun** wudhu', duration_seconds: null })
    expect(edited).toMatchObject({ title: 'Wudhu', video_url: 'https://youtu.be/abcdefghijk', content: '**Rukun** wudhu', duration_seconds: null })

    await data(boss, 'lms.topic_rename', { id: shalat, title: 'Shalat Fardhu' })
    curriculum = await data<Curriculum>(boss, 'lms.curriculum_reorder', { course_id: course.id, topics: [{ id: shalat, lessons: [niat.id] }, { id: thaharah, lessons: [wudhu.id] }] })
    expect(shape(curriculum)).toEqual(['Shalat Fardhu:Niat', 'Thaharah:Wudhu'])
    expect(await code(boss, 'lms.curriculum_reorder', { course_id: course.id, topics: [{ id: shalat, lessons: [] }, { id: thaharah, lessons: [wudhu.id] }] })).toBe('conflict')

    curriculum = await data<Curriculum>(boss, 'lms.lesson_delete', { id: niat.id })
    expect(shape(curriculum)).toEqual(['Shalat Fardhu:', 'Thaharah:Wudhu'])
    curriculum = await data<Curriculum>(boss, 'lms.topic_delete', { id: thaharah })
    expect(shape(curriculum)).toEqual(['Shalat Fardhu:'])
    expect(await data(boss, 'lms.course_delete', { id: course.id })).toEqual({ deleted: true })
    expect(await code(boss, 'lms.course_delete', { id: course.id })).toBe('not_found')
  })
})
