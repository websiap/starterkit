// Review of new accounts, reports, tags, and moderators (docs/urunjawab/SPEC.md, section 9). Runs only inside the
// Durable Object. Someone who may not moderate gets the same answer as for something that does not exist.
import {
  LIMITS, MESSAGES, REPORT_REASONS, fail, missing, parseTag, text,
  type AdminSummary, type Counts, type DeletedItem, type DeletedPage, type Fail, type Moderator, type PostStatus, type ReportItem, type ReportReason, type ReviewItem, type Tag,
} from './contract'
import { getSetting } from '@/features/settings/read'
import { keptBySize } from './cache'
import { notify } from './notifications'
import { announceAnswer, attempt, hasTags, postRow, publicPost, remove, restoreStatus, setStatus, tagsOf, type PostRow, type Storage } from './posts'
import { removeComment } from './reactions'
import { spend } from './rate'
import { ensureProfile, people, viewerOf } from './viewer'

const moderates = (sql: SqlStorage, userId: number) => viewerOf(sql, userId)?.moderator === true

type ReviewRow = PostRow & { ref_id: number; ref_title: string; ref_slug: string }
function reviewItems(sql: SqlStorage, where: string, ...params: unknown[]): ReviewItem[] {
  const rows = sql.exec<ReviewRow>(`SELECT p.*, q.post_id AS ref_id, q.title AS ref_title, q.slug AS ref_slug
    FROM uj_posts p JOIN uj_questions q ON q.post_id = COALESCE(p.question_id, p.id) WHERE ${where}`, ...params).toArray()
  const person = people(sql, rows.map(row => row.author_id))
  return rows.map(row => ({
    id: row.id, kind: row.kind, body: row.body, tags: row.kind === 'question' ? tagsOf(sql, row.id) : [], author: person(row.author_id),
    created_at: row.created_at, question: { id: row.ref_id, title: row.ref_title, slug: row.ref_slug },
  }))
}

/** Waiting posts, the longest waiting first. */
export const queue = (sql: SqlStorage, userId: number): ReviewItem[] | Fail =>
  moderates(sql, userId) ? reviewItems(sql, "p.status = 'pending' ORDER BY p.updated_at, p.id LIMIT 50") : missing

const DELETED_PAGE = 50
/** Deleted posts and comments, the last deleted first; what is erased comes after them, as a trace. */
export function deletedItems(sql: SqlStorage, userId: number, page: number): DeletedPage | Fail {
  if (!moderates(sql, userId)) return missing
  type Row = { post_id: number; comment_id: number | null; body: string | null; author_id: number | null; at: string; erased_by: number | null; erased_at: string | null; comments: number; answers: number }
  // Comments that were erased with their post have no line of their own.
  const rows = sql.exec<Row>(`SELECT d.*, CASE WHEN d.comment_id IS NULL THEN (SELECT COUNT(*) FROM uj_comments WHERE post_id = d.post_id AND erased_at IS NULL) ELSE 0 END AS comments,
      CASE WHEN d.comment_id IS NULL THEN (SELECT COUNT(*) FROM uj_posts WHERE question_id = d.post_id AND erased_at IS NULL) ELSE 0 END AS answers
    FROM (SELECT * FROM (SELECT id AS post_id, NULL AS comment_id, NULL AS body, NULL AS author_id, updated_at AS at, erased_by, erased_at FROM uj_posts WHERE status = 'deleted'
      UNION ALL SELECT c.post_id, c.id, c.body, c.author_id, c.deleted_at, c.erased_by, c.erased_at FROM uj_comments c JOIN uj_posts p ON p.id = c.post_id WHERE c.deleted_at IS NOT NULL AND p.erased_at IS NULL)
      ORDER BY erased_at IS NOT NULL, at DESC, post_id DESC, comment_id DESC LIMIT ? OFFSET ?) d`, DELETED_PAGE + 1, (page - 1) * DELETED_PAGE).toArray()
  const shown = rows.slice(0, DELETED_PAGE), person = people(sql, shown.flatMap(row => [row.author_id, row.erased_by]))
  const items = shown.map(({ post_id, comment_id, body, author_id, at, erased_by, erased_at, comments, answers }): DeletedItem => ({
    id: comment_id ?? post_id, post: reviewItems(sql, 'p.id = ?', post_id)[0]!, comment: comment_id === null ? null : { id: comment_id, body: body!, author: person(author_id) },
    deleted_at: at, erased: erased_at === null ? null : { by: person(erased_by), at: erased_at }, comments, answers,
  }))
  return { items, next: rows.length > DELETED_PAGE }
}

