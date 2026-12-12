// Development only: moves seeded data back in time so `bun run seed:demo` can build a month of history for Laporan
// Kinerja and Aktivitas (the API stamps everything "now"). Answers 404 outside `bun run dev` and Vitest
// (`import.meta.env.DEV` is false in `bun run build`, so production never runs it), to anyone but Pengelolaan, and once
// the company is more than a day old, so a dev database with real work is not rewritten by accident.
import { logActivity } from './activity'
import type { Failure } from './contract'
import { richFromText, plainText } from './richtext'
import { asPerson, type Storage } from './scope'

const DAY = 86_400_000
const notFound: Failure = { error: 'Tidak ditemukan.', status: 404 }

/** What to move back: every time must be in the past. */
export type BackdateInput = {
  /** A card's move rows in order (the first is its creation): the new time of each. */
  cards?: { id: number; at: number[] }[]
  /** A ticked checklist item: when it was ticked. */
  items?: { id: number; completedAt: number }[]
  /** A comment: when it was written. */
  comments?: { id: number; createdAt: number }[]
  /** Past rounds of a check-in, oldest first and newer than its existing rounds, with answers (plain text). */
  rounds?: { checkinId: number; opensAt: number; answers: { userId: number; text: string; createdAt: number }[] }[]
}

export type BackdateResult = { cards: number; items: number; comments: number; rounds: number; answers: number }

/** Activity and notifications written with an item share its time and actor: they move with it. */
function retime(sql: SqlStorage, actorId: number | null, from: number, to: number) {
  if (from === to) return
  sql.exec('UPDATE rt_activity SET created_at = ? WHERE created_at = ? AND actor_id IS ?', to, from, actorId)
  sql.exec('UPDATE rt_notifications SET created_at = ? WHERE created_at = ? AND actor_id IS ?', to, from, actorId)
}

const ascending = (times: number[]) => times.every((time, index) => index === 0 || time >= times[index - 1]!)

export function backdate(storage: Storage, userId: number, input: BackdateInput, dev = import.meta.env.DEV, now = Date.now()): BackdateResult | Failure {
  if (!dev) return notFound
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    if (person.role !== 'owner' && person.role !== 'admin') return notFound
    const oldest = sql.exec<{ at: number | null }>('SELECT MIN(joined_at) AS at FROM rt_members').one().at
    if (oldest === null || oldest < now - DAY) return { error: 'Hanya untuk database demo yang baru dibuat (kurang dari sehari).', status: 409 }
    return shiftHistory(sql, input, now)
  })
}

/**
 * Moves the given rows back in time and adds past check-in rounds, without the dev route's guards: also used by the
 * sample data (sample.ts), inside its own write. Call inside a transaction.
 */
