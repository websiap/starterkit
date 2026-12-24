// Exams (SPEC 7): a draft picks questions from banks; publishing copies them, so the bank may change afterwards.
import { getSetting } from '@/features/settings/read'
import { NO_STAFF, owns, staff, type Staff } from './access'
import { LIMITS, conflict, forbidden, integer, invalid, isError, missing, text, type AppError, type Exam, type ExamItem, type ExamPage, type ExamQuestion, type ExamSummary, type Keyed, type Phase } from './contract'
import { essayLimit } from './paper'
import { fileIds, textsOf } from './question'
import { phaseOf, type SessionTimes } from './clock'
import { RESULT_SETTINGS, newExamSettings, type ExamSettings } from './kinds'

type ExamRow = Omit<Exam, 'settings'> & { settings: string }
type QuestionRow = Omit<ExamQuestion, 'content'> & { content: string }
/** An exam as the participants' side needs it. */
export type PaperSource = { exam: Exam; questions: ExamQuestion[]; byId: Map<string, ExamQuestion>; passages: { id: number; body: string }[]; files: Set<string>; essayMax: number }

const GONE = missing('Ujian')
const hasAttempts = (sql: SqlStorage, examId: number) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ?', examId).one().n
export const NOW = () => new Date().toISOString()

export function examOf(sql: SqlStorage, id: number): Exam | null {
  const row = sql.exec<ExamRow>('SELECT * FROM ujian_exams WHERE id = ?', id).toArray()[0]
  return row ? { ...row, settings: { ...newExamSettings('school'), ...JSON.parse(row.settings) as Partial<ExamSettings> } } : null
}
/** The exam when this person may work on it. */
export function ownExam(sql: SqlStorage, userId: number, id: number): { me: Staff; exam: Exam } | AppError {
  const me = staff(sql, userId), exam = examOf(sql, id)
  return exam && owns(me, exam.owner_id) ? { me, exam } : GONE
}

// The questions of running exams, kept in memory: 300 participants start within a minute and save once a minute, and each
// needs the whole paper. Every change to an exam calls `forgetPaper`. Keyed by database, so tests never share one.
const papers = new WeakMap<SqlStorage, Map<number, PaperSource>>()
export const forgetPaper = (sql: SqlStorage, examId: number) => { papers.get(sql)?.delete(examId) }
export function paperOf(sql: SqlStorage, examId: number): PaperSource | null {
  const kept = papers.get(sql) ?? new Map<number, PaperSource>()
  papers.set(sql, kept)
  const found = kept.get(examId)
  if (found) return found
  const exam = examOf(sql, examId)
  if (!exam) return null
  const questions = examQuestions(sql, examId)
  const passages = sql.exec<{ id: number; body: string }>('SELECT id, body FROM ujian_exam_passages WHERE exam_id = ? ORDER BY id', examId).toArray()
  const files = new Set([...fileIds(...passages.map(passage => passage.body), ...questions.flatMap(question => textsOf({ ...question, explanation: '' }))), ...questions.flatMap(question => question.audio_id ?? [])])
  const source: PaperSource = { exam, questions, byId: new Map(questions.map(question => [String(question.id), question])), passages, files, essayMax: essayLimit(questions) ?? 500 }
  if (kept.size >= 20) kept.delete(kept.keys().next().value!)
  kept.set(examId, source)
  return source
}
export const examQuestions = (sql: SqlStorage, examId: number): ExamQuestion[] =>
  sql.exec<QuestionRow>('SELECT id, passage_id, position, type, body, content, explanation, points, audio_id, audio_plays FROM ujian_exam_questions WHERE exam_id = ? ORDER BY position', examId)
    .toArray().map(row => ({ ...row, content: JSON.parse(row.content) }) as ExamQuestion)

const titleOf = (input: Record<string, unknown>): { title: string; subject: string } | AppError => {
  const title = text(input.title), subject = text(input.subject)
  if (!title) return invalid('Judul ujian wajib diisi.')
  if (title.length > 120) return invalid('Judul ujian paling panjang 120 karakter.')
  return subject.length > 60 ? invalid('Nama mata pelajaran paling panjang 60 karakter.') : { title, subject }
}
export function createExam(sql: SqlStorage, userId: number, input: Record<string, unknown>): { id: number } | AppError {
  const me = staff(sql, userId), named = titleOf(input)
  if (!me) return NO_STAFF
  if (isError(named)) return named
  return sql.exec<{ id: number }>('INSERT INTO ujian_exams (title, subject, owner_id, settings) VALUES (?, ?, ?, ?) RETURNING id',
    named.title, named.subject, me.id, JSON.stringify(newExamSettings(getSetting(sql, 'ujian.kind')))).one()
}

