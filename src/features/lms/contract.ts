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
export type CourseSummary = Omit<Course, 'description'> & { lesson_count: number; duration_seconds: number; first_video_url: string | null }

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

/** Rows pasted from a spreadsheet, grouped by topic (groupImport). */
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

/** `{ durations: [{ id, seconds }, ...] }`: lesson durations to set, at most one import's worth. */
export function parseDurations(value: unknown): { id: number; seconds: number }[] | null {
  const items = record(value)?.durations
  if (!Array.isArray(items) || items.length === 0 || items.length > LMS_LIMITS.importLessons) return null
  const result: { id: number; seconds: number }[] = []
  for (const raw of items) {
    const item = record(raw)
    const seconds = duration(item?.seconds)
    if (!item || !id(item.id) || typeof seconds !== 'number') return null
    result.push({ id: item.id, seconds })
  }
  return result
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
 * Rows pasted from a spreadsheet and mapped to columns by the starter's PasteImport (`topic`, `title`, `video_url`,
 * `duration`), grouped by topic in the order each topic first appears. `issues` name the row and the field, as
 * PasteImport shows them. Behaviour from the reference app's parser (src/lib/parse-spreadsheet.ts).
 */
export function groupImport(records: Record<string, string>[]): { topics: ImportTopic[]; issues: { row: number; field?: string; message: string }[] } {
  const issues: { row: number; field?: string; message: string }[] = []
  const topics = new Map<string, ImportTopic>()
  records.forEach((record, row) => {
    const topic = (record.topic ?? '').trim()
    const title = (record.title ?? '').trim()
    const video_url = (record.video_url ?? '').trim()
    const duration_seconds = parseDurationText(record.duration ?? '')
    const before = issues.length
    if (!topic) issues.push({ row, field: 'topic', message: 'Topik kosong.' })
    else if (topic.length > LMS_LIMITS.title) issues.push({ row, field: 'topic', message: `Maksimal ${LMS_LIMITS.title} karakter.` })
    if (!title) issues.push({ row, field: 'title', message: 'Judul pelajaran kosong.' })
    else if (title.length > LMS_LIMITS.title) issues.push({ row, field: 'title', message: `Maksimal ${LMS_LIMITS.title} karakter.` })
    if (video_url && !/^https:\/\/\S+$/.test(video_url)) issues.push({ row, field: 'video_url', message: 'URL video harus diawali https://.' })
    if (duration_seconds === undefined) issues.push({ row, field: 'duration', message: 'Pakai j:mm:dd, m:dd, atau detik.' })
    if (issues.length !== before) return
    const group = topics.get(topic) ?? { title: topic, lessons: [] }
    group.lessons.push({ title, video_url, duration_seconds: duration_seconds ?? null })
    topics.set(topic, group)
  })
  return { topics: [...topics.values()], issues }
}

// ---- One-time import from the old site (docs/lms/SPEC.md §6, scripts/lms-import.ts)

export type BundleLesson = { slug: string; title: string; content: string; video_url: string; duration_seconds: number | null }
export type BundleCourse = CourseInput & { created_at: string; topics: { title: string; lessons: BundleLesson[] }[] }
export type ImportBundle = {
  courses: BundleCourse[]
  enrollments: { username: string; course: string; enrolled_at: string }[]
  completions: { username: string; course: string; lesson: string; completed_at: string }[]
  notes: { username: string; course: string; lesson: string; note: string; updated_at: string }[]
}
export type ImportResult = { courses: number; topics: number; lessons: number; enrollments: number; completions: number; notes: number }

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const time = (value: unknown) => (typeof value === 'string' && TIME.test(value) ? value : null)
const username = (value: unknown) => (typeof value === 'string' && value.length >= 1 && value.length <= 254 ? value : null)

/**
 * Checks a whole bundle; returns an Indonesian message naming the first problem, or the bundle. Course slugs are unique,
 * lesson slugs unique per course, and every enrollment, completion and note names a course (and lesson) of the bundle.
 */
export function parseBundle(value: unknown): ImportBundle | string {
  const body = record(value)
  if (!body || !Array.isArray(body.courses) || !Array.isArray(body.enrollments) || !Array.isArray(body.completions) || !Array.isArray(body.notes)) return 'Format impor tidak dikenali.'
  const courses: BundleCourse[] = []
  const lessonSlugs = new Map<string, Set<string>>()
  for (const raw of body.courses) {
    const course = parseCourse(raw)
    const created_at = time(record(raw)?.created_at)
    const topics = record(raw)?.topics
    if (!course || !created_at || !Array.isArray(topics)) return `Kursus tidak valid: ${String(record(raw)?.slug ?? '?')}.`
    if (lessonSlugs.has(course.slug)) return `Slug kursus ganda: ${course.slug}.`
    const slugs = new Set<string>()
    const parsedTopics: BundleCourse['topics'] = []
    for (const rawTopic of topics) {
      const title = parseTopicTitle(rawTopic)
      const lessons = record(rawTopic)?.lessons
      if (title === null || !Array.isArray(lessons)) return `Topik tidak valid di kursus ${course.slug}.`
      const parsedLessons: BundleLesson[] = []
      for (const rawLesson of lessons) {
        const lesson = parseLesson(rawLesson)
        if (!lesson || !lesson.slug) return `Pelajaran tidak valid di kursus ${course.slug}: ${String(record(rawLesson)?.slug ?? '?')}.`
        if (slugs.has(lesson.slug)) return `Slug pelajaran ganda di kursus ${course.slug}: ${lesson.slug}.`
        slugs.add(lesson.slug)
        parsedLessons.push(lesson)
      }
      parsedTopics.push({ title, lessons: parsedLessons })
    }
    lessonSlugs.set(course.slug, slugs)
    courses.push({ ...course, created_at, topics: parsedTopics })
  }
  const enrollments: ImportBundle['enrollments'] = []
  for (const raw of body.enrollments) {
    const item = record(raw)
    const user = username(item?.username), course = item?.course, enrolled_at = time(item?.enrolled_at)
    if (!user || typeof course !== 'string' || !lessonSlugs.has(course) || !enrolled_at) return 'Pendaftaran kursus tidak valid.'
    enrollments.push({ username: user, course, enrolled_at })
  }
  const enrolled = new Set(enrollments.map((item) => `${item.username.toLowerCase()} ${item.course}`))
  const lessonRef = (item: Record<string, unknown> | null) => {
    const user = username(item?.username), course = item?.course, lesson = item?.lesson
    return user && typeof course === 'string' && typeof lesson === 'string' && lessonSlugs.get(course)?.has(lesson) && enrolled.has(`${user.toLowerCase()} ${course}`)
      ? { username: user, course, lesson } : null
  }
  const completions: ImportBundle['completions'] = []
  for (const raw of body.completions) {
    const ref = lessonRef(record(raw)), completed_at = time(record(raw)?.completed_at)
    if (!ref || !completed_at) return 'Data selesai tidak valid (pelajaran atau pendaftarannya tidak ada di impor).'
    completions.push({ ...ref, completed_at })
  }
  const notes: ImportBundle['notes'] = []
  for (const raw of body.notes) {
    const ref = lessonRef(record(raw)), updated_at = time(record(raw)?.updated_at), note = parseNote(raw)
    if (!ref || !updated_at || note === null) return 'Catatan tidak valid (pelajaran atau pendaftarannya tidak ada di impor).'
    if (note) notes.push({ ...ref, note, updated_at })
  }
  return { courses, enrollments, completions, notes }
}
