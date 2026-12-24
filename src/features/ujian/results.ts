// Results as the exam's owner sees and changes them (SPEC 10 and 11): everybody's score, release, essays, a corrected key.
import { analyse } from './analysis'
import type { Attempt } from './attempts'
import { phaseOf } from './clock'
import { conflict, integer, invalid, isError, missing, type Analysis, type Answers, type AppError, type AttemptReview, type EssayPage, type ExamQuestion, type Recap, type ResultRow, type ResultsPage, type Violation } from './contract'
import { NOW, forgetPaper, ownExam, paperOf, type PaperSource } from './exams'
import { pointsOf, totalScore } from './grade'
import { reviewQuestion } from './paper'
import { correctKey } from './question'
import { forgetRanking } from './release'
import { absentOf } from './schedule'
import type { Session } from './sessions'
import { bestOf } from './stats'

type Scores = Record<string, number | null>
const DRAFT = conflict('Ujian ini belum terbit.')
/** The published exam with its questions, when this person may work on it. */
function ownPaper(sql: SqlStorage, userId: number, examId: number): PaperSource | AppError {
  const own = ownExam(sql, userId, examId)
  return isError(own) ? own : own.exam.status === 'draft' ? DRAFT : paperOf(sql, examId)!
}
const ROW = `a.id, a.participant_id AS participant, a.name, coalesce(p.number, '') AS number, a.group_name AS "group", a.session_id AS session, a.score, coalesce(a.seconds, 0) AS seconds, a.violations, a.submitted_at, a.submitted_by`
const FROM = 'ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id LEFT JOIN ujian_participants p ON p.id = a.participant_id'
const NONE: Omit<ResultsPage, 'sessions'> = { rows: [], working: 0, absent: [], essays: [] }

export function resultsPage(sql: SqlStorage, userId: number, examId: number): ResultsPage | AppError {
  const source = ownPaper(sql, userId, examId), now = Date.now()
  if (isError(source)) return source === DRAFT ? { ...NONE, sessions: [] } : source
  const sessions = sql.exec<Session>('SELECT * FROM ujian_sessions WHERE exam_id = ? ORDER BY starts_at, id', examId).toArray(), done = sessions.filter(session => phaseOf(session, now) === 'done')
  const rows = sql.exec<Omit<ResultRow, 'tries'> & { scores: string }>(`SELECT ${ROW}, a.scores FROM ${FROM} WHERE s.exam_id = ? AND a.status = 'submitted' ORDER BY a.id`, examId).toArray()
  const all = rows.map(row => JSON.parse(row.scores) as Scores), absent = new Map(done.flatMap(session => absentOf(sql, session).map(person => [person.id, { name: person.name, number: person.number, group: person.group_name, session: session.id }] as const)))
  return {
    sessions: sessions.map(session => ({ id: session.id, name: session.name, phase: phaseOf(session, now) })), rows: bestOf(rows).map(({ scores: _, ...row }) => row), absent: [...absent.values()],
    working: sql.exec<{ n: number }>("SELECT count(*) AS n FROM ujian_attempts WHERE status <> 'submitted' AND session_id IN (SELECT id FROM ujian_sessions WHERE exam_id = ?)", examId).one().n,
    // An empty essay scored 0 by itself: nothing to grade.
    essays: source.questions.flatMap((question, i) => question.type !== 'essay' ? [] : [{ id: question.id, n: i + 1, body: question.body, points: question.points, waiting: all.filter(scores => scores[question.id] === null).length }]),
  }
}

