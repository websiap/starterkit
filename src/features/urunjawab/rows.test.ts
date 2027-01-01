import { expect, it } from 'vitest'
import { findTag, listQuestions, questionPage, search, similar, sitemap } from './queries'
import { clearCache } from './cache'
import { adminSummary, moderationCounts } from './moderation'
import { unreadCount } from './notifications'
import { community, db } from './test-helpers'

// Rows read by what the public pages ask, uncached (SPEC, section 11). The Free Plan counts them per day, so a query that
// starts to scan a table is a fault even when its answer is right.
const QUESTIONS = 3000

/** Every question has the tag "semua" and the words "bagaimana cara"; every second one has an answer. "lama" is only on the oldest. */
const seed = (sql: SqlStorage) => {
  const numbers = `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${QUESTIONS})`
  const time = "strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || i || ' minutes')"
  sql.exec(`INSERT INTO uj_tags (id, slug, name) VALUES (1, 'semua', 'Semua'), (2, 'jarang', 'Jarang'), (3, 'lama', 'Lama')`)
  sql.exec(`${numbers} INSERT INTO uj_posts (id, kind, body, status, created_at, updated_at) SELECT i, 'question', 'Isi pertanyaan yang cukup panjang nomor ' || i, 'published', ${time}, ${time} FROM n`)
  sql.exec(`${numbers} INSERT INTO uj_questions (post_id, title, slug, listed, answer_count, hot, created_at) SELECT i, 'Bagaimana cara memakai kata' || (100 + i % 100) || ' di sini', 'q', 1, i % 2, i, ${time} FROM n`)
  sql.exec(`${numbers} INSERT INTO uj_posts (kind, question_id, body, status, created_at, updated_at) SELECT 'answer', i, 'Jawaban yang cukup panjang nomor ' || i, 'published', ${time}, ${time} FROM n WHERE i % 2 = 1`)
  sql.exec(`${numbers} INSERT INTO uj_question_tags (question_id, tag_id) SELECT i, 1 FROM n`)
  sql.exec(`${numbers} INSERT INTO uj_question_tags (question_id, tag_id) SELECT i, 2 FROM n WHERE i % 500 = 0`)
  sql.exec(`${numbers} INSERT INTO uj_question_tags (question_id, tag_id) SELECT i, 3 FROM n WHERE i <= 600`)
  sql.exec('UPDATE uj_tags SET question_count = (SELECT COUNT(*) FROM uj_question_tags WHERE tag_id = id)')
  sql.exec("INSERT INTO uj_search (rowid, title, body) SELECT p.id, COALESCE(q.title, ''), p.body FROM uj_posts p LEFT JOIN uj_questions q ON q.post_id = p.id")
}

/** Rows read by `work`, on a storage of its own so that nothing comes from the cache. */
function rowsRead(sql: SqlStorage, work: (sql: SqlStorage) => unknown): number {
  const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
  work(new Proxy(sql, {
    get(target, key) {
      if (key !== 'exec') return Reflect.get(target, key, target)
      return (text: string, ...values: SqlStorageValue[]) => { const cursor = target.exec(text, ...values); cursors.push(cursor); return cursor }
    },
  }))
  return cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0)
}

it('reads a bounded number of rows for every public page', async () => {
  const { adminId } = await community()
  await db(sql => {
    seed(sql)
    const within = (name: string, most: number, work: (sql: SqlStorage) => unknown) => expect.soft(rowsRead(sql, work), name).toBeLessThanOrEqual(most)
    const { next } = listQuestions(sql, 'terbaru', null, null)
    for (const sort of ['terbaru', 'ramai', 'belum'] as const) {
      within(sort, 220, s => listQuestions(s, sort, null, null))
      within(`${sort}, a rare tag`, 220, s => listQuestions(s, sort, findTag(sql, 'jarang')!, null))
      for (const slug of ['semua', 'lama']) within(`${sort}, tag ${slug}`, sort === 'terbaru' ? 280 : 2200, s => listQuestions(s, sort, findTag(sql, slug)!, null))
    }
    within('second page', 220, s => listQuestions(s, 'terbaru', null, next))
    within('a question', 30, s => questionPage(s, null, 1, 1, null))
    within('a question, signed in', 40, s => questionPage(s, adminId, 1, 1, null))
    within('a search', 1800, s => search(s, 'kata142', 1))
    within('a search that matches everything', 1800, s => search(s, 'bagaimana cara', 1))
    within('a search with a short word', 1200, s => search(s, 'zz', 1))
    within('similar questions', 400, s => similar(s, 'Bagaimana cara memakai kata142'))
    within('moderation counts', 20, s => moderationCounts(s, adminId))
    within('unread count, none', 10, s => unreadCount(s, adminId))
    sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100)
      INSERT INTO uj_notifications (user_id, kind, post_id, created_at) SELECT ?, 'answer', i, '2026-01-01' FROM n`, adminId)
    within('unread count, 100 unread', 450, s => unreadCount(s, adminId))
  })
})

it('keeps what reads a whole table through writes', async () => {
  await community()
  await db(sql => {
    seed(sql)
    const [first, sites] = [adminSummary(sql, false), sitemap(sql)]
    expect([first.questions, sites.questions.length]).toEqual([QUESTIONS, QUESTIONS])
    sql.exec('UPDATE uj_questions SET listed = 0 WHERE post_id = 1')
    expect([adminSummary(sql, false).questions, sitemap(sql).questions.length]).toEqual([QUESTIONS, QUESTIONS])
    // Except when a version is removed: an address may hold its title.
    clearCache(sql, 'urunjawabRemoveVersion')
    expect(sitemap(sql).questions).toHaveLength(QUESTIONS - 1)
  })
})