export function review(storage: Storage, userId: number, id: number, decision: { approve: true } | { approve: false; reason: unknown }, now = Date.now()): { status: string } | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    const post = postRow(sql, id)
    if (!moderates(sql, userId) || post?.status !== 'pending') return missing
    if (!decision.approve) {
      const reason = text(decision.reason, LIMITS.reason)
      if (!reason) return fail('Tulis alasan penolakan.')
      setStatus(sql, id, 'rejected', at, userId, reason)
      notify(sql, { userId: post.author_id, kind: 'rejected', postId: id, actorId: userId, at })
      return { status: 'rejected' }
    }
    setStatus(sql, id, 'published', at)
    if (post.author_id !== null) sql.exec('UPDATE uj_profiles SET approved_at = COALESCE(approved_at, ?) WHERE user_id = ?', at, post.author_id)
    notify(sql, { userId: post.author_id, kind: 'approved', postId: id, actorId: userId, at })
    if (post.kind === 'answer') announceAnswer(sql, id, at)
    return { status: 'published' }
  })
}

export function restore(storage: Storage, userId: number, id: number, now = Date.now()): { status: PostStatus } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    const post = postRow(sql, id)
    if (!moderates(sql, userId) || post?.status !== 'deleted' || post.erased_at !== null) return missing
    return { status: restoreStatus(sql, post, new Date(now).toISOString()) }
  })
}

/** Takes an account's approval back: its published posts stay, the next ones wait for review again. */
export function withdraw(sql: SqlStorage, userId: number, target: number): { approved: false } | Fail {
  if (!moderates(sql, userId) || !viewerOf(sql, target)) return fail('Pengguna tidak ditemukan.', 404)
  if (moderates(sql, target)) return fail('Moderator selalu disetujui.')
  sql.exec('UPDATE uj_profiles SET approved_at = NULL WHERE user_id = ?', target)
  return { approved: false }
}

/**
 * Erases an old version of a post for good: somebody's personal data that an edit took out. The row stays without the
 * text, since it also says who made the next version, and keeps who removed it and when.
 */
export function removeVersion(sql: SqlStorage, userId: number, id: number, now = Date.now()): { removed: true } | Fail {
  if (!moderates(sql, userId) || !sql.exec('SELECT 1 FROM uj_revisions WHERE id = ? AND removed_at IS NULL', id).toArray().length) return fail('Versi tidak ditemukan.', 404)
  const at = new Date(now).toISOString()
  ensureProfile(sql, userId, at)
  sql.exec("UPDATE uj_revisions SET title = NULL, body = '', tags = NULL, removed_by = ?, removed_at = ? WHERE id = ?", userId, at, id)
  return { removed: true }
}

// What an erased row says in place of its text: the columns do not take an empty one.
const ERASED = { title: 'Pertanyaan dihapus permanen', body: 'Tulisan ini dihapus permanen.', comment: 'Dihapus permanen.' }