/** One participant's every answer beside the key; also while they still work. */
export function reviewAttempt(sql: SqlStorage, userId: number, examId: number, attemptId: number): AttemptReview | AppError {
  const source = ownPaper(sql, userId, examId)
  if (isError(source)) return source
  const attempt = sql.exec<Attempt>('SELECT * FROM ujian_attempts WHERE id = ? AND exam_id = ?', attemptId, examId).toArray()[0]
  if (!attempt) return missing('Hasil')
  const answers = JSON.parse(attempt.answers) as Answers, scores = JSON.parse(attempt.scores ?? '{}') as Scores
  return {
    id: attempt.id, exam_id: examId, row: sql.exec<Omit<ResultRow, 'tries'>>(`SELECT ${ROW} FROM ${FROM} WHERE a.id = ?`, attemptId).one(), started_at: attempt.started_at,
    session: sql.exec<{ name: string }>('SELECT name FROM ujian_sessions WHERE id = ?', attempt.session_id).one().name, passages: source.passages,
    items: source.questions.map(question => reviewQuestion(question, '', false, answers[question.id], scores[question.id] ?? null)),
    leaves: sql.exec<{ kind: Violation; created_at: string }>('SELECT kind, created_at FROM ujian_violations WHERE attempt_id = ? ORDER BY n', attemptId).toArray(),
    others: attempt.participant_id === null ? [] : sql.exec<{ id: number; try: number; score: number | null }>("SELECT id, try, score FROM ujian_attempts WHERE participant_id = ? AND exam_id = ? AND status = 'submitted' ORDER BY try", attempt.participant_id, examId).toArray(),
  }
}

/** What the spreadsheet needs besides the results page: points and answers of the attempts that count. */
export function recap(sql: SqlStorage, userId: number, examId: number): Recap | AppError {
  const source = ownPaper(sql, userId, examId)
  if (isError(source)) return source
  const rows = sql.exec<{ id: number; participant: number | null; score: number | null; seconds: number; scores: string; answers: string }>("SELECT a.id, a.participant_id AS participant, a.score, coalesce(a.seconds, 0) AS seconds, a.scores, a.answers FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ? AND a.status = 'submitted' ORDER BY a.id", examId).toArray()
  return { questions: source.questions, rows: bestOf(rows).map(({ id, scores, answers }) => ({ id, scores: JSON.parse(scores), answers: JSON.parse(answers) })) }
}

/** How each question did (SPEC 12), read when somebody opens it. */
export function analysis(sql: SqlStorage, userId: number, examId: number): Analysis | AppError {
  const source = ownPaper(sql, userId, examId)
  if (isError(source)) return source
  const rows = sql.exec<Graded>("SELECT a.id, a.score, a.scores, a.answers FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ? AND a.status = 'submitted' AND a.try = 1", examId).toArray()
  return analyse(source.questions, rows.map(row => ({ id: row.id, score: row.score, scores: JSON.parse(row.scores), answers: JSON.parse(row.answers) })))
}

/** Shows the results to participants, or takes them back. Only for an exam whose owner decides when. */
export function releaseExam(sql: SqlStorage, userId: number, examId: number, on: boolean): { released_at: string | null } | AppError {
  const source = ownPaper(sql, userId, examId)
  if (isError(source)) return source
  if (source.exam.settings.release !== 'hand') return conflict('Hasil ujian ini diumumkan otomatis. Ubah dulu di Pengaturan, bagian Hasil.')
  const released_at = on ? source.exam.released_at ?? NOW() : null
  sql.exec('UPDATE ujian_exams SET released_at = ? WHERE id = ?', released_at, examId)
  forgetPaper(sql, examId)
  return { released_at }
}

/** Writes an attempt's points again when they changed. */
function rescore(sql: SqlStorage, attempt: { id: number; score: number | null }, before: Scores, after: Scores, questions: readonly ExamQuestion[]): boolean {
  const score = totalScore([...questions], after)
  if (score === attempt.score && Object.keys(after).every(id => after[id] === before[id])) return false
  sql.exec('UPDATE ujian_attempts SET scores = ?, score = ? WHERE id = ?', JSON.stringify(after), score, attempt.id)
  return true
}
type Graded = { id: number; score: number | null; scores: string; answers: string }
const submitted = (sql: SqlStorage, examId: number) => sql.exec<Graded>("SELECT a.id, a.score, a.scores, a.answers FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ? AND a.status = 'submitted'", examId).toArray()

/**
 * Corrects a published question's key or points and grades every submitted attempt again in the same write (SPEC 7). Points a
 * teacher gave for an essay stay, but never more than the question is worth now.
 */
