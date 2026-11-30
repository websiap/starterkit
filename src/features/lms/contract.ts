// Shared by client and server: no React, Hono, or database imports.

export type CourseStatus = 'draft' | 'published'

export type Course = {
  id: number
  slug: string
  title: string
  description: string
  image_url: string
  status: CourseStatus
  created_at: string
  updated_at: string
}

/** A course in a list: with its size, without the description. */
export type CourseSummary = Omit<Course, 'description'> & { lesson_count: number; duration_seconds: number }

export type CourseInput = Pick<Course, 'slug' | 'title' | 'description' | 'image_url' | 'status'>

/** A lesson in a curriculum: everything but the (possibly long) content. */
export type LessonSummary = {
  id: number
  topic_id: number
  slug: string
  title: string
  video_url: string
  duration_seconds: number | null
  position: number
}

export type Lesson = LessonSummary & { course_id: number; content: string }

export type Topic = { id: number; title: string; position: number; lessons: LessonSummary[] }

export type Curriculum = { course: Course; topics: Topic[] }

export type LessonInput = {
  title: string
  /** Empty: made from the title, made unique in the course. */
  slug: string
  content: string
  video_url: string
  duration_seconds: number | null
}

/** The whole order of a course: every topic once, each with every one of its lessons once (a lesson may move). */
export type CurriculumOrder = { id: number; lessons: number[] }[]

/** Rows pasted from a spreadsheet, grouped by topic (parseSpreadsheet). */
export type ImportTopic = { title: string; lessons: { title: string; video_url: string; duration_seconds: number | null }[] }

/** A member's state in one course. `enrolled` false: `completed` is empty. */
export type CourseState = { enrolled: boolean; completed: number[] }

/** A course on "Kursus saya". `next_lesson` is the first lesson not completed (null when all are done). */
export type MyCourse = {
  id: number; slug: string; title: string; image_url: string; enrolled_at: string
  lesson_count: number; completed_count: number; next_lesson: string | null; first_lesson: string | null
}

/** The counts on the admin dashboard. */
export type Dashboard = { courses: number; published: number; lessons: number; members: number; enrollments: number }

export const LMS_LIMITS = {
  title: 200, slug: 120, description: 20_000, imageUrl: 200_000, content: 100_000, videoUrl: 500, note: 20_000,
  importLessons: 1_000,
} as const

const SLUG = /^[a-z0-9-]+$/
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const text = (value: unknown, max: number, required = false): string | null => {
  if (typeof value !== 'string') return value === undefined && !required ? '' : null
  const trimmed = value.trim()
  return (required && !trimmed) || trimmed.length > max ? null : trimmed
}

/** `Belajar Tajwid: Dasar!` → `belajar-tajwid-dasar`. Empty when the title has no letter or digit. */
export function slugify(title: string): string {
  return title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '')
}

export const validSlug = (slug: string) => slug.length >= 1 && slug.length <= LMS_LIMITS.slug && SLUG.test(slug)

/** An image is an https URL or (from the import) a `data:image/...` URI. */
const validImage = (url: string) => url === '' || /^https:\/\/\S+$/.test(url) || /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(url)

export function parseCourse(value: unknown): CourseInput | null {
  const body = record(value)
  if (!body) return null
  const title = text(body.title, LMS_LIMITS.title, true)
  const slug = text(body.slug, LMS_LIMITS.slug, true)
  const description = text(body.description, LMS_LIMITS.description)
  const image_url = text(body.image_url, LMS_LIMITS.imageUrl)
  const status = body.status
  if (title === null || slug === null || !validSlug(slug) || description === null || image_url === null || !validImage(image_url)) return null
  if (status !== 'draft' && status !== 'published') return null
  return { title, slug, description, image_url, status }
}

export function parseTopicTitle(value: unknown): string | null {
  return text(record(value)?.title, LMS_LIMITS.title, true)
}

/** The 11-character id of a YouTube video URL (watch, youtu.be, embed, shorts, live), or null. */
export function youtubeId(url: string): string | null {
  const match = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/.exec(url.trim())
  return match?.[1] ?? null
}

const duration = (value: unknown): number | null | undefined =>
  value === null || value === undefined || value === '' ? null
    : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 100 * 3600 ? value : undefined

const videoUrl = (value: unknown): string | null => {
  const url = text(value, LMS_LIMITS.videoUrl)
  return url === null || (url !== '' && !/^https:\/\/\S+$/.test(url)) ? null : url
}

export function parseLesson(value: unknown): LessonInput | null {
  const body = record(value)
  if (!body) return null
  const title = text(body.title, LMS_LIMITS.title, true)
  const slug = text(body.slug, LMS_LIMITS.slug)
  const content = text(body.content, LMS_LIMITS.content)
  const video_url = videoUrl(body.video_url)
  const duration_seconds = duration(body.duration_seconds)
  if (title === null || slug === null || (slug !== '' && !validSlug(slug)) || content === null || video_url === null || duration_seconds === undefined) return null
  return { title, slug, content, video_url, duration_seconds }
}

const id = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function parseOrder(value: unknown): CurriculumOrder | null {
  const topics = record(value)?.topics
  if (!Array.isArray(topics) || topics.length > 500) return null
  const order: CurriculumOrder = []
  for (const item of topics) {
    const topic = record(item)
    if (!topic || !id(topic.id) || !Array.isArray(topic.lessons) || !topic.lessons.every(id)) return null
    order.push({ id: topic.id, lessons: topic.lessons as number[] })
  }
  return order
}