/** Empties comments, with the notes of their reports and the notifications about them. */
function eraseComments(sql: SqlStorage, column: 'id' | 'post_id', value: number, by: number, at: string): void {
  const these = `(SELECT id FROM uj_comments WHERE ${column} = ?)`
  sql.exec(`UPDATE uj_reports SET note = '', handled_by = CASE status WHEN 'open' THEN ? ELSE handled_by END, handled_at = COALESCE(handled_at, ?),
    status = CASE status WHEN 'open' THEN 'handled' ELSE status END WHERE comment_id IN ${these}`, by, at, value)
  sql.exec(`DELETE FROM uj_notifications WHERE comment_id IN ${these}`, value)
  sql.exec(`UPDATE uj_comments SET body = ?, deleted_at = COALESCE(deleted_at, ?), erased_by = ?, erased_at = ? WHERE ${column} = ? AND erased_at IS NULL`, ERASED.comment, at, by, at, value)
}

/**
 * Erases a deleted post for good: its text, old versions, comments, the notes of its reports, and the tags that only it
 * has. The emptied row stays: votes, answers, and the accepted answer point at it. The answers under a question are other
 * people's: they stay as they are, and like those of any deleted question only moderators can open them.
 */
export function erasePost(storage: Storage, userId: number, id: number, now = Date.now()): { erased: true } | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    const post = postRow(sql, id)
    if (!moderates(sql, userId) || post?.status !== 'deleted' || post.erased_at !== null) return missing
    ensureProfile(sql, userId, at)
    eraseComments(sql, 'post_id', id, userId, at)
    sql.exec("UPDATE uj_reports SET note = '' WHERE post_id = ?", id)
    sql.exec("UPDATE uj_revisions SET title = NULL, body = '', tags = NULL, removed_by = ?, removed_at = ? WHERE post_id = ? AND removed_at IS NULL", userId, at, id)
    // Nobody can follow them any more, those about the answers of an erased question included.
    sql.exec('DELETE FROM uj_notifications WHERE post_id = ?1 OR post_id IN (SELECT id FROM uj_posts WHERE question_id = ?1)', id)
    if (post.kind === 'question') {
      sql.exec(`DELETE FROM uj_tags WHERE id IN (SELECT tag_id FROM uj_question_tags WHERE question_id = ?1)
        AND NOT EXISTS (SELECT 1 FROM uj_question_tags WHERE tag_id = uj_tags.id AND question_id != ?1)`, id)
      sql.exec('DELETE FROM uj_question_tags WHERE question_id = ?', id)
      sql.exec("UPDATE uj_questions SET title = ?, slug = 'dihapus' WHERE post_id = ?", ERASED.title, id)
    }
    sql.exec("UPDATE uj_posts SET body = ?, reject_reason = '', erased_by = ?, erased_at = ? WHERE id = ?", ERASED.body, userId, at, id)
    return { erased: true }
  })
}

/** Erases a deleted comment for good; the emptied row keeps who did it and when. */
export function eraseComment(storage: Storage, userId: number, id: number, now = Date.now()): { erased: true } | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    if (!moderates(sql, userId) || !sql.exec('SELECT 1 FROM uj_comments WHERE id = ? AND deleted_at IS NOT NULL AND erased_at IS NULL', id).toArray().length) return fail(MESSAGES.commentMissing, 404)
    ensureProfile(sql, userId, at)
    eraseComments(sql, 'id', id, userId, at)
    return { erased: true }
  })
}

// ---- Reports ----

export type ReportInput = { postId: number | null; commentId: number | null; reason: unknown; note: unknown }
export function report(storage: Storage, userId: number, input: ReportInput, now = Date.now()): { reported: true } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    if (!viewerOf(sql, userId)) return missing
    const comment = input.commentId === null ? null
      : sql.exec<{ post_id: number }>('SELECT post_id FROM uj_comments WHERE id = ? AND deleted_at IS NULL', input.commentId).toArray()[0]
    const postId = comment ? comment.post_id : input.commentId === null ? input.postId : null
    if (postId === null || !publicPost(sql, postId)) return missing
    if (typeof input.reason !== 'string' || !Object.hasOwn(REPORT_REASONS, input.reason)) return fail('Pilih alasan laporan.')
    const note = text(input.note ?? '', [0, LIMITS.reportNote])
    if (note === null) return fail('Keterangan paling banyak 300 karakter.')
    const [column, target] = comment ? ['comment_id', input.commentId] : ['post_id', postId]
    if (sql.exec(`SELECT 1 FROM uj_reports WHERE ${column} = ? AND reporter_id = ? AND status = 'open'`, target, userId).toArray().length) return fail('Kamu sudah melaporkan ini.', 409)
    const over = spend(sql, userId, 'report', now)
    if (over) return over
    const at = new Date(now).toISOString()
    ensureProfile(sql, userId, at)
    sql.exec(`INSERT INTO uj_reports (${column}, reporter_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?)`, target, userId, input.reason, note, at)
    return { reported: true }
  })
}

