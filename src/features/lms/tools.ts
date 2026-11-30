import { defineTool, toolError, type ToolConsent, type ToolSchema } from '@/server/tool'
import {
  LMS_LIMITS, parseCourse, parseLesson, parseOrder, parseTopicTitle, slugify,
  type Course, type CourseInput, type CourseSummary, type Curriculum, type CurriculumOrder, type Dashboard, type Lesson, type LessonInput,
} from './contract'

// Tools of the lms plugin (docs/mcp/SPEC.md 5), for admins only: an AI app manages courses and their curriculum with
// the same RPC methods as the admin routes in routes/api/admin/lms. Updates are partial: fields left out keep their
// value. Members get none of these tools.

const STATUSES = ['draft', 'published'] as const
const nullable = (type: string) => ({ anyOf: [{ type }, { type: 'null' }] })
const object = (properties: Record<string, unknown>, required = Object.keys(properties)): ToolSchema =>
  ({ type: 'object', properties, required, additionalProperties: false })

const courseProperties = {
  id: { type: 'integer' }, slug: { type: 'string' }, title: { type: 'string' }, image_url: { type: 'string' },
  status: { type: 'string', enum: STATUSES }, created_at: { type: 'string' }, updated_at: { type: 'string' },
}
const courseSchema = object({ ...courseProperties, description: { type: 'string' } })
const summarySchema = object({ ...courseProperties, lesson_count: { type: 'integer' }, duration_seconds: { type: 'integer' }, first_video_url: nullable('string') })
const lessonProperties = {
  id: { type: 'integer' }, topic_id: { type: 'integer' }, slug: { type: 'string' }, title: { type: 'string' },
  video_url: { type: 'string' }, duration_seconds: nullable('integer'), position: { type: 'integer' },
}
const lessonSchema = object({ ...lessonProperties, course_id: { type: 'integer' }, content: { type: 'string' } })
const curriculumSchema = object({
  course: courseSchema,
  topics: { type: 'array', items: object({ id: { type: 'integer' }, title: { type: 'string' }, position: { type: 'integer' }, lessons: { type: 'array', items: object(lessonProperties) } }) },
})

const id = (description: string) => ({ type: 'integer', minimum: 1, description })
const courseFields = {
  title: { type: 'string', minLength: 1, maxLength: LMS_LIMITS.title, description: 'Course title.' },
  slug: { type: 'string', pattern: '^[a-z0-9-]+$', maxLength: LMS_LIMITS.slug, description: 'URL part: /courses/<slug>. Changing it breaks old links.' },
  description: { type: 'string', maxLength: LMS_LIMITS.description, description: 'Markdown description shown on the course page.' },
  image_url: { type: 'string', maxLength: LMS_LIMITS.imageUrl, description: 'https image URL; empty uses the first video\'s thumbnail.' },
  status: { type: 'string', enum: STATUSES, description: '"draft" is visible to admins only; "published" shows the course in the public catalog.' },
}
const lessonFields = {
  title: { type: 'string', minLength: 1, maxLength: LMS_LIMITS.title, description: 'Lesson title.' },
  slug: { type: 'string', pattern: '^[a-z0-9-]*$', maxLength: LMS_LIMITS.slug, description: 'URL part, unique in the course; empty makes one from the title. Changing it breaks old links.' },
  content: { type: 'string', maxLength: LMS_LIMITS.content, description: 'Markdown shown under the video.' },
  video_url: { type: 'string', maxLength: LMS_LIMITS.videoUrl, description: 'YouTube https URL, or empty for a text lesson.' },
  duration_seconds: { ...nullable('integer'), description: 'Video length in seconds, or null.' },
}

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
const args = (value: unknown) => value as Record<string, unknown>
const parseId = (value: unknown) => (isId(args(value).id) ? { id: args(value).id as number } : null)
/** An id plus the other fields as given; `run` merges them over the stored record and validates the result. */
const parseIdAndFields = (value: unknown) => {
  const { id, ...fields } = args(value)
  return isId(id) ? { id, fields } : null
}

const missing = (what: 'Kursus' | 'Topik' | 'Pelajaran') => toolError('not_found', `${what} tidak ditemukan.`)
const slugTaken = (what: 'kursus' | 'pelajaran') => toolError('slug_taken', `Slug sudah dipakai ${what} lain.`)
const invalid = (message: string) => toolError('invalid_input', message)
const COURSE_INVALID = 'Data kursus tidak valid: judul wajib, slug huruf kecil/angka/tanda hubung, status draft atau published, gambar URL https.'
const LESSON_INVALID = 'Data pelajaran tidak valid: judul wajib, slug huruf kecil/angka/tanda hubung, URL video https, durasi dalam detik.'