/** Adds bank questions to a draft, after those it has. Only active questions of active banks this person may use. */
export function addPicks(sql: SqlStorage, userId: number, examId: number, ids: number[]): { added: number } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  if (own.exam.status !== 'draft') return conflict('Soal tidak bisa diubah setelah terbit.')
  const has = sql.exec<{ n: number; last: number }>('SELECT count(*) AS n, coalesce(max(position), 0) AS last FROM ujian_exam_picks WHERE exam_id = ?', examId).one()
  const usable = new Set(sql.exec<{ id: number }>(`SELECT q.id FROM ujian_questions q JOIN ujian_banks b ON b.id = q.bank_id
    WHERE q.id IN (SELECT value FROM json_each(?)) AND q.active = 1 AND b.active = 1 AND (? OR b.owner_id = ? OR b.shared = 1)
      AND q.id NOT IN (SELECT question_id FROM ujian_exam_picks WHERE exam_id = ?)`, JSON.stringify(ids), Number(own.me.admin), own.me.id, examId).toArray().map(row => row.id))
  const fresh = [...new Set(ids)].filter(id => usable.has(id))
  if (has.n + fresh.length > LIMITS.examQuestions) return invalid(`Satu ujian paling banyak ${LIMITS.examQuestions} soal.`)
  fresh.forEach((id, i) => sql.exec('INSERT INTO ujian_exam_picks (exam_id, question_id, position) VALUES (?, ?, ?)', examId, id, has.last + i + 1))
  return { added: fresh.length }
}

/** Copies the picked questions, and each passage once, into the exam and freezes them. */
export function publishExam(sql: SqlStorage, userId: number, examId: number): { questions: number } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  if (own.exam.status !== 'draft') return conflict('Ujian ini sudah terbit.')
  const picks = sql.exec<{ id: number; passage_id: number | null; usable: number; type: string; content: string }>(`SELECT q.id, q.passage_id, q.type, q.content, q.active AND b.active AS usable FROM ujian_exam_picks p
    JOIN ujian_questions q ON q.id = p.question_id JOIN ujian_banks b ON b.id = q.bank_id WHERE p.exam_id = ? ORDER BY p.position`, examId).toArray()
  if (!picks.length) return invalid('Tambahkan paling sedikit satu soal.')
  const off = picks.filter(pick => !pick.usable).length
  if (off) return conflict(`${off} soal tidak aktif. Aktifkan lagi atau keluarkan dari ujian.`)
  if (essayLimit(picks.map(pick => ({ type: pick.type, content: JSON.parse(pick.content) }) as Keyed)) === null) return conflict('Jawaban ujian ini bisa terlalu besar untuk disimpan. Kurangi soal uraian atau isian, atau bagi menjadi dua ujian.')
  const passages = new Map<number, number>()
  for (const { passage_id } of picks) if (passage_id !== null && !passages.has(passage_id)) {
    passages.set(passage_id, sql.exec<{ id: number }>('INSERT INTO ujian_exam_passages (exam_id, body) SELECT ?, body FROM ujian_passages WHERE id = ? RETURNING id', examId, passage_id).one().id)
  }
  picks.forEach((pick, i) => sql.exec(`INSERT INTO ujian_exam_questions (exam_id, passage_id, source_id, position, type, body, content, explanation, points, audio_id, audio_plays)
    SELECT ?, ?, id, ?, type, body, content, explanation, points, audio_id, audio_plays FROM ujian_questions WHERE id = ?`, examId, pick.passage_id === null ? null : passages.get(pick.passage_id)!, i + 1, pick.id))
  sql.exec("UPDATE ujian_exams SET status = 'published', published_at = ? WHERE id = ?", NOW(), examId)
  forgetPaper(sql, examId)
  return { questions: picks.length }
}


/** The settings after `changes`, or the first thing wrong with them. */
export function checkSettings(current: ExamSettings, changes: Record<string, unknown>): ExamSettings | AppError {
  const next = { ...current }
  const whole = (key: 'minutes' | 'least' | 'tries' | 'lock', min: number, max: number, message: string): AppError | null => {
    if (!(key in changes)) return null
    const value = integer(changes[key], min, max)
    if (value === null) return invalid(message)
    next[key] = value
    return null
  }
  const wrong = whole('minutes', 5, 480, 'Durasi harus 5 sampai 480 menit.') ?? whole('least', 0, 480, 'Waktu paling singkat tidak boleh lebih dari durasi.')
    ?? whole('tries', 1, 10, 'Kesempatan harus 1 sampai 10.') ?? whole('lock', 0, 50, 'Batas pelanggaran harus 0 sampai 50.')
  if (wrong) return wrong
  if (next.least > next.minutes) return invalid('Waktu paling singkat tidak boleh lebih dari durasi.')
  for (const key of ['mixQuestions', 'mixOptions', 'all', 'partial', 'ranking', 'watch', 'full'] as const) if (typeof changes[key] === 'boolean') next[key] = changes[key]
  if ('pass' in changes) {
    const pass = changes.pass
    if (pass !== null && (typeof pass !== 'number' || !(pass >= 0 && pass <= 100))) return invalid('Nilai lulus harus 0 sampai 100.')
    next.pass = pass
  }
  if ('release' in changes) { if (changes.release !== 'hand' && changes.release !== 'submit' && changes.release !== 'closed') return invalid('Pilihan pengumuman tidak dikenal.'); next.release = changes.release }
  if ('shows' in changes) { if (changes.shows !== 'score' && changes.shows !== 'answers') return invalid('Pilihan isi pengumuman tidak dikenal.'); next.shows = changes.shows }
  return next
}

