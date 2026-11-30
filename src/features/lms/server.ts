import { slugify, type Course, type CourseState, type Dashboard, type ImportBundle, type ImportResult, type MyCourse, type CourseInput, type CourseSummary, type Curriculum, type CurriculumOrder, type ImportTopic, type Lesson, type LessonInput, type LessonSummary, type Topic } from './contract'

// Runs inside the Db Durable Object. Courses, topics and lessons are managed by admins (the routes under /api/admin
// check the role); drafts are visible to admins only. Nothing here awaits, so each check and its write are atomic.

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
const COURSE = 'id, slug, title, description, image_url, status, created_at, updated_at'
const LESSON = 'id, topic_id, slug, title, video_url, duration_seconds, position'
const SUMMARY = `c.id, c.slug, c.title, c.image_url, c.status, c.created_at, c.updated_at,
  (SELECT count(*) FROM lms_lessons l WHERE l.course_id = c.id) AS lesson_count,
  (SELECT coalesce(sum(l.duration_seconds), 0) FROM lms_lessons l WHERE l.course_id = c.id) AS duration_seconds,
  (SELECT l.video_url FROM lms_lessons l JOIN lms_topics t ON t.id = l.topic_id WHERE l.course_id = c.id AND l.video_url <> ''
    ORDER BY t.position, l.position LIMIT 1) AS first_video_url`

export type SlugTaken = { error: 'slug' }
const slugTaken: SlugTaken = { error: 'slug' }

const one = <T>(cursor: SqlStorageCursor<Record<string, SqlStorageValue>>) => (cursor.toArray()[0] as T | undefined) ?? null

// ---- Courses

/** Every course for an admin; published ones only otherwise. Newest first. */
export function listCourses(sql: SqlStorage, includeDrafts: boolean): CourseSummary[] {
  return sql.exec(`SELECT ${SUMMARY} FROM lms_courses c ${includeDrafts ? '' : `WHERE c.status = 'published'`} ORDER BY c.created_at DESC, c.id DESC`).toArray() as CourseSummary[]
}

export function getCourse(sql: SqlStorage, id: number): Course | null {
  return one<Course>(sql.exec(`SELECT ${COURSE} FROM lms_courses WHERE id = ?`, id))
}

const slugOwner = (sql: SqlStorage, slug: string) => one<{ id: number }>(sql.exec('SELECT id FROM lms_courses WHERE slug = ?', slug))?.id ?? null

export function createCourse(sql: SqlStorage, input: CourseInput): Course | SlugTaken {
  if (slugOwner(sql, input.slug) !== null) return slugTaken
  return one<Course>(sql.exec(`INSERT INTO lms_courses (slug, title, description, image_url, status) VALUES (?, ?, ?, ?, ?) RETURNING ${COURSE}`,
    input.slug, input.title, input.description, input.image_url, input.status))!
}

export function updateCourse(sql: SqlStorage, id: number, input: CourseInput): Course | SlugTaken | null {
  const owner = slugOwner(sql, input.slug)
  if (owner !== null && owner !== id) return slugTaken
  return one<Course>(sql.exec(`UPDATE lms_courses SET slug = ?, title = ?, description = ?, image_url = ?, status = ?, updated_at = ${NOW} WHERE id = ? RETURNING ${COURSE}`,
    input.slug, input.title, input.description, input.image_url, input.status, id))
}

/** Topics, lessons, enrollments, completions and notes go with it (ON DELETE CASCADE). */
export function deleteCourse(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM lms_courses WHERE id = ? RETURNING id', id).toArray().length !== 0
}

const touch = (sql: SqlStorage, courseId: number) => sql.exec(`UPDATE lms_courses SET updated_at = ${NOW} WHERE id = ?`, courseId)

// ---- Curriculum

function topicsOf(sql: SqlStorage, courseId: number): Topic[] {
  const topics = sql.exec<{ id: number; title: string; position: number }>('SELECT id, title, position FROM lms_topics WHERE course_id = ? ORDER BY position', courseId)
    .toArray().map((topic): Topic => ({ ...topic, lessons: [] }))
  const byId = new Map(topics.map((topic) => [topic.id, topic]))
  for (const lesson of sql.exec(`SELECT ${LESSON} FROM lms_lessons WHERE course_id = ? ORDER BY topic_id, position`, courseId).toArray() as LessonSummary[]) {
    byId.get(lesson.topic_id)?.lessons.push(lesson)
  }
  return topics
}