/** `{ done: true | false }`. */
export function parseDone(value: unknown): boolean | null {
  const done = record(value)?.done
  return typeof done === 'boolean' ? done : null
}

/** `{ note }`, trimmed; empty removes the note. */
export function parseNote(value: unknown): string | null {
  const note = record(value)?.note
  return typeof note === 'string' && note.length <= LMS_LIMITS.note ? note.trim() : null
}

export function parseImport(value: unknown): ImportTopic[] | null {
  const topics = record(value)?.topics
  if (!Array.isArray(topics) || topics.length === 0) return null
  const result: ImportTopic[] = []
  let count = 0
  for (const item of topics) {
    const topic = record(item)
    const title = text(topic?.title, LMS_LIMITS.title, true)
    if (!topic || title === null || !Array.isArray(topic.lessons) || topic.lessons.length === 0) return null
    const lessons: ImportTopic['lessons'] = []
    for (const raw of topic.lessons) {
      const lesson = record(raw)
      const lessonTitle = text(lesson?.title, LMS_LIMITS.title, true)
      const video_url = videoUrl(lesson?.video_url)
      const duration_seconds = duration(lesson?.duration_seconds)
      if (lessonTitle === null || video_url === null || duration_seconds === undefined) return null
      lessons.push({ title: lessonTitle, video_url, duration_seconds })
    }
    count += lessons.length
    if (count > LMS_LIMITS.importLessons) return null
    result.push({ title, lessons })
  }
  return result
}

/** `5025` → `1:23:45`, `65` → `1:05`. */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** `5025` → `1 jam 24 menit`, for course totals. */
export function formatTotal(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? (m ? `${h} jam ${m} menit` : `${h} jam`) : `${m} menit`
}

/** `1:23:45`, `23:45`, or `45` (seconds) → seconds. Empty → null. Anything else → undefined. */
export function parseDurationText(raw: string): number | null | undefined {
  const value = raw.trim()
  if (!value) return null
  if (!/^\d+(:\d{1,2}){0,2}$/.test(value)) return undefined
  const parts = value.split(':').map(Number)
  if (parts.slice(1).some((part) => part > 59)) return undefined
  return parts.reduce((total, part) => total * 60 + part, 0)
}

/**
 * Rows copied from a spreadsheet (tab-separated): topic, lesson title, YouTube URL, duration. A header row is skipped.
 * When a row has a YouTube URL in another column, the title is the cell before it. Rows of one topic are grouped in
 * the order the topic first appears. Ported from the reference app (src/lib/parse-spreadsheet.ts).
 */
export function parseSpreadsheet(input: string): { topics: ImportTopic[]; errors: string[]; lessons: number } {
  const lines = input.split(/\r?\n/).map((line, index) => ({ line, number: index + 1 })).filter(({ line }) => line.trim() !== '')
  if (!lines.length) return { topics: [], errors: ['Data kosong. Tempel baris dari spreadsheet.'], lessons: 0 }
  const header = ['topic', 'topik', 'lesson', 'lesson_title', 'pelajaran', 'judul', 'youtube', 'youtube_url', 'url', 'video', 'duration', 'durasi']
  if (lines[0]!.line.split('\t').some((cell) => header.includes(cell.trim().toLowerCase()))) lines.shift()
  const errors: string[] = []
  const topics = new Map<string, ImportTopic>()
  for (const { line, number } of lines) {
    const cells = line.split('\t').map((cell) => cell.trim())
    if (cells.length < 2) { errors.push(`Baris ${number}: kolom tidak lengkap.`); continue }
    const urlAt = cells.findIndex((cell, index) => index > 0 && youtubeId(cell) !== null)
    const at = urlAt > 0 ? { title: urlAt - 1, url: urlAt, duration: urlAt + 1 } : { title: 1, url: 2, duration: 3 }
    const topic = cells[0]!
    const title = cells[at.title] ?? ''
    const video_url = cells[at.url] ?? ''
    const duration_seconds = parseDurationText(cells[at.duration] ?? '')
    if (!topic) { errors.push(`Baris ${number}: topik kosong.`); continue }
    if (!title || at.title === 0) { errors.push(`Baris ${number}: judul pelajaran kosong.`); continue }
    if (topic.length > LMS_LIMITS.title || title.length > LMS_LIMITS.title) { errors.push(`Baris ${number}: judul lebih dari ${LMS_LIMITS.title} karakter.`); continue }
    if (video_url && !/^https:\/\/\S+$/.test(video_url)) { errors.push(`Baris ${number}: URL video harus https.`); continue }
    if (duration_seconds === undefined) { errors.push(`Baris ${number}: durasi "${cells[at.duration]}" tidak dikenali (pakai j:mm:dd atau m:dd).`); continue }
    const group = topics.get(topic) ?? { title: topic, lessons: [] }
    group.lessons.push({ title, video_url, duration_seconds })
    topics.set(topic, group)
  }
  const list = [...topics.values()]
  return { topics: list, errors, lessons: list.reduce((sum, topic) => sum + topic.lessons.length, 0) }
}
