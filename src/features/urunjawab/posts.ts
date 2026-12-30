// Questions and answers: writing them, their status, and the numbers that follow from it (docs/urunjawab/SPEC.md,
// sections 3, 5, and 8). Runs only inside the Durable Object; every change is one synchronous transaction.
//
// `setStatus` is the only code that changes `uj_posts.status`: the listing, answer and tag counts, the heat, the
// author's points, the search row, and open reports all follow from it there.
import {
  LIMITS, MESSAGES, POINTS, fail, isFail, missing, parseAnswer, parseQuestion, slugify,
  type CloseReason, type EditablePost, type Fail, type PostKind, type PostStatus, type QuestionInput, type TagRef,
} from './contract'
import { notify } from './notifications'
import { spend } from './rate'
import { ensureProfile, viewerOf, type Viewer } from './viewer'

export type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
export type PostRow = {
  id: number; kind: PostKind; question_id: number | null; author_id: number | null; body: string; status: PostStatus; reject_reason: string; deleted_from: Exclude<PostStatus, 'deleted'> | null
  vote_count: number; created_at: string; updated_at: string; edited_by: number | null; erased_by: number | null; erased_at: string | null
}
export type QuestionRow = {
  post_id: number; title: string; slug: string; listed: number; answer_count: number; accepted_answer_id: number | null
  closed_reason: CloseReason | null; duplicate_of: number | null; hot: number; created_at: string
}

/** An author's quick corrections of their own post keep no revision. */
const QUICK_EDIT = 5 * 60 * 1000
const HEAT_EPOCH = Date.UTC(2026, 0, 1)

export const postRow = (sql: SqlStorage, id: number) => sql.exec<PostRow>('SELECT * FROM uj_posts WHERE id = ?', id).toArray()[0] ?? null
export const questionRow = (sql: SqlStorage, id: number) => sql.exec<QuestionRow>('SELECT * FROM uj_questions WHERE post_id = ?', id).toArray()[0] ?? null
export const questionIdOf = (post: Pick<PostRow, 'id' | 'question_id'>) => post.question_id ?? post.id

const seesOwn = (viewer: Viewer | null, post: PostRow) => viewer !== null && post.author_id === viewer.id && post.status !== 'deleted'
/** Whether `viewer` may read the post: published under a listed question, their own, or as a moderator. */
export function canSee(sql: SqlStorage, viewer: Viewer | null, post: PostRow): boolean {
  if (viewer?.moderator) return true
  if (post.kind === 'question') return post.status === 'published' || seesOwn(viewer, post)
  const question = postRow(sql, post.question_id!)!
  return (question.status === 'published' || seesOwn(viewer, question)) && (post.status === 'published' || seesOwn(viewer, post))
}
/** A post that everyone sees and may react to. */
export function publicPost(sql: SqlStorage, id: number): PostRow | null {
  const post = postRow(sql, id)
  if (post?.status !== 'published') return null
  return post.kind === 'question' || questionRow(sql, post.question_id!)?.listed === 1 ? post : null
}

/** A question's address. `/t/<id>/riwayat` is the edit history, so no question may be called that. */
const questionSlug = (title: string) => slugify(title).replace(/^(riwayat)?$/, 'pertanyaan')

// ---- Numbers ----

/** Newer questions pass older ones without a scheduled job: a vote or an answer only adds to the question's age. */
export const heat = (createdAt: string, votes: number, answers: number) =>
  (Date.parse(createdAt) - HEAT_EPOCH) / 86_400_000 + 2 * Math.log2(1 + Math.max(votes, 0) + 2 * answers)

export function refreshHeat(sql: SqlStorage, questionId: number): void {
  const row = sql.exec<{ created_at: string; answer_count: number; vote_count: number }>(`SELECT q.created_at, q.answer_count, p.vote_count
    FROM uj_questions q JOIN uj_posts p ON p.id = q.post_id WHERE q.post_id = ?`, questionId).one()
  sql.exec('UPDATE uj_questions SET hot = ? WHERE post_id = ?', heat(row.created_at, row.vote_count, row.answer_count), questionId)
}

