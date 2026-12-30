// What the public pages read: lists, a question with its answers, history, tags, search, and the sitemap
// (docs/urunjawab/SPEC.md, sections 4 and 7). Runs only inside the Durable Object and never writes.
import {
  LIMITS, missing,
  type CommentView, type Fail, type PostView, type QuestionList, type QuestionPage, type QuestionRef, type QuestionSummary, type Revision, type RevisionPage, type Sort, type Tag, type TagRef,
} from './contract'
import { cached, keptBySize } from './cache'
import { plainText } from './markdown'
import { canEdit, canRemove, canSee, ownAnswer, postRow, questionIdOf, questionRow, tagsOf, type PostRow } from './posts'
import { mentionedHandles } from './reactions'
import { ftsQuery, likePattern, subjectWords, wordsOf } from './search-query'
import { people, viewerOf, type Viewer } from './viewer'

const marks = (values: readonly unknown[]) => values.map(() => '?').join()
export const questionRef = (sql: SqlStorage, id: number): QuestionRef => {
  const { post_id, title, slug } = questionRow(sql, id)!
  return { id: post_id, title, slug }
}

// ---- Lists ----

type SummaryRow = {
  post_id: number; title: string; slug: string; hot: number; created_at: string; answer_count: number; accepted_answer_id: number | null; closed_reason: string | null
  start: string; vote_count: number; author_id: number | null
}
const SUMMARY = `q.post_id, q.title, q.slug, q.hot, q.created_at, q.answer_count, q.accepted_answer_id, q.closed_reason,
  substr(p.body, 1, 800) AS start, p.vote_count, p.author_id`

function summaries(sql: SqlStorage, rows: SummaryRow[]): QuestionSummary[] {
  if (!rows.length) return []
  const ids = rows.map(row => row.post_id)
  const tags = new Map<number, TagRef[]>()
  for (const { question_id, slug, name } of sql.exec<TagRef & { question_id: number }>(`SELECT l.question_id, t.slug, t.name FROM uj_question_tags l
    JOIN uj_tags t ON t.id = l.tag_id WHERE l.question_id IN (${marks(ids)}) ORDER BY t.slug`, ...ids)) {
    tags.set(question_id, [...tags.get(question_id) ?? [], { slug, name }])
  }
  const person = people(sql, rows.map(row => row.author_id))
  return rows.map(row => ({
    id: row.post_id, title: row.title, slug: row.slug, excerpt: plainText(row.start, 180), tags: tags.get(row.post_id) ?? [], vote_count: row.vote_count,
    answer_count: row.answer_count, accepted: row.accepted_answer_id !== null, closed: row.closed_reason !== null, author: person(row.author_id), created_at: row.created_at,
  }))
}

/**
 * A tag with more questions than this is not sorted as a whole: `terbaru` follows the order in which they were asked
 * (not published, which differs only by the time a review took), and the other sorts look at this many of the newest.
 */
const SMALL_TAG = 500

/** One page of listed questions. `cursor` is the `next` of the page before; one that is not valid starts at the top. */
export function listQuestions(sql: SqlStorage, sort: Sort, tag: Tag | null, cursor: string | null): QuestionList {
  return cached(sql, `list:${sort}:${tag?.id ?? ''}:${cursor ?? ''}`, () => {
    const column = sort === 'ramai' ? 'hot' : 'created_at'
    const large = tag !== null && tag.question_count > SMALL_TAG, asAsked = large && sort === 'terbaru'
    const where = ['q.listed = 1'], params: unknown[] = []
    if (sort === 'belum') where.push('q.answer_count = 0 AND q.closed_reason IS NULL')
    // CROSS JOIN keeps SQLite to the order written here.
    let from = 'uj_questions q'
    if (tag) {
      const tagged = 'SELECT question_id FROM uj_question_tags WHERE tag_id = ?'
      from = `(${tagged}${large && !asAsked ? ` ORDER BY question_id DESC LIMIT ${SMALL_TAG}` : ''}) l CROSS JOIN uj_questions q ON q.post_id = l.question_id`
      params.push(tag.id)
    }
    const at = cursor?.match(/^([-\d.e+:TZ]{1,40})_(\d{1,16})$/)
    const value = at && (column === 'hot' ? Number(at[1]) : at[1])
    if (at && asAsked) { where.push('l.question_id < ?'); params.push(Number(at[2])) }
    else if (at && !Number.isNaN(value)) { where.push(`(q.${column}, q.post_id) < (?, ?)`); params.push(value, Number(at[2])) }
    const ids = sql.exec<{ post_id: number }>(`SELECT q.post_id FROM ${from} WHERE ${where.join(' AND ')}
      ORDER BY ${asAsked ? 'l.question_id DESC' : `q.${column} DESC, q.post_id DESC`} LIMIT ?`, ...params, LIMITS.page + 1).toArray().map(row => row.post_id)
    const rows = summaryRows(sql, ids.slice(0, LIMITS.page))
    const last = rows.at(-1)
    return { items: summaries(sql, rows), next: ids.length > LIMITS.page && last ? `${last[column]}_${last.post_id}` : null }
  })
}
/** Listed questions in the order of `ids`. */
function summaryRows(sql: SqlStorage, ids: number[]): SummaryRow[] {
  if (!ids.length) return []
  const rows = new Map(sql.exec<SummaryRow>(`SELECT ${SUMMARY} FROM uj_questions q JOIN uj_posts p ON p.id = q.post_id
    WHERE q.post_id IN (${marks(ids)}) AND q.listed = 1`, ...ids).toArray().map(row => [row.post_id, row]))
  return ids.flatMap(id => rows.get(id) ?? [])
}

