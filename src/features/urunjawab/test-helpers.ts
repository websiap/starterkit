// Accounts and API calls for the plugin's tests.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { forgetVisitors } from './site/session'

/** Runs SQL inside the Durable Object: to set a state up, or to look at one. */
export const db = <T>(run: (sql: SqlStorage, storage: DurableObjectStorage) => T | Promise<T>): Promise<T> =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql, state.storage))

export type Member = { id: number; cookie: string; handle: string }
const session = async (cookie: string) => (await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()).user.id
/** An account with a session; `approved` and `points` are set directly. */
export async function person(admin: string, name: string, { approved = true, points = 0 } = {}): Promise<Member> {
  const cookie = await accountSession(admin, name)
  const id = await session(cookie)
  await db(sql => {
    sql.exec('UPDATE users SET display_name = ? WHERE id = ?', `${name[0]!.toUpperCase()}${name.slice(1)} Uji`, id)
    sql.exec('INSERT INTO uj_profiles (user_id, handle, points, approved_at, created_at) VALUES (?, ?, ?, ?, ?)', id, `${name}-uji`, points, approved ? '2026-01-01T00:00:00.000Z' : null, '2026-01-01T00:00:00.000Z')
  })
  return { id, cookie, handle: `${name}-uji` }
}
export async function community() {
  // The Worker outlives a test's database.
  forgetVisitors()
  const { cookie, user } = await bootstrapAdmin()
  return { admin: cookie, adminId: user.id }
}

type Body = Record<string, unknown>
export type Answered = { status: number; body: any } // eslint-disable-line @typescript-eslint/no-explicit-any
/** One API call under /api/urunjawab. */
export async function api(who: { cookie: string } | string, method: string, path: string, body?: Body): Promise<Answered> {
  const response = await call(`/api/urunjawab/${path}`, { method, cookie: typeof who === 'string' ? who : who.cookie, body: body ?? (method === 'GET' ? undefined : {}) })
  return { status: response.status, body: await response.json() }
}
/** Expects a refusal with this status and message. */
export function refused(result: Answered, status: number, error?: string) {
  expect({ status: result.status, error: result.body.error }).toEqual({ status, error: error ?? result.body.error })
}

export const QUESTION = { title: 'Bagaimana cara mengatur zona waktu?', body: 'Waktu yang tampil tujuh jam lebih awal dari seharusnya.', tags: ['Tanggal'] }
export const ANSWER = 'Simpan dalam UTC lalu ubah saat menampilkannya.'

/** Makes tags as a moderator would: directly. */
export const addTags = (...names: string[]) => db(sql => { for (const name of names) sql.exec('INSERT OR IGNORE INTO uj_tags (slug, name) VALUES (?, ?)', name.toLowerCase(), name) })
export async function ask(who: { cookie: string } | string, input: Body = {}): Promise<number> {
  await addTags('Tanggal')
  const result = await api(who, 'POST', 'questions', { ...QUESTION, ...input })
  expect(result.status, JSON.stringify(result.body)).toBe(201)
  return result.body.id
}
export async function answer(who: { cookie: string } | string, question: number, body = ANSWER): Promise<number> {
  const result = await api(who, 'POST', `questions/${question}/answers`, { body })
  expect(result.status, JSON.stringify(result.body)).toBe(201)
  return result.body.id
}
export const post = (id: number) => db(sql => sql.exec<{ status: string; vote_count: number; updated_at: string; body: string }>('SELECT status, vote_count, updated_at, body FROM uj_posts WHERE id = ?', id).one())
export const question = (id: number) => db(sql => sql.exec<{ listed: number; answer_count: number; accepted_answer_id: number | null; hot: number; closed_reason: string | null }>('SELECT listed, answer_count, accepted_answer_id, hot, closed_reason FROM uj_questions WHERE post_id = ?', id).one())
export const pointsOf = (member: Member) => db(sql => sql.exec<{ points: number }>('SELECT points FROM uj_profiles WHERE user_id = ?', member.id).one().points)
export const tagCount = (slug: string) => db(sql => sql.exec<{ question_count: number }>('SELECT question_count FROM uj_tags WHERE slug = ?', slug).toArray()[0]?.question_count)
/** Saves one section of the settings: `reputation` or `turnstile`. */
export async function setting(admin: string, section: 'reputation' | 'turnstile', changes: Body) {
  const values = Object.fromEntries(Object.entries(changes).map(([key, value]) => [`urunjawab.${key}`, value]))
  const response = await call(`/api/admin/settings/urunjawab-${section}`, { method: 'PUT', cookie: admin, body: { changes: values } })
  return { status: response.status, body: await response.json<{ errors?: Record<string, string> }>() }
}

/** Recounts what is stored as a running number, from the votes and posts themselves. */
export async function expectCountsRight() {
  const wrong = await db(sql => ({
    votes: sql.exec('SELECT id FROM uj_posts p WHERE vote_count != (SELECT COALESCE(SUM(value), 0) FROM uj_votes WHERE post_id = p.id)').toArray(),
    listed: sql.exec("SELECT post_id FROM uj_questions q WHERE listed != (SELECT status = 'published' FROM uj_posts WHERE id = q.post_id)").toArray(),
    answers: sql.exec("SELECT post_id FROM uj_questions q WHERE answer_count != (SELECT COUNT(*) FROM uj_posts WHERE question_id = q.post_id AND status = 'published')").toArray(),
    tags: sql.exec('SELECT id FROM uj_tags t WHERE question_count != (SELECT COUNT(*) FROM uj_question_tags l JOIN uj_questions q ON q.post_id = l.question_id WHERE l.tag_id = t.id AND q.listed = 1)').toArray(),
    search: sql.exec("SELECT id FROM uj_posts p WHERE (status = 'published') != EXISTS (SELECT 1 FROM uj_search WHERE rowid = p.id)").toArray(),
    points: sql.exec(`SELECT user_id, points FROM uj_profiles u WHERE points != (SELECT COALESCE(SUM(CASE WHEN v.value < 0 THEN -2 WHEN p.kind = 'question' THEN 5 ELSE 10 END), 0)
        FROM uj_votes v JOIN uj_posts p ON p.id = v.post_id WHERE p.author_id = u.user_id AND p.status = 'published')
      + 15 * (SELECT COUNT(*) FROM uj_questions q JOIN uj_posts a ON a.id = q.accepted_answer_id JOIN uj_posts p ON p.id = q.post_id WHERE a.author_id = u.user_id AND p.author_id IS NOT u.user_id)`).toArray(),
  }))
  expect(wrong).toEqual({ votes: [], listed: [], answers: [], tags: [], search: [], points: [] })
}

/** Every table with a value that contains `text`: also the search index's own tables, where a text is kept in pieces. */
export function tablesWith(sql: SqlStorage, text: string): string[] {
  const holds = (value: SqlStorageValue) => (value instanceof ArrayBuffer ? new TextDecoder().decode(value) : String(value)).includes(text)
  return sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'uj\\_%' ESCAPE '\\' ORDER BY name").toArray()
    .map(table => table.name).filter(name => [...sql.exec(`SELECT * FROM "${name}"`).raw()].some(row => row.some(holds)))
}
