// The lms plugin (docs/lms/SPEC.md): courses, topics, lessons, enrollments, completions, notes.
// RPC entries only delegate to server.ts; writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, type RpcOf } from '@/server/plugin'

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
  rpc: {},
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
