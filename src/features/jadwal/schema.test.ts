import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { ORIGIN, call } from '../../../tests/helpers'

const sql = <R>(run: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

test('the home page leads to the app', async () => {
  const response = await call('/')
  expect(response.status).toBe(302)
  expect(new URL(response.headers.get('location')!, ORIGIN).pathname).toBe('/app')
})

test('one term is active and one timetable is published per term', () => sql(sql => {
  sql.exec("INSERT INTO jadwal_terms (name, active) VALUES ('Ganjil', 1), ('Genap', 0)")
  expect(() => sql.exec("UPDATE jadwal_terms SET active = 1 WHERE name = 'Genap'")).toThrow(/UNIQUE/)

  const publish = "INSERT INTO jadwal_drafts (term_id, name, status, snapshot) VALUES (?, 'A', 'published', '{}')"
  sql.exec(publish, 1)
  sql.exec(publish, 2)
  expect(() => sql.exec(publish, 1)).toThrow(/UNIQUE/)
  expect(() => sql.exec("INSERT INTO jadwal_drafts (term_id, name, status) VALUES (1, 'B', 'archived')")).toThrow(/CHECK/)
}))

test('a record in use stays, and a term takes its lessons and drafts along', () => sql(sql => {
  sql.exec(`INSERT INTO jadwal_terms (name) VALUES ('Ganjil');
    INSERT INTO jadwal_bells (name, days) VALUES ('Umum', '{}');
    INSERT INTO jadwal_teachers (name, code) VALUES ('Guru A', 'GA');
    INSERT INTO jadwal_subjects (name, code) VALUES ('Mapel A', 'MA');
    INSERT INTO jadwal_classes (name, code, bell_id) VALUES ('7A', '7A', 1);
    INSERT INTO jadwal_lessons (term_id, subject_id, blocks) VALUES (1, 1, '[2,1]');
    INSERT INTO jadwal_lesson_teachers VALUES (1, 1);
    INSERT INTO jadwal_lesson_classes VALUES (1, 1);
    INSERT INTO jadwal_drafts (term_id, name) VALUES (1, 'Draf 1')`)
  for (const table of ['teachers', 'subjects', 'classes', 'bells']) expect(() => sql.exec(`DELETE FROM jadwal_${table}`), table).toThrow(/FOREIGN KEY/)

  sql.exec('DELETE FROM jadwal_terms')
  for (const table of ['lessons', 'lesson_teachers', 'lesson_classes', 'drafts']) expect(sql.exec(`SELECT COUNT(*) AS n FROM jadwal_${table}`).one().n, table).toBe(0)
}))