export function addPoints(sql: SqlStorage, userId: number | null, points: number): void {
  if (userId !== null && points !== 0) sql.exec('UPDATE uj_profiles SET points = points + ? WHERE user_id = ?', points, userId)
}
export const votePoints = (kind: PostKind, value: number) => value > 0 ? (kind === 'question' ? POINTS.questionUp : POINTS.answerUp) : value < 0 ? POINTS.down : 0
/** What the post's votes are worth to its author while it is published. */
function pointsFromVotes(sql: SqlStorage, post: PostRow): number {
  const votes = sql.exec<{ value: number; n: number }>('SELECT value, COUNT(*) AS n FROM uj_votes WHERE post_id = ? GROUP BY value', post.id).toArray()
  return votes.reduce((sum, row) => sum + row.n * votePoints(post.kind, row.value), 0)
}

/** Marks `answer` as the accepted one, or none, and moves the points. An answer of the asker's own is worth none. */
export function setAccepted(sql: SqlStorage, questionId: number, answerId: number | null): void {
  const asker = postRow(sql, questionId)!.author_id
  const before = questionRow(sql, questionId)!.accepted_answer_id
  if (before === answerId) return
  // An asker whose account is gone still counts as someone else.
  const worth = (id: number | null, points: number) => {
    const author = id === null ? null : postRow(sql, id)!.author_id
    if (author !== null && author !== asker) addPoints(sql, author, points)
  }
  worth(before, -POINTS.accepted)
  worth(answerId, POINTS.accepted)
  sql.exec('UPDATE uj_questions SET accepted_answer_id = ? WHERE post_id = ?', answerId, questionId)
}

export function setStatus(sql: SqlStorage, id: number, next: PostStatus, at: string, by: number | null = null, reason = ''): void {
  const post = postRow(sql, id)!
  const was = post.status === 'published', is = next === 'published'
  // A deleted post remembers what it was, for `restoreStatus`.
  if (next === 'deleted') sql.exec("UPDATE uj_posts SET status = 'deleted', deleted_from = status WHERE id = ?", id)
  else sql.exec('UPDATE uj_posts SET status = ?, reject_reason = ?, deleted_from = NULL WHERE id = ?', next, reason, id)
  if (was === is) return
  const step = is ? 1 : -1
  addPoints(sql, post.author_id, step * pointsFromVotes(sql, post))
  if (post.kind === 'question') {
    // A question that waited for review enters the lists as new; a restored one returns to its place.
    const createdAt = is && post.status !== 'deleted' ? at : questionRow(sql, id)!.created_at
    sql.exec('UPDATE uj_questions SET listed = ?, created_at = ? WHERE post_id = ?', is ? 1 : 0, createdAt, id)
    sql.exec('UPDATE uj_tags SET question_count = question_count + ? WHERE id IN (SELECT tag_id FROM uj_question_tags WHERE question_id = ?)', step, id)
  } else {
    if (!is && questionRow(sql, post.question_id!)!.accepted_answer_id === id) setAccepted(sql, post.question_id!, null)
    sql.exec('UPDATE uj_questions SET answer_count = answer_count + ? WHERE post_id = ?', step, post.question_id!)
  }
  refreshHeat(sql, questionIdOf(post))
  if (is) index(sql, id)
  else {
    unindex(sql, id)
    sql.exec("UPDATE uj_reports SET status = 'handled', handled_by = ?, handled_at = ? WHERE post_id = ? AND status = 'open'", by, at, id)
  }
}

/** Brings a deleted post back as it was. When that is not known, it waits for review: it may have been refused. */
export function restoreStatus(sql: SqlStorage, post: PostRow, at: string): PostStatus {
  const status = post.deleted_from ?? 'pending'
  setStatus(sql, post.id, status, at, null, status === 'rejected' ? post.reject_reason : '')
  return status
}

/**
 * Takes a post out of the search index. FTS5 normally only marks a deleted text's words, which then stay in the database;
 * `secure-delete` removes them. The option is not part of a backup file, so it is checked here rather than set once.
 */