export const listTags = (sql: SqlStorage): Tag[] =>
  cached(sql, 'tags', () => sql.exec<Tag>('SELECT * FROM uj_tags ORDER BY question_count DESC, name COLLATE NOCASE').toArray())
export const findTag = (sql: SqlStorage, slug: string): Tag | null => listTags(sql).find(tag => tag.slug === slug) ?? null

// ---- A question ----

/**
 * A question with one page of its answers. `answerId` picks the page that answer is on, so a link to an answer keeps
 * working. The result is the same for every visitor and is kept in memory for them.
 */
export function questionPage(sql: SqlStorage, userId: number | null, id: number, page: number, answerId: number | null): QuestionPage | null {
  const viewer = viewerOf(sql, userId)
  return viewer ? readQuestion(sql, viewer, id, page, answerId) : cached(sql, `question:${id}:${page}:${answerId ?? ''}`, () => readQuestion(sql, null, id, page, answerId))
}

function readQuestion(sql: SqlStorage, viewer: Viewer | null, id: number, wantedPage: number, answerId: number | null): QuestionPage | null {
  const post = postRow(sql, id), question = questionRow(sql, id)
  if (!post || !question || !canSee(sql, viewer, post)) return null
  // Its author also finds an answer that waits or was rejected here.
  const order = sql.exec<{ id: number }>(`SELECT id FROM uj_posts WHERE question_id = ? AND (status = 'published' OR (author_id = ? AND status IN ('pending', 'rejected')))
    ORDER BY id = ? DESC, vote_count DESC, id`, id, viewer?.id ?? null, question.accepted_answer_id).toArray().map(row => row.id)
  const pages = Math.max(1, Math.ceil(order.length / LIMITS.page))
  const at = answerId === null ? -1 : order.indexOf(answerId)
  const page = at >= 0 ? Math.floor(at / LIMITS.page) + 1 : Math.min(Math.max(1, wantedPage), pages)
  const ids = order.slice((page - 1) * LIMITS.page, page * LIMITS.page)
  const rows = new Map(ids.length ? sql.exec<PostRow>(`SELECT * FROM uj_posts WHERE id IN (${marks(ids)})`, ...ids).toArray().map(row => [row.id, row]) : [])
  const views = postViews(sql, viewer, [post, ...ids.map(id => rows.get(id)!)])
  const handles = [...new Set(views.flatMap(view => view.comments.flatMap(comment => mentionedHandles(comment.body))))].slice(0, 100)
  return {
    question: {
      ...views[0]!, title: question.title, slug: question.slug, tags: tagsOf(sql, id), answer_count: question.answer_count, accepted_answer_id: question.accepted_answer_id,
      closed_reason: question.closed_reason, duplicate_of: question.duplicate_of !== null && questionRow(sql, question.duplicate_of)!.listed ? questionRef(sql, question.duplicate_of) : null,
    },
    answers: views.slice(1), page, pages, own_answer: viewer && ownAnswer(sql, viewer, id), rights: viewer?.rights ?? null,
    mentions: handles.length ? sql.exec<{ handle: string }>(`SELECT handle FROM uj_profiles WHERE handle IN (${marks(handles)})`, ...handles).toArray().map(row => row.handle) : [],
  }
}