export function correctExamKey(sql: SqlStorage, userId: number, examId: number, questionId: number, input: Record<string, unknown>): { changed: number; graded: number } | AppError {
  const source = ownPaper(sql, userId, examId)
  if (isError(source)) return source
  const question = source.byId.get(String(questionId)), points = integer(input.points, 1, 100)
  if (!question) return missing('Soal')
  if (points === null) return invalid('Poin harus antara 1 dan 100.')
  const keyed = correctKey(question, input)
  if (isError(keyed)) return keyed
  const next = { ...question, ...keyed, points } as ExamQuestion, questions = source.questions.map(other => other.id === questionId ? next : other)
  sql.exec('UPDATE ujian_exam_questions SET content = ?, points = ? WHERE id = ?', JSON.stringify(next.content), points, questionId)
  const rows = submitted(sql, examId)
  let changed = 0
  for (const row of rows) {
    const before = JSON.parse(row.scores) as Scores, given = before[questionId] ?? null
    const got = next.type === 'essay' ? given === null ? given : Math.min(given, points) : pointsOf(next, (JSON.parse(row.answers) as Answers)[questionId], source.exam.settings.partial)
    if (rescore(sql, row, before, { ...before, [questionId]: got }, questions)) changed++
  }
  forgetPaper(sql, examId); forgetRanking(sql, examId)
  return { changed, graded: rows.length }
}

/** The answers to one essay question. Those who left it empty have 0 already and are only counted. */
export function essayPage(sql: SqlStorage, userId: number, examId: number, questionId: number): EssayPage | AppError {
  const source = ownPaper(sql, userId, examId)
  if (isError(source)) return source
  const n = source.questions.findIndex(question => question.id === questionId), question = source.questions[n]
  if (question?.type !== 'essay') return missing('Soal')
  const rows = sql.exec<Graded & { name: string; group_name: string }>("SELECT a.id, a.name, a.group_name, a.score, a.scores, a.answers FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ? AND a.status = 'submitted' ORDER BY a.id", examId).toArray()
  const answers = rows.flatMap(row => { const text = (JSON.parse(row.answers) as Answers)[questionId]; return typeof text === 'string' ? [{ attempt: row.id, name: row.name, group: row.group_name, text, points: (JSON.parse(row.scores) as Scores)[questionId] ?? null }] : [] })
  return { id: questionId, n: n + 1, body: question.body, points: question.points, rubric: question.content.rubric, passage: source.passages.find(passage => passage.id === question.passage_id)?.body ?? null, answers, empty: rows.length - answers.length }
}

/** Points for answers to one essay question, all or none; null takes a grade back. A score appears with the last essay. */
export function gradeEssays(sql: SqlStorage, userId: number, examId: number, questionId: number, input: unknown): { saved: number } | AppError {
  const source = ownPaper(sql, userId, examId)
  if (isError(source)) return source
  const question = source.byId.get(String(questionId))
  if (question?.type !== 'essay') return missing('Soal')
  const grades = Array.isArray(input) ? input as { attempt?: unknown; points?: unknown }[] : []
  if (!grades.length || grades.length > 300) return invalid('Isi 1 sampai 300 nilai.')
  const read: { row: Graded; points: number | null }[] = []
  for (const { attempt, points } of grades) {
    if (points !== null && (typeof points !== 'number' || !(points >= 0 && points <= question.points))) return invalid(`Nilai harus antara 0 dan ${question.points}.`)
    if (points !== null && !Number.isInteger(points * 4)) return invalid('Nilai uraian memakai kelipatan 0,25.')
    const row = typeof attempt === 'number' ? sql.exec<Graded>("SELECT id, score, scores, answers FROM ujian_attempts WHERE id = ? AND exam_id = ? AND status = 'submitted'", attempt, examId).toArray()[0] : undefined
    if (!row || typeof (JSON.parse(row.answers) as Answers)[questionId] !== 'string') return missing('Jawaban')
    read.push({ row, points })
  }
  for (const { row, points } of read) { const before = JSON.parse(row.scores) as Scores; rescore(sql, row, before, { ...before, [questionId]: points }, source.questions) }
  forgetRanking(sql, examId)
  return { saved: read.length }
}
