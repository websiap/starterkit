// Profiles and a member's own posts (docs/urunjawab/SPEC.md, sections 3, 4, and 10). Runs only inside the Durable Object.
import { LIMITS, fail, text, type Fail, type MyProfile, type PostListItem, type Profile } from './contract'
import { cached } from './cache'
import { plainText } from './markdown'
import type { PostRow } from './posts'
import { ensureProfile, levelOf, people, reputationOn, thresholds, viewerOf } from './viewer'

type ItemRow = Pick<PostRow, 'id' | 'kind' | 'status' | 'reject_reason' | 'vote_count' | 'created_at'> & { start: string; question: number; title: string; slug: string; accepted_answer_id: number | null }
const items = (sql: SqlStorage, where: string, ...params: unknown[]): PostListItem[] => sql.exec<ItemRow>(`SELECT p.id, p.kind, p.status, p.reject_reason, p.vote_count, p.created_at,
    substr(p.body, 1, 800) AS start, q.post_id AS question, q.title, q.slug, q.accepted_answer_id
  FROM uj_posts p JOIN uj_questions q ON q.post_id = COALESCE(p.question_id, p.id) WHERE ${where}`, ...params).toArray().map(row => ({
  id: row.id, kind: row.kind, status: row.status, reject_reason: row.reject_reason, excerpt: plainText(row.start, 180), vote_count: row.vote_count,
  accepted: row.kind === 'question' ? row.accepted_answer_id !== null : row.accepted_answer_id === row.id, created_at: row.created_at,
  question: { id: row.question, title: row.title, slug: row.slug },
}))

/** Everything the person wrote that is not deleted, newest first. */
export const myPosts = (sql: SqlStorage, userId: number): PostListItem[] => items(sql, "p.author_id = ? AND p.status != 'deleted' ORDER BY p.created_at DESC, p.id DESC LIMIT 200", userId)

/** A public profile with the newest published questions and answers. Moderators also learn whether the account is approved. */
export function profile(sql: SqlStorage, userId: number | null, handle: string): Profile | null {
  const row = cached(sql, `profile:${handle}`, () => {
    const found = sql.exec<{ user_id: number; bio: string; points: number; approved_at: string | null; is_moderator: number; role: string; joined: string }>(`SELECT p.user_id, p.bio, p.points,
      p.approved_at, p.is_moderator, u.role, COALESCE(NULLIF(u.created_at, ''), p.created_at) AS joined FROM uj_profiles p JOIN users u ON u.id = p.user_id WHERE p.handle = ?`, handle).toArray()[0]
    if (!found) return null
    const posts = (kind: string) => items(sql, "p.author_id = ? AND p.kind = ? AND p.status = 'published' AND q.listed = 1 ORDER BY p.created_at DESC, p.id DESC LIMIT 20", found.user_id, kind)
    const moderator = found.is_moderator === 1 || found.role === 'admin'
    return {
      userId: found.user_id, approved: moderator || found.approved_at !== null,
      view: {
        ...people(sql, [found.user_id])(found.user_id)!, bio: found.bio, level: reputationOn(sql) ? levelOf(sql, found.points) : null, moderator, joined: found.joined,
        questions: posts('question'), answers: posts('answer'), approval: null,
      } satisfies Profile,
    }
  })
  if (!row) return null
  return viewerOf(sql, userId)?.moderator && !row.view.moderator ? { ...row.view, approval: { user_id: row.userId, approved: row.approved } } : row.view
}

export function myProfile(sql: SqlStorage, userId: number): MyProfile {
  const row = sql.exec<{ handle: string; bio: string; points: number }>('SELECT handle, bio, points FROM uj_profiles WHERE user_id = ?', userId).toArray()[0]
  const points = Math.max(0, row?.points ?? 0)
  const reputation = reputationOn(sql)
  return {
    handle: row?.handle ?? null, bio: row?.bio ?? '', reputation,
    points: reputation ? points : 0, level: reputation ? levelOf(sql, points) : 1, thresholds: reputation ? [...thresholds(sql)] : [],
  }
}

export function saveBio(sql: SqlStorage, userId: number, value: unknown, now = Date.now()): MyProfile | Fail {
  const bio = text(value ?? '', [0, LIMITS.bio])
  if (bio === null) return fail('Bio paling banyak 300 karakter.')
  ensureProfile(sql, userId, new Date(now).toISOString())
  sql.exec('UPDATE uj_profiles SET bio = ? WHERE user_id = ?', bio, userId)
  return myProfile(sql, userId)
}