function postViews(sql: SqlStorage, viewer: Viewer | null, posts: PostRow[]): PostView[] {
  const ids = posts.map(post => post.id)
  const comments = sql.exec<{ id: number; post_id: number; author_id: number | null; body: string; created_at: string }>(`SELECT id, post_id, author_id, body, created_at
    FROM uj_comments WHERE post_id IN (${marks(ids)}) AND deleted_at IS NULL ORDER BY id`, ...ids).toArray()
  const edited = new Set(sql.exec<{ post_id: number }>(`SELECT DISTINCT post_id FROM uj_revisions WHERE post_id IN (${marks(ids)})`, ...ids).toArray().map(row => row.post_id))
  const votes = new Map(viewer ? sql.exec<{ post_id: number; value: number }>(`SELECT post_id, value FROM uj_votes WHERE voter_id = ? AND post_id IN (${marks(ids)})`, viewer.id, ...ids)
    .toArray().map(row => [row.post_id, row.value as 1 | -1]) : [])
  const person = people(sql, [...[...posts, ...comments].map(row => row.author_id), ...posts.map(post => post.erased_by)])
  const mine = (row: { author_id: number | null }) => viewer !== null && row.author_id === viewer.id
  return posts.map(post => ({
    id: post.id, kind: post.kind, status: post.status, reject_reason: post.reject_reason, body: post.body, vote_count: post.vote_count, my_vote: votes.get(post.id) ?? 0,
    created_at: post.created_at, edited: edited.has(post.id), author: person(post.author_id), mine: mine(post),
    erased: post.erased_at === null ? null : { by: person(post.erased_by), at: post.erased_at },
    comments: comments.filter(comment => comment.post_id === post.id).map((comment): CommentView => ({
      id: comment.id, body: comment.body, author: person(comment.author_id), created_at: comment.created_at, mine: mine(comment),
    })),
    can: { edit: canEdit(viewer, post), remove: canRemove(viewer, post), history: post.erased_at === null && edited.has(post.id) && viewer?.rights.approved === true },
  }))
}

/** Every version of a post, the current one first. Each names who made that version, and when. */
export function history(sql: SqlStorage, userId: number, id: number): RevisionPage | Fail {
  const viewer = viewerOf(sql, userId), post = postRow(sql, id)
  if (!viewer?.rights.approved || !post || post.erased_at !== null || !canSee(sql, viewer, post)) return missing
  type Row = { id: number; editor_id: number | null; title: string | null; body: string; tags: string | null; created_at: string; removed_by: number | null; removed_at: string | null }
  const old = sql.exec<Row>('SELECT id, editor_id, title, body, tags, created_at, removed_by, removed_at FROM uj_revisions WHERE post_id = ? ORDER BY id', id).toArray()
  const question = questionRef(sql, questionIdOf(post))
  const isQuestion = post.kind === 'question'
  const person = people(sql, [post.author_id, ...old.flatMap(row => [row.editor_id, row.removed_by])])
  const contents = [...old.map(row => ({
    id: row.id, title: row.title, body: row.body, tags: row.tags ? JSON.parse(row.tags) as string[] : [],
    removed: row.removed_at === null ? null : { by: viewer.moderator ? person(row.removed_by) : null, at: row.removed_at },
  })), { id: null, title: isQuestion ? question.title : null, body: post.body, tags: isQuestion ? tagsOf(sql, id).map(tag => tag.name) : [], removed: null }]
  // A revision row holds the version an edit replaced, so version n was made by the edit of row n - 1.
  const revisions = contents.map((content, n): Revision => n === 0
    ? { ...content, editor: person(post.author_id), created_at: post.created_at }
    : { ...content, editor: person(old[n - 1]!.editor_id), created_at: old[n - 1]!.created_at })
  return { question, kind: post.kind, post_id: id, mine: post.author_id === viewer.id, moderate: viewer.moderator, revisions: revisions.reverse() }
}

// ---- Search ----

/** Of the posts that match, only this many of the newest are ranked, so a word that is everywhere does not read them all. */
const RANKED = 500
/** Posts kept from the ranking, best first; enough for several pages. */
const CANDIDATES = 200
/** Words under 3 characters have no trigram: they are looked for in the titles of the newest questions. */
const SHORT_WORD_TITLES = 1000