function unindex(sql: SqlStorage, id: number): void {
  if (!sql.exec("SELECT 1 FROM uj_search_config WHERE k = 'secure-delete' AND v = 1").toArray().length) sql.exec("INSERT INTO uj_search(uj_search, rank) VALUES ('secure-delete', 1)")
  sql.exec('DELETE FROM uj_search WHERE rowid = ?', id)
}
/** Writes the search row of a published post. */
function index(sql: SqlStorage, id: number): void {
  unindex(sql, id)
  sql.exec(`INSERT INTO uj_search (rowid, title, body) SELECT p.id, COALESCE(q.title, ''), p.body
    FROM uj_posts p LEFT JOIN uj_questions q ON q.post_id = p.id WHERE p.id = ?`, id)
}

/** The asker hears about an answer when it is published. */
export function announceAnswer(sql: SqlStorage, answerId: number, at: string): void {
  const answer = postRow(sql, answerId)!
  notify(sql, { userId: postRow(sql, answer.question_id!)!.author_id, kind: 'answer', postId: answerId, actorId: answer.author_id, at })
}

// ---- Tags ----

export const hasTags = (sql: SqlStorage) => sql.exec('SELECT 1 FROM uj_tags LIMIT 1').toArray().length > 0
/**
 * The ids of `tags`, making the ones that do not exist when the viewer may. A question needs one only once there are
 * tags: most members may not make any, so a new community could not ask its first question.
 */
function tagIds(sql: SqlStorage, viewer: Viewer, tags: TagRef[]): number[] | Fail {
  if (!tags.length && hasTags(sql)) return fail(MESSAGES.tags)
  const ids: number[] = []
  const unknown: TagRef[] = []
  for (const tag of tags) {
    const row = sql.exec<{ id: number }>('SELECT id FROM uj_tags WHERE slug = ?', tag.slug).toArray()[0]
    if (row) ids.push(row.id)
    else unknown.push(tag)
  }
  if (unknown.length && !viewer.rights.createTag) return fail(`Tag "${unknown[0]!.name}" belum ada. Pilih tag yang tersedia.`)
  for (const tag of unknown) ids.push(sql.exec<{ id: number }>('INSERT INTO uj_tags (slug, name) VALUES (?, ?) RETURNING id', tag.slug, tag.name).one().id)
  return ids
}
function setTags(sql: SqlStorage, questionId: number, ids: number[], listed: boolean): void {
  const before = sql.exec<{ tag_id: number }>('SELECT tag_id FROM uj_question_tags WHERE question_id = ?', questionId).toArray().map(row => row.tag_id)
  for (const id of before.filter(id => !ids.includes(id))) {
    sql.exec('DELETE FROM uj_question_tags WHERE question_id = ? AND tag_id = ?', questionId, id)
    if (listed) sql.exec('UPDATE uj_tags SET question_count = question_count - 1 WHERE id = ?', id)
  }
  for (const id of ids.filter(id => !before.includes(id))) {
    sql.exec('INSERT INTO uj_question_tags (question_id, tag_id) VALUES (?, ?)', questionId, id)
    if (listed) sql.exec('UPDATE uj_tags SET question_count = question_count + 1 WHERE id = ?', id)
  }
}
export const tagsOf = (sql: SqlStorage, questionId: number) => sql.exec<TagRef>(`SELECT t.slug, t.name FROM uj_question_tags l JOIN uj_tags t ON t.id = l.tag_id
  WHERE l.question_id = ? ORDER BY t.slug`, questionId).toArray()

// ---- Writing ----

export type Saved = { id: number; question_id: number; slug: string; status: PostStatus }
const saved = (sql: SqlStorage, id: number): Saved => {
  const post = postRow(sql, id)!, question = questionIdOf(post)
  return { id, question_id: question, slug: questionRow(sql, question)!.slug, status: post.status }
}
/** Whether a new account already has as many posts waiting as it may. */
const tooManyWaiting = (sql: SqlStorage, viewer: Viewer) => !viewer.rights.approved
  && sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM uj_posts WHERE author_id = ? AND status = 'pending'", viewer.id).one().n >= LIMITS.waiting

function insertPost(sql: SqlStorage, kind: PostKind, questionId: number | null, viewer: Viewer, body: string, at: string): number {
  ensureProfile(sql, viewer.id, at)
  return sql.exec<{ id: number }>(`INSERT INTO uj_posts (kind, question_id, author_id, body, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?) RETURNING id`, kind, questionId, viewer.id, body, at, at).one().id
}

