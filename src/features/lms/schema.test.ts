import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin } from '../../../tests/helpers'

/** Runs raw SQL in the database after the Worker has started it (migrations applied). */
async function withSql<T>(fn: (sql: SqlStorage) => T) {
  await bootstrapAdmin()
  return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
}

const count = (sql: SqlStorage, table: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n

describe('lms schema', () => {
  it('keeps a lesson in its topic’s course and cascades a course delete to everything under it', async () => {
    await withSql((sql) => {
      const userId = sql.exec<{ id: number }>('SELECT id FROM users').one().id
      sql.exec(`INSERT INTO lms_courses (id, slug, title) VALUES (1, 'tajwid', 'Tajwid'), (2, 'fiqih', 'Fiqih')`)
      sql.exec(`INSERT INTO lms_topics (id, course_id, title, position) VALUES (10, 1, 'Dasar', 0)`)
      // An old slug that starts with a hyphen survives the import.
      sql.exec(`INSERT INTO lms_lessons (id, course_id, topic_id, slug, title, position) VALUES (100, 1, 10, '-syarthiyah-', 'Syarthiyah', 0)`)
      expect(() => sql.exec(`INSERT INTO lms_lessons (course_id, topic_id, slug, title, position) VALUES (2, 10, 'x', 'X', 1)`)).toThrow(/FOREIGN KEY/)
      expect(() => sql.exec(`INSERT INTO lms_lessons (course_id, topic_id, slug, title, position) VALUES (1, 10, 'Bad Slug', 'X', 1)`)).toThrow(/CHECK/)
      sql.exec('INSERT INTO lms_enrollments (user_id, course_id) VALUES (?, 1)', userId)
      sql.exec('INSERT INTO lms_completions (user_id, lesson_id) VALUES (?, 100)', userId)
      sql.exec(`INSERT INTO lms_notes (user_id, lesson_id, note) VALUES (?, 100, 'catatan')`, userId)

      sql.exec('DELETE FROM lms_courses WHERE id = 1')
      for (const table of ['lms_topics', 'lms_lessons', 'lms_enrollments', 'lms_completions', 'lms_notes']) expect(count(sql, table)).toBe(0)
      expect(count(sql, 'lms_courses')).toBe(1)
    })
  })
})
