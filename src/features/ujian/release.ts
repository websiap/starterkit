// What a participant sees of a finished exam, and when (SPEC 11). Everything that hides a key is decided here.
import type { Attempt } from './attempts'
import { phaseOf, type SessionTimes } from './clock'
import type { Answers, Exam, Ranking, Result } from './contract'
import type { PaperSource } from './exams'
import { orderQuestions, reviewQuestion } from './paper'
import { bestOf, ranked } from './stats'

export type Level = 'none' | 'score' | 'answers'
/** Sessions of the exam that are not over, or where somebody still works (a proctor may give time beyond the end). */
function liveSessions(sql: SqlStorage, examId: number, now: number): Set<number> {
  const sessions = sql.exec<SessionTimes & { id: number }>('SELECT id, starts_at, ends_at, paused_at, paused_seconds, closed_at FROM ujian_sessions WHERE exam_id = ?', examId).toArray()
  const working = sql.exec<{ id: number }>("SELECT DISTINCT a.session_id AS id FROM ujian_attempts a WHERE a.status <> 'submitted' AND a.session_id IN (SELECT id FROM ujian_sessions WHERE exam_id = ?)", examId).toArray()
  return new Set([...sessions.filter(session => phaseOf(session, now) !== 'done').map(session => session.id), ...working.map(row => row.id)])
}
/** For somebody who submitted in this session. */
export function levelOf(sql: SqlStorage, exam: Exam, sessionId: number, now: number): Level {
  const { release, shows } = exam.settings
  if (release === 'hand') return exam.released_at ? shows : 'none'
  const live = liveSessions(sql, exam.id, now)
  if (release === 'closed') return live.size ? 'none' : shows
  live.delete(sessionId)
  // Another group still has to take this exam: its answers would be passed on.
  return shows === 'answers' && live.size ? 'score' : shows
}

// When results come out, everybody looks at once. The ranking is kept in memory until an attempt is submitted or graded.
type Board = { rows: { id: number; participant: number | null; name: string; score: number | null; seconds: number }[]; list: { id: number; participant: number | null; name: string; place: number }[] }
const boards = new WeakMap<SqlStorage, Map<number, Board>>()
export const forgetRanking = (sql: SqlStorage, examId: number) => { boards.get(sql)?.delete(examId) }
function boardOf(sql: SqlStorage, examId: number): Board {
  const kept = boards.get(sql) ?? new Map<number, Board>()
  boards.set(sql, kept)
  const found = kept.get(examId)
  if (found) return found
  const rows = sql.exec<Board['rows'][number]>("SELECT a.id, a.participant_id AS participant, a.name, a.score, coalesce(a.seconds, 0) AS seconds FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ? AND a.status = 'submitted'", examId).toArray()
  const board = { rows, list: ranked(bestOf(rows)) }
  if (kept.size >= 20) kept.delete(kept.keys().next().value!)
  kept.set(examId, board)
  return board
}

/** A submitted attempt as its participant may see it, or null. */
export function resultOf(sql: SqlStorage, attempt: Attempt, source: PaperSource, now: number): Result | null {
  const level = attempt.status === 'submitted' ? levelOf(sql, source.exam, attempt.session_id, now) : 'none'
  if (level === 'none') return null
  const { settings } = source.exam, board = boardOf(sql, source.exam.id), { score } = attempt
  const mine = (row: { id: number; participant: number | null }) => attempt.participant_id === null ? row.id === attempt.id : row.participant === attempt.participant_id
  const tries = board.rows.filter(mine), best = tries.length > 1 ? Math.max(...tries.map(row => row.score ?? -1)) : -1
  const ranking: Ranking | null = settings.ranking ? {
    place: board.list.find(mine)?.place ?? null, of: board.list.length, top: board.list.slice(0, 10).map(({ place, name }) => ({ place, name })),
    final: board.rows.every(row => row.score !== null) && !liveSessions(sql, source.exam.id, now).size,
  } : null
  return { score, waiting: score === null, passed: score === null || settings.pass === null ? null : score >= settings.pass, best: best < 0 ? null : best, ranking, review: level === 'answers' ? reviewOf(attempt, source, settings.mixOptions) : null }
}
function reviewOf(attempt: Attempt, source: PaperSource, mix: boolean) {
  const answers = JSON.parse(attempt.answers) as Answers, scores = JSON.parse(attempt.scores ?? '{}') as Record<string, number | null>
  return {
    passages: source.passages,
    // A rubric is written for whoever grades, not for participants.
    items: orderQuestions(source.questions, attempt.seed, source.exam.settings.mixQuestions).map(question => reviewQuestion(question.type === 'essay' ? { ...question, content: { rubric: '' } } : question, attempt.seed, mix, answers[question.id], scores[question.id] ?? null)),
  }
}