export function shiftHistory(sql: SqlStorage, input: BackdateInput, now = Date.now()): BackdateResult | Failure {
  const past = (time: unknown) => typeof time === 'number' && Number.isSafeInteger(time) && time > 0 && time <= now
  const bad = (what: string): Failure => ({ error: `Data tidak valid: ${what}.`, status: 400 })

  // Check everything before the first write: a returned Failure does not roll back.
  const cards = (input.cards ?? []).map(card => {
    const moves = sql.exec<{ id: number; by: number | null; at: number; type: string }>(`SELECT m.id, m.by, m.at, l.complete_type AS type
      FROM rt_card_moves m JOIN rt_lists l ON l.id = m.to_list_id WHERE m.card_id = ? ORDER BY m.id`, card.id).toArray()
    const row = sql.exec<{ created_by: number | null; created_at: number; complete_type: string }>('SELECT created_by, created_at, complete_type FROM rt_cards WHERE id = ?', card.id).toArray()[0]
    return { ...card, moves, row }
  })
  for (const card of cards) {
    if (!card.row || !Array.isArray(card.at) || card.at.length !== card.moves.length || !card.at.every(past) || !ascending(card.at)) return bad(`kartu ${card.id}`)
  }
  const items = (input.items ?? []).map(item => ({
    ...item,
    row: sql.exec<{ completed_at: number | null; completed_by: number | null }>('SELECT completed_at, completed_by FROM rt_checklist_items WHERE id = ? AND completed = 1', item.id).toArray()[0],
  }))
  for (const item of items) if (!item.row || !past(item.completedAt)) return bad(`butir ceklis ${item.id}`)
  const comments = (input.comments ?? []).map(comment => ({
    ...comment,
    row: sql.exec<{ created_at: number; created_by: number | null }>('SELECT created_at, created_by FROM rt_comments WHERE id = ? AND deleted_at IS NULL', comment.id).toArray()[0],
  }))
  for (const comment of comments) if (!comment.row || !past(comment.createdAt)) return bad(`komentar ${comment.id}`)
  const rounds = (input.rounds ?? []).map(round => ({
    ...round,
    checkin: sql.exec<{ room_id: number; question: string }>('SELECT room_id, question FROM rt_checkins WHERE id = ?', round.checkinId).toArray()[0],
  }))
  for (const round of rounds) {
    if (!round.checkin || !past(round.opensAt) || !Array.isArray(round.answers)) return bad(`putaran ${round.checkinId}`)
    // Rounds are read in id order (the latest is the highest id): a past round goes after every round it has.
    const latest = sql.exec<{ at: number | null }>('SELECT MAX(opens_at) AS at FROM rt_checkin_rounds WHERE checkin_id = ?', round.checkinId).one().at
    const earlier = rounds.slice(0, rounds.indexOf(round)).filter(other => other.checkinId === round.checkinId).map(other => other.opensAt)
    if (Math.max(latest ?? 0, ...earlier) >= round.opensAt) return bad(`putaran ${round.checkinId} harus lebih baru dari putaran yang ada`)
    const users = new Set<number>()
    for (const answer of round.answers) {
      const member = sql.exec('SELECT 1 FROM rt_members WHERE user_id = ?', answer.userId).toArray().length
      if (!member || users.has(answer.userId) || !past(answer.createdAt) || answer.createdAt < round.opensAt || typeof answer.text !== 'string' || !richFromText(answer.text)) {
        return bad(`jawaban putaran ${round.checkinId}`)
      }
      users.add(answer.userId)
    }
  }

  for (const card of cards) {
    let setAt: number | null = null
    let type: string | null = null
    card.moves.forEach((move, index) => {
      const at = card.at[index]!
      sql.exec('UPDATE rt_card_moves SET at = ? WHERE id = ?', at, move.id)
      retime(sql, move.by, move.at, at)
      if (move.type !== type) setAt = move.type === 'todo' ? null : at
      type = move.type
    })
    const created = card.at[0]!
    const last = card.at.at(-1)!
    // A list's type changed since the last move: its cards' time stays.
    const completeSet = type === card.row!.complete_type ? setAt : undefined
    sql.exec(`UPDATE rt_cards SET created_at = ?, moved_at = ?, updated_at = ?${completeSet === undefined ? '' : ', complete_set_at = ?'} WHERE id = ?`,
      ...[created, last, last, ...(completeSet === undefined ? [] : [completeSet]), card.id])
    sql.exec('UPDATE rt_card_members SET added_at = ? WHERE card_id = ?', created, card.id)
    sql.exec('UPDATE rt_checklists SET created_at = ?, updated_at = ? WHERE card_id = ? AND created_at > ?', created, created, card.id, created)
  }
  for (const item of items) {
    sql.exec('UPDATE rt_checklist_items SET completed_at = ? WHERE id = ?', item.completedAt, item.id)
    if (item.row!.completed_at !== null) retime(sql, item.row!.completed_by, item.row!.completed_at, item.completedAt)
  }
  for (const comment of comments) {
    sql.exec('UPDATE rt_comments SET created_at = ?, updated_at = ? WHERE id = ?', comment.createdAt, comment.createdAt, comment.id)
    retime(sql, comment.row!.created_by, comment.row!.created_at, comment.createdAt)
  }
  let answers = 0
  for (const round of rounds) {
    const roundId = sql.exec<{ id: number }>('INSERT INTO rt_checkin_rounds (checkin_id, opens_at) VALUES (?, ?) RETURNING id', round.checkinId, round.opensAt).one().id
    for (const answer of round.answers) {
      const doc = richFromText(answer.text)!
      sql.exec('INSERT INTO rt_checkin_answers (round_id, checkin_id, user_id, body, body_text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        roundId, round.checkinId, answer.userId, JSON.stringify(doc), plainText(doc), answer.createdAt)
      logActivity(sql, { roomId: round.checkin!.room_id, actorId: answer.userId, action: 'checkin.answer', targetType: 'checkin', targetId: round.checkinId,
        summary: { name: round.checkin!.question, text: plainText(doc).slice(0, 140) } }, answer.createdAt)
      answers++
    }
  }
  return { cards: cards.length, items: items.length, comments: comments.length, rounds: rounds.length, answers }
}

/** Narrows a request body to `BackdateInput` (the server checks every row). */
export function parseBackdate(body: unknown): BackdateInput | null {
  if (!body || typeof body !== 'object') return null
  const input = body as Record<string, unknown>
  for (const key of ['cards', 'items', 'comments', 'rounds']) {
    if (input[key] !== undefined && (!Array.isArray(input[key]) || (input[key] as unknown[]).some(entry => !entry || typeof entry !== 'object'))) return null
  }
  return input as BackdateInput
}