/** A draft takes every setting; a published exam only those about results. */
export function updateExam(sql: SqlStorage, userId: number, examId: number, input: Record<string, unknown>): { id: number } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  const { exam } = own
  const named = titleOf({ title: exam.title, subject: exam.subject, ...input })
  if (isError(named)) return named
  const changes = input.settings && typeof input.settings === 'object' ? input.settings as Record<string, unknown> : {}
  const next = checkSettings(exam.settings, changes)
  if (isError(next)) return next
  const free = new Set<string>(RESULT_SETTINGS)
  if (exam.status !== 'draft' && (Object.keys(next) as (keyof ExamSettings)[]).some(key => !free.has(key) && next[key] !== exam.settings[key]))
    return conflict('Setelah terbit, hanya pengaturan hasil yang bisa diubah.')
  sql.exec('UPDATE ujian_exams SET title = ?, subject = ?, settings = ? WHERE id = ?', named.title, named.subject, JSON.stringify(next), examId)
  forgetPaper(sql, examId)
  return { id: examId }
}

export function listExams(sql: SqlStorage, userId: number): { exams: ExamSummary[] } | AppError {
  const me = staff(sql, userId), now = Date.now()
  if (!me) return NO_STAFF
  const phases = new Map<number, Record<Phase, number>>()
  for (const { exam_id, ...times } of sql.exec<SessionTimes & { exam_id: number }>('SELECT exam_id, starts_at, ends_at, paused_at, paused_seconds, closed_at FROM ujian_sessions').toArray()) {
    const count = phases.get(exam_id) ?? { coming: 0, open: 0, done: 0 }
    count[phaseOf(times, now)]++
    phases.set(exam_id, count)
  }
  const waiting = new Map(sql.exec<{ id: number; n: number }>("SELECT exam_id AS id, count(*) AS n FROM ujian_attempts WHERE status = 'submitted' AND score IS NULL GROUP BY exam_id").toArray().map(row => [row.id, row.n]))
  return { exams: sql.exec<{ id: number; title: string; subject: string; status: Exam['status']; settings: string; owner_id: number | null; owner: string; questions: number }>(`SELECT e.id, e.title, e.subject, e.status, e.settings, e.owner_id, coalesce(nullif(u.display_name, ''), u.username, '') AS owner,
      CASE e.status WHEN 'draft' THEN (SELECT count(*) FROM ujian_exam_picks p WHERE p.exam_id = e.id) ELSE (SELECT count(*) FROM ujian_exam_questions q WHERE q.exam_id = e.id) END AS questions
    FROM ujian_exams e LEFT JOIN users u ON u.id = e.owner_id WHERE ? OR e.owner_id = ? ORDER BY e.id DESC`, Number(me.admin), me.id).toArray()
    .map(({ settings, owner_id, ...exam }) => ({ ...exam, waiting: waiting.get(exam.id) ?? 0, minutes: (JSON.parse(settings) as ExamSettings).minutes, own: owner_id === me.id, sessions: phases.get(exam.id) ?? { coming: 0, open: 0, done: 0 } })) }
}

