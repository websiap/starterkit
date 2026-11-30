// The lms plugin (docs/lms/SPEC.md): courses, topics, lessons, enrollments, completions, notes.
// RPC entries only delegate to server.ts; writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { CourseInput, CurriculumOrder, ImportBundle, ImportTopic, LessonInput } from './contract'
import * as lms from './server'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
// Old slugs are kept as they are (one starts with a hyphen), so only the alphabet and length are checked.
const SLUG = `CHECK(length(slug) BETWEEN 1 AND 120 AND slug NOT GLOB '*[^a-z0-9-]*')`

const plugin = definePlugin({
  name: 'lms',
  after: ['auth'],
  migrations: [
    {
      name: 'lms_0001_core',
      sql: `CREATE TABLE lms_courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE ${SLUG},
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 20000),
    image_url TEXT NOT NULL DEFAULT '' CHECK(length(image_url) <= 200000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE lms_topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL REFERENCES lms_courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    position INTEGER NOT NULL,
    UNIQUE (course_id, position),
    UNIQUE (id, course_id)
  );
  CREATE TABLE lms_lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    topic_id INTEGER NOT NULL,
    slug TEXT NOT NULL ${SLUG},
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    content TEXT NOT NULL DEFAULT '' CHECK(length(content) <= 100000),
    video_url TEXT NOT NULL DEFAULT '' CHECK(length(video_url) <= 500),
    duration_seconds INTEGER CHECK(duration_seconds IS NULL OR duration_seconds >= 0),
    position INTEGER NOT NULL,
    FOREIGN KEY (topic_id, course_id) REFERENCES lms_topics(id, course_id) ON DELETE CASCADE,
    UNIQUE (course_id, slug),
    UNIQUE (topic_id, position)
  );
  CREATE TABLE lms_enrollments (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES lms_courses(id) ON DELETE CASCADE,
    enrolled_at TEXT NOT NULL DEFAULT ${NOW},
    PRIMARY KEY (user_id, course_id)
  ) WITHOUT ROWID;
  CREATE INDEX lms_enrollments_course ON lms_enrollments(course_id);
  CREATE TABLE lms_completions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id INTEGER NOT NULL REFERENCES lms_lessons(id) ON DELETE CASCADE,
    completed_at TEXT NOT NULL DEFAULT ${NOW},
    PRIMARY KEY (user_id, lesson_id)
  ) WITHOUT ROWID;
  CREATE INDEX lms_completions_lesson ON lms_completions(lesson_id);
  CREATE TABLE lms_notes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id INTEGER NOT NULL REFERENCES lms_lessons(id) ON DELETE CASCADE,
    note TEXT NOT NULL CHECK(length(note) <= 20000),
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    PRIMARY KEY (user_id, lesson_id)
  ) WITHOUT ROWID;
  CREATE INDEX lms_notes_lesson ON lms_notes(lesson_id);`,
    },
  ],
  rpc: {
    lmsListCourses: read(({ sql }: RpcContext, includeDrafts: boolean) => lms.listCourses(sql, includeDrafts)),
    lmsCurriculum: read(({ sql }: RpcContext, courseId: number) => lms.curriculum(sql, courseId)),
    lmsCreateCourse: write(({ sql }: RpcContext, input: CourseInput) => lms.createCourse(sql, input)),
    lmsUpdateCourse: write(({ sql }: RpcContext, id: number, input: CourseInput) => lms.updateCourse(sql, id, input)),
    lmsDeleteCourse: write(({ sql }: RpcContext, id: number) => lms.deleteCourse(sql, id)),
    lmsCreateTopic: write(({ sql }: RpcContext, courseId: number, title: string) => lms.createTopic(sql, courseId, title)),
    lmsRenameTopic: write(({ sql }: RpcContext, topicId: number, title: string) => lms.renameTopic(sql, topicId, title)),
    lmsDeleteTopic: write(({ sql }: RpcContext, topicId: number) => lms.deleteTopic(sql, topicId)),
    lmsGetLesson: read(({ sql }: RpcContext, id: number) => lms.getLesson(sql, id)),
    lmsCreateLesson: write(({ sql }: RpcContext, topicId: number, input: LessonInput) => lms.createLesson(sql, topicId, input)),
    lmsUpdateLesson: write(({ sql }: RpcContext, id: number, input: LessonInput) => lms.updateLesson(sql, id, input)),
    lmsDeleteLesson: write(({ sql }: RpcContext, id: number) => lms.deleteLesson(sql, id)),
    lmsReorder: write(({ sql }: RpcContext, courseId: number, order: CurriculumOrder) => lms.reorder(sql, courseId, order)),
    lmsSetDurations: write(({ sql }: RpcContext, courseId: number, durations: { id: number; seconds: number }[]) => lms.setDurations(sql, courseId, durations)),
    lmsImportLessons: write(({ sql }: RpcContext, courseId: number, topics: ImportTopic[]) => lms.importLessons(sql, courseId, topics)),
    lmsPublicCourse: read(({ sql }: RpcContext, slug: string, includeDrafts: boolean) => lms.publicCourse(sql, slug, includeDrafts)),
    lmsPublicLesson: read(({ sql }: RpcContext, courseSlug: string, lessonSlug: string, includeDrafts: boolean) => lms.publicLesson(sql, courseSlug, lessonSlug, includeDrafts)),
    lmsDashboard: read(({ sql }: RpcContext) => lms.dashboard(sql)),
    lmsCourseState: read(({ sql }: RpcContext, userId: number, courseId: number) => lms.courseState(sql, userId, courseId)),
    lmsEnroll: write(({ sql }: RpcContext, userId: number, courseId: number) => lms.enroll(sql, userId, courseId)),
    lmsUnenroll: write(({ sql }: RpcContext, userId: number, courseId: number) => lms.unenroll(sql, userId, courseId)),
    lmsSetCompletion: write(({ sql }: RpcContext, userId: number, lessonId: number, done: boolean) => lms.setCompletion(sql, userId, lessonId, done)),
    lmsGetNote: read(({ sql }: RpcContext, userId: number, lessonId: number) => lms.getNote(sql, userId, lessonId)),
    lmsSaveNote: write(({ sql }: RpcContext, userId: number, lessonId: number, note: string) => lms.saveNote(sql, userId, lessonId, note)),
    lmsMyCourses: read(({ sql }: RpcContext, userId: number) => lms.myCourses(sql, userId)),
    lmsResumeLesson: read(({ sql }: RpcContext, userId: number, courseSlug: string) => lms.resumeLesson(sql, userId, courseSlug)),
    lmsImportBundle: write(({ storage }: RpcContext, bundle: ImportBundle) => lms.importBundle(storage, bundle)),
    lmsSitemap: read(({ sql }: RpcContext) => lms.sitemap(sql)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