/** A transaction that a refusal rolls back, so a check may come after a write it depends on. */
export function attempt<T>(storage: Storage, run: () => T | Fail): T | Fail {
  let refusal: Fail | null = null
  const stop = {}
  try {
    return storage.transactionSync(() => {
      const result = run()
      if (isFail(result)) { refusal = result; throw stop }
      return result
    })
  } catch (error) {
    if (error === stop && refusal) return refusal
    throw error
  }
}

export function ask(storage: Storage, userId: number, input: QuestionInput, now = Date.now()): Saved | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    const viewer = viewerOf(sql, userId)
    if (!viewer) return missing
    if (tooManyWaiting(sql, viewer)) return fail(MESSAGES.waiting)
    const tags = tagIds(sql, viewer, input.tags)
    if (isFail(tags)) return tags
    const over = spend(sql, viewer.id, 'question', now)
    if (over) return over
    const id = insertPost(sql, 'question', null, viewer, input.body, at)
    sql.exec('INSERT INTO uj_questions (post_id, title, slug, created_at) VALUES (?, ?, ?, ?)', id, input.title, questionSlug(input.title), at)
    setTags(sql, id, tags, false)
    if (viewer.rights.approved) setStatus(sql, id, 'published', at)
    return saved(sql, id)
  })
}

export function answer(storage: Storage, userId: number, questionId: number, input: { body: string }, now = Date.now()): Saved | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    const viewer = viewerOf(sql, userId)
    const question = questionRow(sql, questionId)
    if (!viewer || !question?.listed) return fail('Pertanyaan tidak ditemukan.', 404)
    if (question.closed_reason) return fail(MESSAGES.closed)
    if (ownAnswer(sql, viewer, questionId) !== null) return fail(MESSAGES.answered)
    if (tooManyWaiting(sql, viewer)) return fail(MESSAGES.waiting)
    const over = spend(sql, viewer.id, 'answer', now)
    if (over) return over
    const id = insertPost(sql, 'answer', questionId, viewer, input.body, at)
    if (viewer.rights.approved) { setStatus(sql, id, 'published', at); announceAnswer(sql, id, at) }
    return saved(sql, id)
  })
}
/** The viewer's published or waiting answer to a question: one per person. */
export const ownAnswer = (sql: SqlStorage, viewer: Viewer, questionId: number) => sql.exec<{ id: number }>(`SELECT id FROM uj_posts
  WHERE question_id = ? AND author_id = ? AND status IN ('published', 'pending') LIMIT 1`, questionId, viewer.id).toArray()[0]?.id ?? null

/** Own posts, except published ones after the approval was withdrawn; others' published posts from level 3; all for moderators. */
export function canEdit(viewer: Viewer | null, post: PostRow): boolean {
  if (!viewer || post.status === 'deleted') return false
  if (viewer.moderator) return true
  if (post.author_id === viewer.id) return viewer.rights.approved || post.status !== 'published'
  return post.status === 'published' && viewer.rights.editOthers
}
export const canRemove = (viewer: Viewer | null, post: PostRow) => viewer !== null && post.status !== 'deleted' && (viewer.moderator || post.author_id === viewer.id)

export function editable(sql: SqlStorage, userId: number, id: number): EditablePost | Fail {
  const viewer = viewerOf(sql, userId), post = postRow(sql, id)
  if (!post || !canSee(sql, viewer, post) || !canEdit(viewer, post)) return missing
  const question = questionRow(sql, questionIdOf(post))!
  return {
    id, kind: post.kind, title: question.title, body: post.body, tags: post.kind === 'question' ? tagsOf(sql, id).map(tag => tag.name) : [],
    updated_at: post.updated_at, mine: post.author_id === userId, question: { id: question.post_id, title: question.title, slug: question.slug },
  }
}