export function reports(sql: SqlStorage, userId: number): ReportItem[] | Fail {
  if (!moderates(sql, userId)) return missing
  type Row = { id: number; post_id: number | null; comment_id: number | null; reporter_id: number | null; reason: ReportReason; note: string; created_at: string; comment_post: number | null; comment_body: string | null; comment_author: number | null }
  const rows = sql.exec<Row>(`SELECT r.*, c.post_id AS comment_post, c.body AS comment_body, c.author_id AS comment_author
    FROM uj_reports r LEFT JOIN uj_comments c ON c.id = r.comment_id WHERE r.status = 'open' ORDER BY r.id LIMIT 50`).toArray()
  const person = people(sql, rows.flatMap(row => [row.reporter_id, row.comment_author]))
  return rows.map(row => ({
    id: row.id, reason: row.reason, note: row.note, reporter: person(row.reporter_id), created_at: row.created_at,
    post: reviewItems(sql, 'p.id = ?', row.post_id ?? row.comment_post)[0]!,
    comment: row.comment_id === null ? null : { id: row.comment_id, body: row.comment_body!, author: person(row.comment_author) },
  }))
}

/** Settles a report and every other open one about the same thing: deletes the content, or dismisses them. */
export function settle(storage: Storage, userId: number, id: number, removeContent: boolean, now = Date.now()): { settled: true } | Fail {
  const { sql } = storage
  const row = sql.exec<{ post_id: number | null; comment_id: number | null }>("SELECT post_id, comment_id FROM uj_reports WHERE id = ? AND status = 'open'", id).toArray()[0]
  if (!moderates(sql, userId) || !row) return fail('Laporan tidak ditemukan.', 404)
  if (removeContent) {
    // Deleting the content marks its open reports as handled.
    const result = row.comment_id !== null ? removeComment(storage, userId, row.comment_id, now) : remove(storage, userId, row.post_id!, now)
    return 'error' in result ? result : { settled: true }
  }
  sql.exec("UPDATE uj_reports SET status = 'dismissed', handled_by = ?, handled_at = ? WHERE status = 'open' AND post_id IS ? AND comment_id IS ?", userId, new Date(now).toISOString(), row.post_id, row.comment_id)
  return { settled: true }
}

/** What waits for a moderator, for the numbers in the top bar and on the tabs. */
export function moderationCounts(sql: SqlStorage, userId: number): Counts['moderation'] {
  if (!moderates(sql, userId)) return null
  return sql.exec<{ waiting: number; reports: number }>("SELECT (SELECT COUNT(*) FROM uj_posts WHERE status = 'pending') AS waiting, (SELECT COUNT(*) FROM uj_reports WHERE status = 'open') AS reports").one()
}

// ---- Tags ----

const tagMissing = fail('Tag tidak ditemukan.', 404)
const tagRow = (sql: SqlStorage, id: number) => sql.exec<Tag>('SELECT * FROM uj_tags WHERE id = ?', id).toArray()[0] ?? null

