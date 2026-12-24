// Votes, accepted answers, and comments (docs/urunjawab/SPEC.md, sections 5 and 6). Runs only inside the Durable Object.
import { LIMITS, MESSAGES, fail, missing, text, type Fail } from './contract'
import { notify } from './notifications'
import { addPoints, attempt, postRow, publicPost, refreshHeat, setAccepted, votePoints, type Storage } from './posts'
import { spend } from './rate'
import { ensureProfile, thresholds, viewerOf } from './viewer'

/** Sets the person's vote on a post to up (1), down (-1), or none (0). */
export function vote(storage: Storage, userId: number, postId: number, value: -1 | 0 | 1, now = Date.now()): { vote_count: number; my_vote: number } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    const viewer = viewerOf(sql, userId), post = publicPost(sql, postId)
    if (!viewer || !post) return missing
    if (!viewer.rights.approved) return fail(MESSAGES.approval, 403)
    if (post.author_id === viewer.id) return fail('Kamu tidak bisa memberi suara pada tulisanmu sendiri.')
    if (value === -1 && !viewer.rights.downvote) return fail(`Kamu perlu ${thresholds(sql)[0].toLocaleString('id-ID')} poin untuk memberi suara turun.`, 403)
    const before = sql.exec<{ value: number }>('SELECT value FROM uj_votes WHERE post_id = ? AND voter_id = ?', postId, viewer.id).toArray()[0]?.value ?? 0
    if (before !== value) {
      if (value === 0) sql.exec('DELETE FROM uj_votes WHERE post_id = ? AND voter_id = ?', postId, viewer.id)
      else {
        const over = spend(sql, viewer.id, 'vote', now)
        if (over) return over
        sql.exec(`INSERT INTO uj_votes (post_id, voter_id, value, created_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(post_id, voter_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at`, postId, viewer.id, value, new Date(now).toISOString())
      }
      sql.exec('UPDATE uj_posts SET vote_count = vote_count + ? WHERE id = ?', value - before, postId)
      addPoints(sql, post.author_id, votePoints(post.kind, value) - votePoints(post.kind, before))
      if (post.kind === 'question') refreshHeat(sql, postId)
    }
    return { vote_count: post.vote_count + value - before, my_vote: value }
  })
}

/** The asker marks an answer as the one that solved it, or takes that back. */
export function accept(storage: Storage, userId: number, answerId: number, accepted: boolean, now = Date.now()): { accepted_answer_id: number | null } | Fail {
  const { sql } = storage
  return attempt(storage, () => {
    const post = publicPost(sql, answerId)
    if (!viewerOf(sql, userId) || post?.kind !== 'answer' || postRow(sql, post.question_id!)!.author_id !== userId) return missing
    const current = sql.exec<{ accepted_answer_id: number | null }>('SELECT accepted_answer_id FROM uj_questions WHERE post_id = ?', post.question_id!).one().accepted_answer_id
    if (accepted ? current === answerId : current !== answerId) return { accepted_answer_id: current }
    setAccepted(sql, post.question_id!, accepted ? answerId : null)
    if (accepted) notify(sql, { userId: post.author_id, kind: 'accepted', postId: answerId, actorId: userId, at: new Date(now).toISOString() })
    return { accepted_answer_id: accepted ? answerId : null }
  })
}

/** `@handle` in a comment, each once, in order. */
export const mentionedHandles = (body: string) => [...new Set([...body.matchAll(/(?<![\w@/.-])@([a-z0-9]+(?:-[a-z0-9]+)*)/g)].map(match => match[1]!))]

export function comment(storage: Storage, userId: number, postId: number, input: unknown, now = Date.now()): { id: number } | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    const viewer = viewerOf(sql, userId), post = publicPost(sql, postId)
    if (!viewer || !post) return missing
    if (!viewer.rights.approved) return fail(MESSAGES.approval, 403)
    const body = text(input, LIMITS.comment)
    if (!body) return fail(MESSAGES.comment)
    const over = spend(sql, viewer.id, 'comment', now)
    if (over) return over
    ensureProfile(sql, viewer.id, at)
    const { id } = sql.exec<{ id: number }>('INSERT INTO uj_comments (post_id, author_id, body, created_at) VALUES (?, ?, ?, ?) RETURNING id', postId, viewer.id, body, at).one()
    notify(sql, { userId: post.author_id, kind: 'comment', postId, commentId: id, actorId: viewer.id, at })
    for (const handle of mentionedHandles(body).slice(0, LIMITS.mentions)) {
      const person = sql.exec<{ user_id: number }>('SELECT user_id FROM uj_profiles WHERE handle = ?', handle).toArray()[0]
      // The post's author already hears about the comment itself.
      if (person && person.user_id !== post.author_id) notify(sql, { userId: person.user_id, kind: 'mention', postId, commentId: id, actorId: viewer.id, at })
    }
    return { id }
  })
}

export function removeComment(storage: Storage, userId: number, id: number, now = Date.now()): { deleted: true } | Fail {
  const { sql } = storage, at = new Date(now).toISOString()
  return attempt(storage, () => {
    const viewer = viewerOf(sql, userId)
    const row = sql.exec<{ author_id: number | null }>('SELECT author_id FROM uj_comments WHERE id = ? AND deleted_at IS NULL', id).toArray()[0]
    if (!viewer || !row || !(viewer.moderator || row.author_id === viewer.id)) return fail('Komentar tidak ditemukan.', 404)
    sql.exec('UPDATE uj_comments SET deleted_at = ? WHERE id = ?', at, id)
    sql.exec("UPDATE uj_reports SET status = 'handled', handled_by = ?, handled_at = ? WHERE comment_id = ? AND status = 'open'", viewer.id, at, id)
    return { deleted: true }
  })
}