/** The consent page's words for these tools (`ToolConsent`). */
export const consent: ToolConsent = {
  read: 'Membaca semua kursus (termasuk draf), kurikulum, dan ringkasan dashboard.',
  write: 'Membuat, mengubah, menerbitkan, dan menghapus kursus, topik, dan pelajaran.',
}

export default {
  'lms.dashboard': defineTool<Record<string, never>, Dashboard>({
    description: 'Counts for the admin dashboard: courses, published courses, lessons, members, enrollments. Read-only.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: object({ courses: { type: 'integer' }, published: { type: 'integer' }, lessons: { type: 'integer' }, members: { type: 'integer' }, enrollments: { type: 'integer' } }),
    parse: () => ({}),
    run: async (db) => ({ data: await db.lmsDashboard() }),
  }),

  'lms.courses_list': defineTool<Record<string, never>, { items: CourseSummary[] }>({
    description: 'List every course, drafts included, with lesson count and total duration (seconds). Read-only.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: object({ items: { type: 'array', items: summarySchema } }),
    parse: () => ({}),
    run: async (db) => ({ data: { items: await db.lmsListCourses(true) } }),
  }),

  'lms.course_get': defineTool<{ id: number }, Curriculum>({
    description: 'Read one course with its curriculum: topics in order, each with its lessons in order (without lesson content). Read-only.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: id('Course ID.') }),
    outputSchema: curriculumSchema,
    parse: parseId,
    async run(db, _user, { id }) {
      const curriculum = await db.lmsCurriculum(id)
      return curriculum ? { data: curriculum } : missing('Kursus')
    },
  }),

  'lms.lesson_get': defineTool<{ id: number }, Lesson>({
    description: 'Read one lesson with its markdown content. Read-only.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: id('Lesson ID.') }),
    outputSchema: lessonSchema,
    parse: parseId,
    async run(db, _user, { id }) {
      const lesson = await db.lmsGetLesson(id)
      return lesson ? { data: lesson } : missing('Pelajaran')
    },
  }),

  'lms.course_create': defineTool<CourseInput, Course>({
    description: 'Create a course. Without a slug one is made from the title. Status defaults to "draft"; "published" puts it in the public catalog at once. Not idempotent.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: false },
    inputSchema: object(courseFields, ['title']),
    outputSchema: courseSchema,
    parse: (value) => parseCourse({ description: '', image_url: '', status: 'draft', ...args(value), slug: args(value).slug ?? slugify(String(args(value).title ?? '')) }),
    async run(db, _user, input) {
      const course = await db.lmsCreateCourse(input)
      return 'error' in course ? slugTaken('kursus') : { data: course }
    },
  }),

  'lms.course_update': defineTool<{ id: number; fields: Record<string, unknown> }, Course>({
    description: 'Change a course: only the fields given change. Setting status to "published" makes it public; changing the slug breaks old links.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: true },
    inputSchema: object({ id: id('Course ID.'), ...courseFields }, ['id']),
    outputSchema: courseSchema,
    parse: parseIdAndFields,
    async run(db, _user, { id, fields }) {
      const current = await db.lmsCurriculum(id)
      if (!current) return missing('Kursus')
      const input = parseCourse({ ...current.course, ...fields })
      if (!input) return invalid(COURSE_INVALID)
      const course = await db.lmsUpdateCourse(id, input)
      return !course ? missing('Kursus') : 'error' in course ? slugTaken('kursus') : { data: course }
    },
  }),

  'lms.course_delete': defineTool<{ id: number }, { deleted: true }>({
    description: 'Delete a course permanently, with all its topics and lessons and every member\'s enrollment, progress and notes in it. Cannot be undone.',
    kind: 'write', access: 'admin', hints: { destructive: true, idempotent: true },
    inputSchema: object({ id: id('Course ID.') }),
    outputSchema: object({ deleted: { type: 'boolean', enum: [true] } }),
    parse: parseId,
    async run(db, _user, { id }) {
      return (await db.lmsDeleteCourse(id)) ? { data: { deleted: true } } : missing('Kursus')
    },
  }),

  'lms.topic_create': defineTool<{ course_id: number; title: string }, Curriculum>({
    description: 'Add a topic at the end of a course\'s curriculum. Answers the whole curriculum. Not idempotent.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: false },
    inputSchema: object({ course_id: id('Course ID.'), title: courseFields.title }),
    outputSchema: curriculumSchema,
    parse: (value) => {
      const title = parseTopicTitle(value)
      return isId(args(value).course_id) && title ? { course_id: args(value).course_id as number, title } : null
    },
    async run(db, _user, { course_id, title }) {
      const curriculum = await db.lmsCreateTopic(course_id, title)
      return curriculum ? { data: curriculum } : missing('Kursus')
    },
  }),

  'lms.topic_rename': defineTool<{ id: number; title: string }, Curriculum>({
    description: 'Rename a topic. Answers the whole curriculum.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: true },
    inputSchema: object({ id: id('Topic ID.'), title: courseFields.title }),
    outputSchema: curriculumSchema,
    parse: (value) => {
      const title = parseTopicTitle(value)
      return isId(args(value).id) && title ? { id: args(value).id as number, title } : null
    },
    async run(db, _user, { id, title }) {
      const curriculum = await db.lmsRenameTopic(id, title)
      return curriculum ? { data: curriculum } : missing('Topik')
    },
  }),

  'lms.topic_delete': defineTool<{ id: number }, Curriculum>({
    description: 'Delete a topic permanently, with its lessons and every member\'s progress and notes on them. Cannot be undone. Answers the curriculum.',
    kind: 'write', access: 'admin', hints: { destructive: true, idempotent: true },
    inputSchema: object({ id: id('Topic ID.') }),
    outputSchema: curriculumSchema,
    parse: parseId,
    async run(db, _user, { id }) {
      const curriculum = await db.lmsDeleteTopic(id)
      return curriculum ? { data: curriculum } : missing('Topik')
    },
  }),

  'lms.lesson_create': defineTool<LessonInput & { topic_id: number }, Lesson>({
    description: 'Add a lesson at the end of a topic. Without a slug one is made from the title. Visible at once if the course is published. Not idempotent.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: false },
    inputSchema: object({ topic_id: id('Topic ID.'), ...lessonFields }, ['topic_id', 'title']),
    outputSchema: lessonSchema,
    parse: (value) => {
      const { topic_id, ...fields } = args(value)
      const input = parseLesson(fields)
      return isId(topic_id) && input ? { ...input, topic_id } : null
    },
    async run(db, _user, { topic_id, ...input }) {
      const saved = await db.lmsCreateLesson(topic_id, input)
      return !saved ? missing('Topik') : 'error' in saved ? slugTaken('pelajaran') : { data: saved.lesson }
    },
  }),

  'lms.lesson_update': defineTool<{ id: number; fields: Record<string, unknown> }, Lesson>({
    description: 'Change a lesson: only the fields given change (title, slug, content, video_url, duration_seconds). To move it, use lms.curriculum_reorder.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: true },
    inputSchema: object({ id: id('Lesson ID.'), ...lessonFields }, ['id']),
    outputSchema: lessonSchema,
    parse: parseIdAndFields,
    async run(db, _user, { id, fields }) {
      const current = await db.lmsGetLesson(id)
      if (!current) return missing('Pelajaran')
      const input = parseLesson({ ...current, ...fields })
      if (!input) return invalid(LESSON_INVALID)
      const saved = await db.lmsUpdateLesson(id, input)
      return !saved ? missing('Pelajaran') : 'error' in saved ? slugTaken('pelajaran') : { data: saved.lesson }
    },
  }),

  'lms.lesson_delete': defineTool<{ id: number }, Curriculum>({
    description: 'Delete a lesson permanently, with every member\'s progress and notes on it. Cannot be undone. Answers the curriculum.',
    kind: 'write', access: 'admin', hints: { destructive: true, idempotent: true },
    inputSchema: object({ id: id('Lesson ID.') }),
    outputSchema: curriculumSchema,
    parse: parseId,
    async run(db, _user, { id }) {
      const curriculum = await db.lmsDeleteLesson(id)
      return curriculum ? { data: curriculum } : missing('Pelajaran')
    },
  }),

  'lms.curriculum_reorder': defineTool<{ course_id: number; topics: CurriculumOrder }, Curriculum>({
    description: 'Set the whole order of a course: every topic once, each listing every one of its lessons once, in the new order. A lesson may move to another topic. Read lms.course_get first; a stale or partial order is refused.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: true },
    inputSchema: object({
      course_id: id('Course ID.'),
      topics: { type: 'array', items: object({ id: id('Topic ID.'), lessons: { type: 'array', items: id('Lesson ID.') } }) },
    }),
    outputSchema: curriculumSchema,
    parse: (value) => {
      const order = parseOrder(value)
      return isId(args(value).course_id) && order ? { course_id: args(value).course_id as number, topics: order } : null
    },
    async run(db, _user, { course_id, topics }) {
      const curriculum = await db.lmsReorder(course_id, topics)
      if (curriculum === 'mismatch') return toolError('conflict', 'Urutan tidak cocok dengan kurikulum sekarang. Baca ulang kursusnya, lalu kirim semua topik dan pelajaran.')
      return curriculum ? { data: curriculum } : missing('Kursus')
    },
  }),
}