/** Saves an edit made from the version `updatedAt`. Editing one's rejected post sends it back to the review queue. */
export function edit(storage: Storage, userId: number, id: number, input: Record<string, unknown>, now = Date.now()): Saved | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    const viewer = viewerOf(sql, userId), post = postRow(sql, id)
    if (!viewer || !post || !canSee(sql, viewer, post) || !canEdit(viewer, post)) return missing
    if (input.updated_at !== post.updated_at) return fail(MESSAGES.stale, 409)
    const asked = post.kind === 'question' ? parseQuestion(input) : null
    const clean = asked ?? parseAnswer(input)
    if (isFail(clean)) return clean
    const own = post.author_id === viewer.id
    if (own && post.status === 'rejected') {
      if (tooManyWaiting(sql, viewer)) return fail(MESSAGES.waiting)
      if (post.kind === 'answer' && ownAnswer(sql, viewer, post.question_id!) !== null) return fail(MESSAGES.answered)
    }
    if (post.status === 'published' && !(own && now - Date.parse(post.updated_at) <= QUICK_EDIT)) {
      const question = post.kind === 'question' ? questionRow(sql, id)! : null
      sql.exec('INSERT INTO uj_revisions (post_id, editor_id, title, body, tags, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, viewer.id,
        question?.title ?? null, post.body, question ? JSON.stringify(tagsOf(sql, id).map(tag => tag.name)) : null, at)
    }
    // Never the same time twice: `updated_at` is what tells one version from the next.
    const updatedAt = at > post.updated_at ? at : new Date(Date.parse(post.updated_at) + 1).toISOString()
    ensureProfile(sql, viewer.id, at)
    sql.exec('UPDATE uj_posts SET body = ?, updated_at = ?, edited_by = ? WHERE id = ?', clean.body, updatedAt, viewer.id, id)
    if (asked && !isFail(asked)) {
      const tags = tagIds(sql, viewer, asked.tags)
      if (isFail(tags)) return tags
      setTags(sql, id, tags, post.status === 'published')
      sql.exec('UPDATE uj_questions SET title = ?, slug = ? WHERE post_id = ?', asked.title, questionSlug(asked.title), id)
    }
    if (post.status === 'published') index(sql, id)
    if (own && post.status === 'rejected') {
      setStatus(sql, id, viewer.rights.approved ? 'published' : 'pending', at)
      if (viewer.rights.approved && post.kind === 'answer') announceAnswer(sql, id, at)
    }
    if (!own) notify(sql, { userId: post.author_id, kind: 'edited', postId: id, actorId: viewer.id, at })
    return saved(sql, id)
  })
}

export function remove(storage: Storage, userId: number, id: number, now = Date.now()): { deleted: true } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    const viewer = viewerOf(sql, userId), post = postRow(sql, id)
    if (!viewer || !post || !canRemove(viewer, post)) return missing
    if (!viewer.moderator) {
      const question = questionRow(sql, questionIdOf(post))!
      if (post.kind === 'question' && question.answer_count > 0) return fail('Pertanyaan yang sudah dijawab tidak bisa dihapus.')
      if (question.accepted_answer_id === id) return fail('Jawaban yang diterima tidak bisa dihapus.')
    }
    const at = new Date(now).toISOString()
    sql.exec('UPDATE uj_posts SET updated_at = ? WHERE id = ?', at, id)
    setStatus(sql, id, 'deleted', at, viewer.id)
    return { deleted: true }
  })
}

// ---- Closing ----

export function close(storage: Storage, userId: number, id: number, reason: CloseReason, duplicateOf: number | null): { closed: true } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    if (!viewerOf(sql, userId)?.rights.close || !publicPost(sql, id) || !questionRow(sql, id)) return missing
    if (reason === 'duplicate' && (duplicateOf === null || duplicateOf === id || !questionRow(sql, duplicateOf)?.listed)) return fail('Pilih pertanyaan lain yang sama.')
    sql.exec('UPDATE uj_questions SET closed_reason = ?, duplicate_of = ? WHERE post_id = ?', reason, reason === 'duplicate' ? duplicateOf : null, id)
    return { closed: true }
  })
}
export function reopen(sql: SqlStorage, userId: number, id: number): { closed: false } | Fail {
  if (!viewerOf(sql, userId)?.rights.close || !publicPost(sql, id) || !questionRow(sql, id)) return missing
  sql.exec('UPDATE uj_questions SET closed_reason = NULL, duplicate_of = NULL WHERE post_id = ?', id)
  return { closed: false }
}