export function curriculum(sql: SqlStorage, courseId: number): Curriculum | null {
  const course = getCourse(sql, courseId)
  return course && { course, topics: topicsOf(sql, courseId) }
}

const nextTopicPosition = (sql: SqlStorage, courseId: number) =>
  sql.exec<{ p: number }>('SELECT coalesce(max(position) + 1, 0) AS p FROM lms_topics WHERE course_id = ?', courseId).one().p
const nextLessonPosition = (sql: SqlStorage, topicId: number) =>
  sql.exec<{ p: number }>('SELECT coalesce(max(position) + 1, 0) AS p FROM lms_lessons WHERE topic_id = ?', topicId).one().p
const courseOfTopic = (sql: SqlStorage, topicId: number) => one<{ course_id: number }>(sql.exec('SELECT course_id FROM lms_topics WHERE id = ?', topicId))?.course_id ?? null
const courseOfLesson = (sql: SqlStorage, lessonId: number) => one<{ course_id: number }>(sql.exec('SELECT course_id FROM lms_lessons WHERE id = ?', lessonId))?.course_id ?? null

export function createTopic(sql: SqlStorage, courseId: number, title: string): Curriculum | null {
  if (!getCourse(sql, courseId)) return null
  sql.exec('INSERT INTO lms_topics (course_id, title, position) VALUES (?, ?, ?)', courseId, title, nextTopicPosition(sql, courseId))
  touch(sql, courseId)
  return curriculum(sql, courseId)
}

export function renameTopic(sql: SqlStorage, topicId: number, title: string): Curriculum | null {
  const courseId = courseOfTopic(sql, topicId)
  if (courseId === null) return null
  sql.exec('UPDATE lms_topics SET title = ? WHERE id = ?', title, topicId)
  touch(sql, courseId)
  return curriculum(sql, courseId)
}

/** Its lessons go with it. */
export function deleteTopic(sql: SqlStorage, topicId: number): Curriculum | null {
  const courseId = courseOfTopic(sql, topicId)
  if (courseId === null) return null
  sql.exec('DELETE FROM lms_topics WHERE id = ?', topicId)
  touch(sql, courseId)
  return curriculum(sql, courseId)
}

/** The slug itself when free in the course, else `slug-2`, `slug-3`, ... (`except` is the lesson being renamed). */
function freeLessonSlug(sql: SqlStorage, courseId: number, slug: string, except?: number): string {
  const base = slug || 'pelajaran'
  // No LIKE: Durable Object SQLite refuses long patterns ("pattern too complex"), and slugs reach 120 characters.
  const taken = new Set(sql.exec<{ slug: string }>('SELECT slug FROM lms_lessons WHERE course_id = ? AND (slug = ? OR substr(slug, 1, ?) = ?) AND id IS NOT ?', courseId, base, base.length + 1, `${base}-`, except ?? null)
    .toArray().map((row) => row.slug))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}