type ItemRow = Omit<ExamItem, 'content' | 'usable' | 'mineBank'> & { content: string; usable: number; bank_owner: number | null }
export function readExam(sql: SqlStorage, userId: number, examId: number): Omit<ExamPage, 'sessions'> | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  const { me, exam } = own, draft = exam.status === 'draft', fields = 'q.id, q.passage_id, q.type, q.body, q.content, q.explanation, q.points, q.audio_id, q.audio_plays'
  const items = (draft
    ? sql.exec<ItemRow>(`SELECT ${fields}, b.name AS bank, b.id AS bank_id, b.owner_id AS bank_owner, q.active AND b.active AS usable FROM ujian_exam_picks p JOIN ujian_questions q ON q.id = p.question_id JOIN ujian_banks b ON b.id = q.bank_id WHERE p.exam_id = ? ORDER BY p.position`, examId)
    : sql.exec<ItemRow>(`SELECT ${fields}, NULL AS bank, NULL AS bank_id, NULL AS bank_owner, 1 AS usable FROM ujian_exam_questions q WHERE q.exam_id = ? ORDER BY q.position`, examId)).toArray()
  const passages = draft ? sql.exec<{ id: number; body: string }>('SELECT id, body FROM ujian_passages WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify([...new Set(items.flatMap(item => item.passage_id ?? []))])) : sql.exec<{ id: number; body: string }>('SELECT id, body FROM ujian_exam_passages WHERE exam_id = ?', examId)
  return {
    exam, own: exam.owner_id === me.id, owner: exam.owner_id === null ? '' : staff(sql, exam.owner_id)?.name ?? '', passages: passages.toArray(), attempts: hasAttempts(sql, examId), waiting: sql.exec<{ n: number }>("SELECT count(*) AS n FROM ujian_attempts WHERE exam_id = ? AND status = 'submitted' AND score IS NULL", examId).one().n,
    items: items.map(({ content, usable, bank_owner, ...item }) => ({ ...item, content: JSON.parse(content), usable: !!usable, mineBank: draft && owns(me, bank_owner) }) as ExamItem),
  }
}

/** A draft's questions in this order; the ones left out are taken off. */
export function arrangePicks(sql: SqlStorage, userId: number, examId: number, ids: number[]): { ok: true } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  if (own.exam.status !== 'draft') return conflict('Soal tidak bisa diubah setelah terbit.')
  const now = new Map(sql.exec<{ question_id: number; position: number }>('SELECT question_id, position FROM ujian_exam_picks WHERE exam_id = ?', examId).toArray().map(row => [row.question_id, row.position]))
  const kept = [...new Set(ids)].filter(id => now.has(id))
  for (const id of now.keys()) if (!kept.includes(id)) sql.exec('DELETE FROM ujian_exam_picks WHERE exam_id = ? AND question_id = ?', examId, id)
  kept.forEach((id, i) => { if (now.get(id) !== i + 1) sql.exec('UPDATE ujian_exam_picks SET position = ? WHERE exam_id = ? AND question_id = ?', i + 1, examId, id) })
  return { ok: true }
}

/** Back to a draft: only while nobody took it and no session waits for it. */
export function unpublishExam(sql: SqlStorage, userId: number, examId: number): { ok: true } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  if (own.exam.status !== 'published') return conflict('Ujian ini belum terbit.')
  if (hasAttempts(sql, examId)) return conflict('Ujian ini sudah dikerjakan, jadi soalnya tidak bisa diubah.')
  const { n } = sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_sessions WHERE exam_id = ?', examId).one()
  if (n) return conflict(`Ujian ini punya ${n} sesi. Hapus sesinya dulu.`)
  sql.exec('DELETE FROM ujian_exam_questions WHERE exam_id = ?', examId)
  sql.exec('DELETE FROM ujian_exam_passages WHERE exam_id = ?', examId)
  sql.exec("UPDATE ujian_exams SET status = 'draft', published_at = NULL WHERE id = ?", examId)
  forgetPaper(sql, examId)
  return { ok: true }
}

/** Puts a published exam away, or takes it back. Its results stay. */
export function archiveExam(sql: SqlStorage, userId: number, examId: number, on: boolean): { ok: true } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  if (own.exam.status === 'draft') return conflict('Draf tidak perlu diarsipkan. Hapus saja.')
  const now = Date.now()
  if (on && sql.exec<SessionTimes>('SELECT starts_at, ends_at, paused_at, paused_seconds, closed_at FROM ujian_sessions WHERE exam_id = ?', examId).toArray().some(session => phaseOf(session, now) !== 'done')) return conflict('Masih ada sesi yang berjalan atau akan datang. Tutup atau hapus dulu.')
  sql.exec('UPDATE ujian_exams SET status = ? WHERE id = ?', on ? 'archived' : 'published', examId)
  forgetPaper(sql, examId)
  return { ok: true }
}

/** With results in it, only an admin deletes an exam, after typing its title. */
export function deleteExam(sql: SqlStorage, userId: number, examId: number, typed: unknown): { ok: true } | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  if (hasAttempts(sql, examId)) {
    if (!own.me.admin) return forbidden('Ujian ini punya hasil. Hanya admin yang bisa menghapusnya; kamu bisa mengarsipkannya.')
    if (text(typed) !== own.exam.title) return invalid('Tulis judul ujian dengan tepat untuk menghapusnya.')
  }
  sql.exec('DELETE FROM ujian_exams WHERE id = ?', examId)
  forgetPaper(sql, examId)
  return { ok: true }
}