/** Listed questions whose title, body, or an answer has every word; the best match first, each question once. */
export function search(sql: SqlStorage, query: string, page: number): QuestionList {
  const words = wordsOf(query)
  if (!words.length) return { items: [], next: null }
  return cached(sql, `search:${words.join(' ')}:${page}`, () => {
    const long = words.filter(word => [...word].length >= 3), short = words.filter(word => [...word].length < 3)
    const inTitle = short.map(() => "q.title LIKE ? ESCAPE '\\'").join(' AND ') || '1'
    const patterns = short.map(likePattern)
    const found = long.length
      ? sql.exec<{ id: number }>(`SELECT q.post_id AS id FROM (SELECT id, rank FROM (SELECT rowid AS id, bm25(uj_search, 5, 1) AS rank FROM uj_search WHERE uj_search MATCH ? ORDER BY rowid DESC LIMIT ${RANKED}) ORDER BY rank LIMIT ${CANDIDATES}) s
          CROSS JOIN uj_posts p ON p.id = s.id CROSS JOIN uj_questions q ON q.post_id = COALESCE(p.question_id, p.id)
          WHERE q.listed = 1 AND ${inTitle} ORDER BY s.rank`, ftsQuery(long), ...patterns)
      : sql.exec<{ id: number }>(`SELECT q.post_id AS id FROM (SELECT post_id, title FROM uj_questions WHERE listed = 1 ORDER BY created_at DESC, post_id DESC LIMIT ${SHORT_WORD_TITLES}) q
          WHERE ${inTitle} LIMIT ${CANDIDATES}`, ...patterns)
    const ids = [...new Set(found.toArray().map(row => row.id))]
    const start = (page - 1) * LIMITS.page
    return { items: summaries(sql, summaryRows(sql, ids.slice(start, start + LIMITS.page))), next: ids.length > start + LIMITS.page ? String(page + 1) : null }
  })
}

export type Similar = QuestionRef & { answer_count: number; accepted: boolean }
/** Titles looked at for one word: a word with more says little about the subject. */
const TITLES_PER_WORD = 100
/** Up to 5 questions whose title shares words with `title`, shown while someone types one. A rare word counts for more. */
export function similar(sql: SqlStorage, title: string): Similar[] {
  const scores = new Map<number, number>()
  for (const word of subjectWords(title)) {
    const ids = sql.exec<{ id: number }>(`SELECT rowid AS id FROM uj_search WHERE uj_search MATCH ? ORDER BY rowid DESC LIMIT ${TITLES_PER_WORD}`, `title : ${ftsQuery([word])}`).toArray()
    for (const { id } of ids) scores.set(id, (scores.get(id) ?? 0) + 1 / Math.sqrt(ids.length))
  }
  const best = [...scores].sort((a, b) => b[1] - a[1] || b[0] - a[0]).slice(0, LIMITS.similar).map(([id]) => id)
  if (!best.length) return []
  type Row = QuestionRef & { answer_count: number; accepted_answer_id: number | null }
  const rows = new Map(sql.exec<Row>(`SELECT post_id AS id, title, slug, answer_count, accepted_answer_id FROM uj_questions WHERE listed = 1 AND post_id IN (${marks(best)})`, ...best)
    .toArray().map(({ accepted_answer_id, ...row }) => [row.id, { ...row, accepted: accepted_answer_id !== null }]))
  return best.flatMap(id => rows.get(id) ?? [])
}

// ---- Sitemap ----

export type Sitemap = { questions: { id: number; slug: string; updated_at: string }[]; tags: string[] }
/** One sitemap file may hold 50,000 addresses. */
const SITEMAP = 49_000
/** Every question and tag in use. It reads the whole table, so a large one is kept for hours whatever is written. */
export const sitemap = (sql: SqlStorage): Sitemap => keptBySize(sql, 'sitemap', () => ({
  questions: sql.exec<Sitemap['questions'][number]>(`SELECT q.post_id AS id, q.slug, p.updated_at FROM uj_questions q JOIN uj_posts p ON p.id = q.post_id
    WHERE q.listed = 1 ORDER BY q.created_at DESC, q.post_id DESC LIMIT ${SITEMAP}`).toArray(),
  tags: listTags(sql).filter(tag => tag.question_count > 0).slice(0, 900).map(tag => tag.slug),
}), value => value.questions.length)