function insertLesson(sql: SqlStorage, courseId: number, topicId: number, input: Omit<LessonInput, 'slug' | 'content'> & { slug?: string; content?: string }): number {
  const slug = freeLessonSlug(sql, courseId, input.slug || slugify(input.title))
  return sql.exec<{ id: number }>(`INSERT INTO lms_lessons (course_id, topic_id, slug, title, content, video_url, duration_seconds, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, courseId, topicId, slug, input.title, input.content ?? '', input.video_url, input.duration_seconds, nextLessonPosition(sql, topicId)).one().id
}

export type SavedLesson = { lesson: Lesson; curriculum: Curriculum }

export function createLesson(sql: SqlStorage, topicId: number, input: LessonInput): SavedLesson | SlugTaken | null {
  const courseId = courseOfTopic(sql, topicId)
  if (courseId === null) return null
  // An explicit slug must be free; an empty one is made from the title and numbered when taken.
  if (input.slug && freeLessonSlug(sql, courseId, input.slug) !== input.slug) return slugTaken
  const id = insertLesson(sql, courseId, topicId, input)
  touch(sql, courseId)
  return { lesson: getLesson(sql, id)!, curriculum: curriculum(sql, courseId)! }
}

export function getLesson(sql: SqlStorage, id: number): Lesson | null {
  return one<Lesson>(sql.exec(`SELECT ${LESSON}, course_id, content FROM lms_lessons WHERE id = ?`, id))
}

export function updateLesson(sql: SqlStorage, id: number, input: LessonInput): SavedLesson | SlugTaken | null {
  const current = getLesson(sql, id)
  if (!current) return null
  const slug = input.slug || current.slug
  if (freeLessonSlug(sql, current.course_id, slug, id) !== slug) return slugTaken
  sql.exec('UPDATE lms_lessons SET slug = ?, title = ?, content = ?, video_url = ?, duration_seconds = ? WHERE id = ?',
    slug, input.title, input.content, input.video_url, input.duration_seconds, id)
  touch(sql, current.course_id)
  return { lesson: getLesson(sql, id)!, curriculum: curriculum(sql, current.course_id)! }
}

export function deleteLesson(sql: SqlStorage, id: number): Curriculum | null {
  const courseId = courseOfLesson(sql, id)
  if (courseId === null) return null
  sql.exec('DELETE FROM lms_lessons WHERE id = ?', id)
  touch(sql, courseId)
  return curriculum(sql, courseId)
}

/**
 * Rewrites the order of a whole course: `order` must name every topic of the course once and every lesson once, each
 * under a topic of the course (a lesson may move to another topic). Returns 'mismatch' when it does not, so a stale
 * editor never loses a lesson. Positions are first moved out of the way (negative) because of the UNIQUE constraints.
 */
/** Sets the duration of lessons of the course; ids of other courses' lessons (or removed ones) are skipped. */
export function setDurations(sql: SqlStorage, courseId: number, durations: { id: number; seconds: number }[]): Curriculum | null {
  if (!getCourse(sql, courseId)) return null
  for (const { id, seconds } of durations) sql.exec('UPDATE lms_lessons SET duration_seconds = ? WHERE id = ? AND course_id = ?', seconds, id, courseId)
  touch(sql, courseId)
  return curriculum(sql, courseId)
}

export function reorder(sql: SqlStorage, courseId: number, order: CurriculumOrder): Curriculum | 'mismatch' | null {
  if (!getCourse(sql, courseId)) return null
  const topics = topicsOf(sql, courseId)
  const topicIds = topics.map((topic) => topic.id).sort((a, b) => a - b)
  const lessonIds = topics.flatMap((topic) => topic.lessons.map((lesson) => lesson.id)).sort((a, b) => a - b)
  const sameSet = (a: number[], b: number[]) => a.length === b.length && [...a].sort((x, y) => x - y).every((value, index) => value === b[index])
  if (!sameSet(order.map((topic) => topic.id), topicIds) || !sameSet(order.flatMap((topic) => topic.lessons), lessonIds)) return 'mismatch'
  sql.exec('UPDATE lms_topics SET position = -1 - position WHERE course_id = ?', courseId)
  sql.exec('UPDATE lms_lessons SET position = -1 - position WHERE course_id = ?', courseId)
  order.forEach((topic, topicPosition) => {
    sql.exec('UPDATE lms_topics SET position = ? WHERE id = ?', topicPosition, topic.id)
    topic.lessons.forEach((lessonId, lessonPosition) => sql.exec('UPDATE lms_lessons SET topic_id = ?, position = ? WHERE id = ?', topic.id, lessonPosition, lessonId))
  })
  touch(sql, courseId)
  return curriculum(sql, courseId)
}

/** Pasted rows: lessons are appended to the topic of the same title, or to a new topic at the end. */
export function importLessons(sql: SqlStorage, courseId: number, topics: ImportTopic[]): Curriculum | null {
  if (!getCourse(sql, courseId)) return null
  const existing = new Map(topicsOf(sql, courseId).map((topic) => [topic.title, topic.id]))
  for (const topic of topics) {
    let topicId = existing.get(topic.title)
    if (topicId === undefined) {
      topicId = sql.exec<{ id: number }>('INSERT INTO lms_topics (course_id, title, position) VALUES (?, ?, ?) RETURNING id', courseId, topic.title, nextTopicPosition(sql, courseId)).one().id
      existing.set(topic.title, topicId)
    }
    for (const lesson of topic.lessons) insertLesson(sql, courseId, topicId, lesson)
  }
  touch(sql, courseId)
  return curriculum(sql, courseId)
}

/** The counts on the admin dashboard. */
export function dashboard(sql: SqlStorage): Dashboard {
  return sql.exec<Dashboard>(`SELECT
    (SELECT count(*) FROM lms_courses) AS courses,
    (SELECT count(*) FROM lms_courses WHERE status = 'published') AS published,
    (SELECT count(*) FROM lms_lessons) AS lessons,
    (SELECT count(*) FROM users WHERE role = 'member') AS members,
    (SELECT count(*) FROM lms_enrollments) AS enrollments`).one()
}

// ---- Public reads

export type PublicCourse = { course: Course; topics: Topic[]; lesson_count: number; duration_seconds: number }
export type PublicLesson = PublicCourse & { lesson: Lesson }

/** A course by slug with its curriculum; a draft only when `includeDrafts` (an admin). */
export function publicCourse(sql: SqlStorage, slug: string, includeDrafts: boolean): PublicCourse | null {
  const course = one<Course>(sql.exec(`SELECT ${COURSE} FROM lms_courses WHERE slug = ?`, slug))
  if (!course || (course.status !== 'published' && !includeDrafts)) return null
  const topics = topicsOf(sql, course.id)
  const lessons = topics.flatMap((topic) => topic.lessons)
  return { course, topics, lesson_count: lessons.length, duration_seconds: lessons.reduce((sum, lesson) => sum + (lesson.duration_seconds ?? 0), 0) }
}

export function publicLesson(sql: SqlStorage, courseSlug: string, lessonSlug: string, includeDrafts: boolean): PublicLesson | null {
  const course = publicCourse(sql, courseSlug, includeDrafts)
  if (!course) return null
  const lesson = one<Lesson>(sql.exec(`SELECT ${LESSON}, course_id, content FROM lms_lessons WHERE course_id = ? AND slug = ?`, course.course.id, lessonSlug))
  return lesson && { ...course, lesson }
}

/** Published courses and their lesson slugs, for the sitemap. */
export function sitemap(sql: SqlStorage): { slug: string; updated_at: string; lessons: string[] }[] {
  const courses = sql.exec<{ id: number; slug: string; updated_at: string }>(`SELECT id, slug, updated_at FROM lms_courses WHERE status = 'published' ORDER BY id`).toArray()
  const lessons = sql.exec<{ course_id: number; slug: string }>(`SELECT l.course_id, l.slug FROM lms_lessons l JOIN lms_topics t ON t.id = l.topic_id
    JOIN lms_courses c ON c.id = l.course_id WHERE c.status = 'published' ORDER BY t.position, l.position`).toArray()
  return courses.map((course) => ({ slug: course.slug, updated_at: course.updated_at, lessons: lessons.filter((lesson) => lesson.course_id === course.id).map((lesson) => lesson.slug) }))
}

// ---- Members: enrollment, completion, notes. Every query filters by the member, so another member's rows are never
// read or written. Completions and notes need the enrollment in the lesson's course.

const isEnrolled = (sql: SqlStorage, userId: number, courseId: number) =>
  sql.exec('SELECT 1 FROM lms_enrollments WHERE user_id = ? AND course_id = ?', userId, courseId).toArray().length !== 0

/** Null when the course does not exist or is not published. */
export function courseState(sql: SqlStorage, userId: number, courseId: number): CourseState | null {
  if (!one(sql.exec(`SELECT 1 FROM lms_courses WHERE id = ? AND status = 'published'`, courseId))) return null
  if (!isEnrolled(sql, userId, courseId)) return { enrolled: false, completed: [] }
  const completed = sql.exec<{ lesson_id: number }>(`SELECT c.lesson_id FROM lms_completions c JOIN lms_lessons l ON l.id = c.lesson_id
    WHERE c.user_id = ? AND l.course_id = ?`, userId, courseId).toArray().map((row) => row.lesson_id)
  return { enrolled: true, completed }
}

/** Joins a published course (again: no change). */
export function enroll(sql: SqlStorage, userId: number, courseId: number): CourseState | null {
  if (!one(sql.exec(`SELECT 1 FROM lms_courses WHERE id = ? AND status = 'published'`, courseId))) return null
  sql.exec('INSERT OR IGNORE INTO lms_enrollments (user_id, course_id) VALUES (?, ?)', userId, courseId)
  return courseState(sql, userId, courseId)
}

/** Leaves a course and forgets its completions. Notes stay (the member's own writing); they show again on re-joining. */
export function unenroll(sql: SqlStorage, userId: number, courseId: number): CourseState | null {
  if (!getCourse(sql, courseId)) return null
  sql.exec('DELETE FROM lms_completions WHERE user_id = ? AND lesson_id IN (SELECT id FROM lms_lessons WHERE course_id = ?)', userId, courseId)
  sql.exec('DELETE FROM lms_enrollments WHERE user_id = ? AND course_id = ?', userId, courseId)
  return courseState(sql, userId, courseId) ?? { enrolled: false, completed: [] }
}

/** Marks a lesson done or not. Null when the lesson does not exist; 'not-enrolled' without the enrollment. */
export function setCompletion(sql: SqlStorage, userId: number, lessonId: number, done: boolean): CourseState | 'not-enrolled' | null {
  const courseId = courseOfLesson(sql, lessonId)
  if (courseId === null) return null
  if (!isEnrolled(sql, userId, courseId)) return 'not-enrolled'
  if (done) sql.exec('INSERT OR IGNORE INTO lms_completions (user_id, lesson_id) VALUES (?, ?)', userId, lessonId)
  else sql.exec('DELETE FROM lms_completions WHERE user_id = ? AND lesson_id = ?', userId, lessonId)
  return courseState(sql, userId, courseId) ?? { enrolled: true, completed: [] }
}

export function getNote(sql: SqlStorage, userId: number, lessonId: number): { note: string; updated_at: string | null } | 'not-enrolled' | null {
  const courseId = courseOfLesson(sql, lessonId)
  if (courseId === null) return null
  if (!isEnrolled(sql, userId, courseId)) return 'not-enrolled'
  return one<{ note: string; updated_at: string }>(sql.exec('SELECT note, updated_at FROM lms_notes WHERE user_id = ? AND lesson_id = ?', userId, lessonId)) ?? { note: '', updated_at: null }
}

/** An empty note removes it. */
export function saveNote(sql: SqlStorage, userId: number, lessonId: number, note: string): { note: string; updated_at: string | null } | 'not-enrolled' | null {
  const courseId = courseOfLesson(sql, lessonId)
  if (courseId === null) return null
  if (!isEnrolled(sql, userId, courseId)) return 'not-enrolled'
  if (!note) {
    sql.exec('DELETE FROM lms_notes WHERE user_id = ? AND lesson_id = ?', userId, lessonId)
    return { note: '', updated_at: null }
  }
  return one<{ note: string; updated_at: string }>(sql.exec(`INSERT INTO lms_notes (user_id, lesson_id, note) VALUES (?, ?, ?)
    ON CONFLICT (user_id, lesson_id) DO UPDATE SET note = excluded.note, updated_at = ${NOW} RETURNING note, updated_at`, userId, lessonId, note))!
}

/** The member's courses (published ones), most recently joined first, with progress and where to continue. */
export function myCourses(sql: SqlStorage, userId: number): MyCourse[] {
  const courses = sql.exec<Omit<MyCourse, 'lesson_count' | 'completed_count' | 'next_lesson' | 'first_lesson'>>(`SELECT c.id, c.slug, c.title, c.image_url, e.enrolled_at
    FROM lms_enrollments e JOIN lms_courses c ON c.id = e.course_id WHERE e.user_id = ? AND c.status = 'published' ORDER BY e.enrolled_at DESC`, userId).toArray()
  return courses.map((course) => {
    const lessons = sql.exec<{ slug: string; done: number }>(`SELECT l.slug, EXISTS (SELECT 1 FROM lms_completions x WHERE x.user_id = ? AND x.lesson_id = l.id) AS done
      FROM lms_lessons l JOIN lms_topics t ON t.id = l.topic_id WHERE l.course_id = ? ORDER BY t.position, l.position`, userId, course.id).toArray()
    return {
      ...course, lesson_count: lessons.length, completed_count: lessons.filter((lesson) => lesson.done).length,
      next_lesson: lessons.find((lesson) => !lesson.done)?.slug ?? null, first_lesson: lessons[0]?.slug ?? null,
    }
  })
}

/** Where `/courses/:slug/lessons` sends an enrolled member: the first lesson not completed. Null otherwise. */
export function resumeLesson(sql: SqlStorage, userId: number, courseSlug: string): string | null {
  return one<{ slug: string }>(sql.exec(`SELECT l.slug FROM lms_lessons l JOIN lms_topics t ON t.id = l.topic_id JOIN lms_courses c ON c.id = l.course_id
    JOIN lms_enrollments e ON e.course_id = c.id AND e.user_id = ?
    WHERE c.slug = ? AND NOT EXISTS (SELECT 1 FROM lms_completions x WHERE x.user_id = ? AND x.lesson_id = l.id)
    ORDER BY t.position, l.position LIMIT 1`, userId, courseSlug, userId))?.slug ?? null
}

// ---- One-time import (docs/lms/SPEC.md §6)

/**
 * Inserts a whole bundle from the old site in one transaction: nothing is kept if any row fails. Refuses when a course
 * exists already (the import runs once, on an empty site) and when a username is not an account yet (the script creates
 * the accounts first). Usernames match without regard to case.
 */
export function importBundle(storage: DurableObjectStorage, bundle: ImportBundle): ImportResult | { error: string } {
  const sql = storage.sql
  if (sql.exec('SELECT 1 FROM lms_courses LIMIT 1').toArray().length) return { error: 'Impor hanya bisa dijalankan saat belum ada kursus.' }
  const names = [...new Set([...bundle.enrollments, ...bundle.completions, ...bundle.notes].map((item) => item.username.toLowerCase()))]
  const users = new Map<string, number>()
  for (const name of names) {
    const row = one<{ id: number }>(sql.exec('SELECT id FROM users WHERE lower(username) = ?', name))
    if (row) users.set(name, row.id)
  }
  const unknown = names.filter((name) => !users.has(name))
  if (unknown.length) return { error: `Akun belum ada: ${unknown.join(', ')}. Buat akunnya dulu.` }
  const userId = (name: string) => users.get(name.toLowerCase())!

  return storage.transactionSync(() => {
    const result: ImportResult = { courses: 0, topics: 0, lessons: 0, enrollments: 0, completions: 0, notes: 0 }
    const courseIds = new Map<string, number>()
    const lessonIds = new Map<string, number>()
    for (const course of bundle.courses) {
      const courseId = sql.exec<{ id: number }>(`INSERT INTO lms_courses (slug, title, description, image_url, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        course.slug, course.title, course.description, course.image_url, course.status, course.created_at, course.created_at).one().id
      courseIds.set(course.slug, courseId)
      result.courses++
      course.topics.forEach((topic, topicPosition) => {
        const topicId = sql.exec<{ id: number }>('INSERT INTO lms_topics (course_id, title, position) VALUES (?, ?, ?) RETURNING id', courseId, topic.title, topicPosition).one().id
        result.topics++
        topic.lessons.forEach((lesson, position) => {
          const lessonId = sql.exec<{ id: number }>(`INSERT INTO lms_lessons (course_id, topic_id, slug, title, content, video_url, duration_seconds, position)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, courseId, topicId, lesson.slug, lesson.title, lesson.content, lesson.video_url, lesson.duration_seconds, position).one().id
          lessonIds.set(`${course.slug} ${lesson.slug}`, lessonId)
          result.lessons++
        })
      })
    }
    for (const item of bundle.enrollments) {
      result.enrollments += sql.exec('INSERT OR IGNORE INTO lms_enrollments (user_id, course_id, enrolled_at) VALUES (?, ?, ?) RETURNING 1', userId(item.username), courseIds.get(item.course)!, item.enrolled_at).toArray().length
    }
    for (const item of bundle.completions) {
      result.completions += sql.exec('INSERT OR IGNORE INTO lms_completions (user_id, lesson_id, completed_at) VALUES (?, ?, ?) RETURNING 1', userId(item.username), lessonIds.get(`${item.course} ${item.lesson}`)!, item.completed_at).toArray().length
    }
    for (const item of bundle.notes) {
      result.notes += sql.exec('INSERT OR REPLACE INTO lms_notes (user_id, lesson_id, note, updated_at) VALUES (?, ?, ?, ?) RETURNING 1', userId(item.username), lessonIds.get(`${item.course} ${item.lesson}`)!, item.note, item.updated_at).toArray().length
    }
    return result
  })
}