export function saveTag(sql: SqlStorage, userId: number, id: number, input: Record<string, unknown>): { saved: true } | Fail {
  if (!moderates(sql, userId) || !tagRow(sql, id)) return tagMissing
  const tag = parseTag(input.name)
  if (!tag) return fail('Nama tag harus 2–35 karakter.')
  const description = text(input.description ?? '', [0, LIMITS.tagDescription])
  if (description === null) return fail('Keterangan paling banyak 500 karakter.')
  if (sql.exec('SELECT 1 FROM uj_tags WHERE slug = ? AND id != ?', tag.slug, id).toArray().length) return fail('Nama tag sudah dipakai. Gabungkan kalau maksudnya sama.', 409)
  sql.exec('UPDATE uj_tags SET slug = ?, name = ?, description = ? WHERE id = ?', tag.slug, tag.name, description, id)
  return { saved: true }
}

/** Moves every question of one tag to another and deletes the first. */
export function mergeTag(storage: Storage, userId: number, id: number, into: number | null): { merged: true } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    if (!moderates(sql, userId) || !tagRow(sql, id)) return tagMissing
    if (into === null || into === id || !tagRow(sql, into)) return fail('Pilih tag tujuan.')
    sql.exec('INSERT OR IGNORE INTO uj_question_tags (question_id, tag_id) SELECT question_id, ? FROM uj_question_tags WHERE tag_id = ?', into, id)
    sql.exec('DELETE FROM uj_question_tags WHERE tag_id = ?', id)
    sql.exec('DELETE FROM uj_tags WHERE id = ?', id)
    sql.exec(`UPDATE uj_tags SET question_count = (SELECT COUNT(*) FROM uj_question_tags l JOIN uj_questions q ON q.post_id = l.question_id
      WHERE l.tag_id = uj_tags.id AND q.listed = 1) WHERE id = ?`, into)
    return { merged: true }
  })
}
/** A tag that only a waiting or deleted question uses is still used: that question may come back. */
export function removeTag(sql: SqlStorage, userId: number, id: number): { deleted: true } | Fail {
  if (!moderates(sql, userId) || !tagRow(sql, id)) return tagMissing
  if (sql.exec('SELECT 1 FROM uj_question_tags WHERE tag_id = ? LIMIT 1', id).toArray().length) return fail('Tag masih dipakai pertanyaan.', 409)
  sql.exec('DELETE FROM uj_tags WHERE id = ?', id)
  return { deleted: true }
}

// ---- Moderators and the admin's summary (routes under /api/admin, so only admins get here) ----

export const moderators = (sql: SqlStorage) => sql.exec<Moderator>(`SELECT p.user_id, p.handle, COALESCE(NULLIF(u.display_name, ''), p.handle) AS name
  FROM uj_profiles p JOIN users u ON u.id = p.user_id WHERE p.is_moderator = 1 ORDER BY name COLLATE NOCASE`).toArray()

export function setModerator(storage: Storage, target: number, on: boolean, now = Date.now()): { moderator: boolean } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    if (!viewerOf(sql, target)) return fail('Pengguna tidak ditemukan.', 404)
    ensureProfile(sql, target, new Date(now).toISOString())
    // Trusted enough to moderate is trusted enough to post: the approval stays when the role ends.
    if (on) sql.exec('UPDATE uj_profiles SET is_moderator = 1, approved_at = COALESCE(approved_at, ?) WHERE user_id = ?', new Date(now).toISOString(), target)
    else sql.exec('UPDATE uj_profiles SET is_moderator = 0 WHERE user_id = ?', target)
    return { moderator: on }
  })
}

export function adminSummary(sql: SqlStorage, turnstile: boolean): AdminSummary {
  const count = (query: string) => sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${query}`).one().n
  const total = (query: string) => keptBySize(sql, query, () => count(query), rows => rows)
  return {
    members: total('users WHERE active = 1'), questions: total('uj_questions WHERE listed = 1'),
    waiting: count("uj_posts WHERE status = 'pending'"), reports: count("uj_reports WHERE status = 'open'"),
    turnstile, tags: hasTags(sql),
    login: { google: getSetting(sql, 'auth.googleEnabled'), signup: getSetting(sql, 'auth.publicSignup'), googleOnly: getSetting(sql, 'auth.loginMode') === 'google-only' },
  }
}

