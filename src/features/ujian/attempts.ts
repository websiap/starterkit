// A participant's exam (SPEC 8 to 10): enter, work, save, submit, and the clock that submits for them. Every method here
// is reached without a staff account, so each checks for itself whose attempt it is.
import { getSetting } from '@/features/settings/read'
import { deadlineOf, isFinal, isOver, pausedMs, phaseOf, sessionEnd } from './clock'
import { OTHER_DEVICE, TIME_UP, TOKEN_WRONG, VIOLATIONS, conflict, forbidden, invalid, isError, missing, text, type Answers, type AppError, type AttemptEvent, type AttemptPage, type AttemptState, type AttemptStatus, type Violation, type WatchRow } from './contract'
import { examOf, paperOf, type PaperSource } from './exams'
import { pointsOf, totalScore } from './grade'
import { wordsOf } from './kinds'
import { note, seatParticipant } from './live'
import { fileIds } from './question'
import { orderQuestions, readAnswer, showAnswer, showQuestion } from './paper'
import { NOT_LOGGED_IN, loggedIn } from './participants'
import { forgetRanking, levelOf, resultOf } from './release'
import { MEMBER, NO_SESSION, isMember, pick, sessionByCode, sessionOf, type Session } from './sessions'
import { bestOf } from './stats'

export type Attempt = {
  id: number; session_id: number; exam_id: number; participant_id: number | null; name: string; group_name: string; try: number; seed: string
  status: AttemptStatus; answers: string; flags: string; plays: string; revision: number; started_at: string; paused_before: number; extra_seconds: number
  violations: number; submitted_at: string | null; submitted_by: AttemptState['submitted_by']; scores: string | null; score: number | null; device_hash: string | null; resume_code: string | null
  /** Time worked without pauses, once submitted. */
  seconds: number | null
}
/** Who asks: the hashes of the login cookie (registered) and of the browser's own cookie. */
export type Caller = { login: string | null; device: string | null }

const GONE = missing('Ujian')
const LOCKED = 'Ujian kamu dikunci. Hubungi pengawas.'
const PAUSED = 'Ujian dijeda oleh pengawas.'
const NO_COOKIE = invalid('Browser ini menolak cookie. Izinkan cookie, lalu coba lagi.')
const time = (ms: number) => new Date(ms).toISOString()
const parse = <T>(json: string) => JSON.parse(json) as T

export const attemptOf = (sql: SqlStorage, id: number) => sql.exec<Attempt>('SELECT * FROM ujian_attempts WHERE id = ?', id).toArray()[0] ?? null

// ---------------------------------------------------------------- submitting

/** Points per question; null for an essay that waits. */
export function gradeAll(source: PaperSource, answers: Answers): Record<string, number | null> {
  return Object.fromEntries(source.questions.map(question => [question.id, pointsOf(question, answers[question.id], source.exam.settings.partial)]))
}
/** Writes down that an attempt ended, with its points. */
export function finish(sql: SqlStorage, attempt: Attempt, session: Session, source: PaperSource, by: NonNullable<Attempt['submitted_by']>, at: number): Attempt {
  const scores = gradeAll(source, parse<Answers>(attempt.answers))
  const done: Attempt = { ...attempt, status: 'submitted', submitted_at: time(at), submitted_by: by, scores: JSON.stringify(scores), score: totalScore(source.questions, scores), resume_code: null,
    seconds: Math.max(0, Math.round((at - Date.parse(attempt.started_at) - pausedMs(session, at)) / 1000 + attempt.paused_before)) }
  sql.exec("UPDATE ujian_attempts SET status = 'submitted', submitted_at = ?, submitted_by = ?, scores = ?, score = ?, seconds = ?, resume_code = NULL WHERE id = ?", done.submitted_at, by, done.scores, done.score, done.seconds, attempt.id)
  forgetRanking(sql, attempt.exam_id)
  return done
}
/** Submits an attempt whose time and grace are over. Returns it as it now is. */
export function settle(sql: SqlStorage, attempt: Attempt, session: Session, source: PaperSource, now: number): Attempt {
  if (attempt.status === 'submitted') return attempt
  const deadline = deadlineOf(session, attempt, source.exam.settings.minutes, now)
  if (session.paused_at || !isFinal(deadline, now)) return attempt
  const done = finish(sql, attempt, session, source, 'time', deadline)
  noteAttempt(sql, { attempt: done, session, source })
  return done
}

type Running = Attempt & { ends: number; paused: number }
/** Unfinished attempts with their deadline. Only sessions with one are read (a partial index). */
function running(sql: SqlStorage, now: number): Running[] {
  const sessions = new Map<number, Session>()
  return sql.exec<Attempt>("SELECT a.id, a.session_id, a.exam_id, a.started_at, a.paused_before, a.extra_seconds FROM ujian_attempts a WHERE a.status <> 'submitted'").toArray().flatMap(attempt => {
    const session = sessions.get(attempt.session_id) ?? sessionOf(sql, attempt.session_id), source = paperOf(sql, attempt.exam_id)
    if (!session || !source) return []
    sessions.set(session.id, session)
    return [{ ...attempt, ends: deadlineOf(session, attempt, source.exam.settings.minutes, now), paused: Number(!!session.paused_at) }]
  })
}
/** Submits up to `max` attempts nobody submitted in time. */
export function submitOverdue(sql: SqlStorage, max = 50): number {
  const now = Date.now(), over = running(sql, now).filter(attempt => !attempt.paused && isFinal(attempt.ends, now)).slice(0, max)
  for (const { id, ends } of over) {
    const attempt = attemptOf(sql, id)!, source = paperOf(sql, attempt.exam_id)!, session = sessionOf(sql, attempt.session_id)!
    noteAttempt(sql, { attempt: finish(sql, attempt, session, source, 'time', ends), session, source })
  }
  return over.length
}
/** When the alarm has to look at this one attempt. */
export function dueOf(sql: SqlStorage, id: number): number | null {
  const attempt = attemptOf(sql, id), session = attempt && sessionOf(sql, attempt.session_id), source = attempt && paperOf(sql, attempt.exam_id)
  return session && source ? deadlineOf(session, attempt, source.exam.settings.minutes, Date.now()) + 31_000 : null
}
/** When the alarm has to look again, or null when nobody is working. */
export function nextDue(sql: SqlStorage): number | null {
  const ends = running(sql, Date.now()).filter(attempt => !attempt.paused).map(attempt => attempt.ends)
  return ends.length ? Math.min(...ends) + 31_000 : null
}

// ---------------------------------------------------------------- whose attempt

export type Opened = { attempt: Attempt; session: Session; source: PaperSource }
export function open(sql: SqlStorage, id: number, caller: Caller): Opened | AppError {
  const attempt = attemptOf(sql, id)
  if (!attempt) return GONE
  const session = sessionOf(sql, attempt.session_id), source = paperOf(sql, attempt.exam_id)
  if (!session || !source) return GONE
  if (attempt.participant_id !== null) {
    const participant = loggedIn(sql, caller.login)
    if (!participant) return NOT_LOGGED_IN
    if (participant.id !== attempt.participant_id) return GONE
    if (attempt.status !== 'submitted' && attempt.device_hash !== caller.device) return conflict(OTHER_DEVICE, 'device')
  } else if (!caller.device || attempt.device_hash !== caller.device) return attempt.resume_code ? conflict(OTHER_DEVICE, 'resume') : GONE
  return { attempt, session, source }
}

function stateOf({ attempt, session, source }: Opened, now: number): AttemptState {
  const deadline = deadlineOf(session, attempt, source.exam.settings.minutes, now)
  const over = attempt.status !== 'submitted' && !session.paused_at && isOver(deadline, now)
  return {
    id: attempt.id, status: over ? 'submitted' : attempt.status, paused: !!session.paused_at && attempt.status !== 'submitted',
    left: attempt.status === 'submitted' ? 0 : Math.max(0, Math.round(deadline - now)), revision: attempt.revision, violations: attempt.violations,
    submitted_by: over ? 'time' : attempt.submitted_by,
  }
}

/** An attempt as the monitoring page shows it. */
export function rowOf(opened: Opened, now: number): Omit<WatchRow, 'number'> {
  const { attempt } = opened, state = stateOf(opened, now)
  return { id: attempt.id, participant: attempt.participant_id, name: attempt.name, group: attempt.group_name, status: state.status, answered: Object.keys(parse<Answers>(attempt.answers)).length, violations: attempt.violations, started_at: attempt.started_at, submitted_at: attempt.submitted_at, submitted_by: state.submitted_by, left: state.left, held: attempt.device_hash !== null }
}
export const attemptEvent = (opened: Opened): AttemptEvent => ({ t: 'state', state: stateOf(opened, Date.now()) })
/** Tells those who watch, and unless they caused it themselves, the participant. */
export function noteAttempt(sql: SqlStorage, opened: Opened, byParticipant = false) {
  note(sql, { staff: opened.session.id, event: () => ({ t: 'row', row: rowOf(opened, Date.now()) }) })
  if (!byParticipant) note(sql, { attempt: opened.attempt.id, event: () => attemptEvent(opened) })
}
/** Opens the participant's socket: they hear at once how the attempt stands. */
export function listen(state: DurableObjectState, sql: SqlStorage, id: number, caller: Caller): Response {
  const opened = open(sql, id, caller)
  return isError(opened) ? Response.json({ error: opened.error }, { status: opened.status }) : seatParticipant(state, id, opened.session.id, attemptEvent(opened))
}

/** Everything the exam page needs to draw itself, also after a reload. */
export function readAttempt(sql: SqlStorage, id: number, caller: Caller): AttemptPage | AppError {
  const opened = open(sql, id, caller)
  if (isError(opened)) return opened
  const { attempt, session, source } = opened, now = Date.now(), { settings } = source.exam
  const state = stateOf(opened, now), working = state.status === 'active' && !state.paused
  const answers = parse<Answers>(attempt.answers)
  return {
    ...state, title: source.exam.title, name: attempt.name, session: session.name, submitted_at: attempt.submitted_at, code: session.code, entry: session.entry,
    rules: { watch: settings.watch, full: settings.full, lock: settings.lock, least: settings.least, all: settings.all },
    paper: working ? { questions: orderQuestions(source.questions, attempt.seed, settings.mixQuestions).map(question => showQuestion(question, attempt.seed, settings.mixOptions)), passages: source.passages, essayMax: source.essayMax } : null,
    answers: working ? Object.fromEntries(Object.entries(answers).flatMap(([key, answer]) => { const question = source.byId.get(key); return question ? [[key, showAnswer(question, attempt.seed, settings.mixOptions, answer)]] : [] })) : {},
    flags: working ? parse(attempt.flags) : {}, plays: working ? parse(attempt.plays) : {},
    result: resultOf(sql, attempt, source, now),
  }
}

/** The files this attempt's paper shows; those of explanations only once the answers are released. */
export function attemptFiles(sql: SqlStorage, id: number, caller: Caller): Set<string> | AppError {
  const opened = open(sql, id, caller)
  if (isError(opened)) return opened
  const { attempt, session, source } = opened, released = attempt.status === 'submitted' && levelOf(sql, source.exam, session.id, Date.now()) === 'answers'
  return released ? new Set([...source.files, ...fileIds(...source.questions.map(question => question.explanation))]) : source.files
}

// ---------------------------------------------------------------- saving

const entries = (value: unknown): [string, unknown][] => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []

/** What the page sent, reduced to what this exam knows. */
function readSave(attempt: Attempt, source: PaperSource, input: Record<string, unknown>) {
  const { mixOptions } = source.exam.settings, clips = new Set(source.questions.flatMap(question => question.audio_id ?? []))
  const answers = Object.fromEntries(entries(input.answers).flatMap(([key, shown]) => {
    const question = source.byId.get(key), answer = question && readAnswer(question, attempt.seed, mixOptions, shown)
    return answer === undefined ? [] : [[key, answer]]
  })) as Answers
  const flags = Object.fromEntries(entries(input.flags).flatMap(([key, on]) => on === true && source.byId.has(key) ? [[key, true]] : []))
  // A count never goes down: plays are saved with the answers, and the limit belongs to the clip.
  const plays = parse<Record<string, number>>(attempt.plays)
  for (const [key, n] of entries(input.plays)) if (clips.has(key) && typeof n === 'number' && Number.isInteger(n) && n > (plays[key] ?? 0) && n <= 99) plays[key] = n
  return { answers: JSON.stringify(answers), flags: JSON.stringify(flags), plays: JSON.stringify(plays) }
}

/** One write, one row (SPEC 14): nothing here is indexed. */
function keep(sql: SqlStorage, attempt: Attempt, source: PaperSource, input: Record<string, unknown>): Attempt | null {
  const revision = input.revision
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision <= attempt.revision) return null
  const saved = { ...attempt, ...readSave(attempt, source, input), revision }
  sql.exec('UPDATE ujian_attempts SET answers = ?, flags = ?, plays = ?, revision = ? WHERE id = ?', saved.answers, saved.flags, saved.plays, revision, attempt.id)
  return saved
}

function violate(sql: SqlStorage, attempt: Attempt, source: PaperSource, kind: Violation, now: number): Attempt {
  const { watch, lock } = source.exam.settings
  if (!watch) return attempt
  const last = sql.exec<{ n: number; created_at: string }>('SELECT n, created_at FROM ujian_violations WHERE attempt_id = ? ORDER BY n DESC LIMIT 1', attempt.id).toArray()[0]
  if (last && now - Date.parse(last.created_at) < 3000) return attempt // one move, several signals
  const n = (last?.n ?? 0) + 1, violations = attempt.violations + 1, locked = lock > 0 && violations >= lock
  if (n <= 50) sql.exec('INSERT INTO ujian_violations (attempt_id, n, kind, created_at) VALUES (?, ?, ?, ?)', attempt.id, n, kind, time(now))
  sql.exec('UPDATE ujian_attempts SET violations = ? WHERE id = ?', violations, attempt.id)
  if (locked) sql.exec("UPDATE ujian_attempts SET status = 'locked' WHERE id = ?", attempt.id) // apart: the status is in an index
  return { ...attempt, violations, status: locked ? 'locked' : attempt.status }
}

/** Refuses what may not be changed any more, after submitting what is overdue. */
function writable(sql: SqlStorage, id: number, caller: Caller, now: number): Opened | AppError {
  const opened = open(sql, id, caller)
  if (isError(opened)) return opened
  const attempt = settle(sql, opened.attempt, opened.session, opened.source, now)
  if (attempt.status === 'submitted') return conflict(attempt.submitted_by === 'time' ? TIME_UP : attempt.submitted_by === 'proctor' ? 'Ujian ini sudah dikumpulkan oleh pengawas.' : 'Ujian ini sudah dikumpulkan.', 'submitted')
  return { ...opened, attempt }
}

export function saveAttempt(sql: SqlStorage, id: number, caller: Caller, input: Record<string, unknown>): AttemptState | AppError {
  const now = Date.now(), opened = writable(sql, id, caller, now)
  if (isError(opened)) return opened
  if (opened.attempt.status === 'locked') return conflict(LOCKED, 'locked')
  const kept = keep(sql, opened.attempt, opened.source, input)
  let attempt = kept ?? opened.attempt
  const kind = VIOLATIONS.find(name => name === input.violation)
  // An old revision is a repeated or late request: its violation was counted with the first one.
  if (kept && kind && !opened.session.paused_at) attempt = violate(sql, attempt, opened.source, kind, now)
  noteAttempt(sql, { ...opened, attempt }, true)
  return stateOf({ ...opened, attempt }, now)
}

export function submitAttempt(sql: SqlStorage, id: number, caller: Caller, input: Record<string, unknown>): AttemptState | AppError {
  const now = Date.now(), opened = writable(sql, id, caller, now)
  if (isError(opened)) return opened
  const { session, source } = opened, { settings } = source.exam
  if (opened.attempt.status === 'locked') return conflict(LOCKED, 'locked')
  const attempt = keep(sql, opened.attempt, source, input) ?? opened.attempt
  if (session.paused_at) return conflict(PAUSED, 'paused')
  const deadline = deadlineOf(session, attempt, settings.minutes, now)
  if (!isOver(deadline, now)) {
    const worked = now - Date.parse(attempt.started_at) - (pausedMs(session, now) - attempt.paused_before * 1000)
    if (worked < settings.least * 60_000) return conflict(`Belum bisa dikumpulkan. Waktu pengerjaan paling singkat ${settings.least} menit.`, 'least')
    const empty = settings.all ? source.questions.length - Object.keys(parse<Answers>(attempt.answers)).length : 0
    if (empty) return conflict(`Masih ada ${empty} soal yang belum dijawab.`, 'empty')
  }
  const done = { ...opened, attempt: finish(sql, attempt, session, source, 'participant', now) }
  noteAttempt(sql, done, true)
  return stateOf(done, now)
}

// ---------------------------------------------------------------- entering

export type LinkInfo = {
  code: string; entry: 'registered' | 'open'; title: string; subject: string; session: string; room: string; starts_at: string; ends_at: string; now: string
  phase: 'coming' | 'open' | 'done'; paused: boolean; minutes: number; available: number; questions: number; needsToken: boolean
  /** What to ask before an open session starts: the word for a group, or null. */
  askGroup: string | null
  rules: AttemptPage['rules']
  /** An unfinished attempt to go on with, and how many tries are left. */
  attempt: number | null; triesLeft: number | null; name: string | null
  /** An open link after its session: what this browser handed in, once released. */
  results: { id: number; name: string }[]
}

/** The unfinished attempt this caller has in the session, if any. */
function unfinished(sql: SqlStorage, session: Session, caller: Caller, participantId: number | null): Attempt | null {
  return (participantId !== null
    ? sql.exec<Attempt>("SELECT * FROM ujian_attempts WHERE participant_id = ? AND exam_id = ? AND session_id = ? AND status <> 'submitted'", participantId, session.exam_id, session.id)
    : sql.exec<Attempt>("SELECT * FROM ujian_attempts WHERE session_id = ? AND device_hash = ? AND participant_id IS NULL AND status <> 'submitted'", session.id, caller.device)).toArray()[0] ?? null
}
const triesOf = (sql: SqlStorage, participantId: number, examId: number) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_attempts WHERE participant_id = ? AND exam_id = ?', participantId, examId).one().n
/** Milliseconds somebody who starts now gets. */
const available = (session: Session, minutes: number, now: number) => Math.max(0, Math.min(minutes * 60_000, sessionEnd(session, now) - Math.max(now, Date.parse(session.starts_at))))

export function linkInfo(sql: SqlStorage, code: unknown, caller: Caller): LinkInfo | AppError {
  const session = sessionByCode(sql, code), source = session && paperOf(sql, session.exam_id)
  if (!session || !source || source.exam.status !== 'published') return NO_SESSION
  const participant = session.entry === 'registered' ? loggedIn(sql, caller.login) : null
  if (session.entry === 'registered') {
    if (!participant) return NOT_LOGGED_IN
    if (!isMember(sql, session.id, participant)) return NO_SESSION
  }
  const now = Date.now(), { settings } = source.exam, attempt = unfinished(sql, session, caller, participant?.id ?? null)
  const over = attempt && isOver(deadlineOf(session, attempt, settings.minutes, now), now) && !session.paused_at
  return {
    code: session.code, entry: session.entry, title: source.exam.title, subject: source.exam.subject, session: session.name, room: session.room, starts_at: session.starts_at, ends_at: time(sessionEnd(session, now)), now: time(now),
    phase: phaseOf(session, now), paused: !!session.paused_at, minutes: settings.minutes, available: available(session, settings.minutes, now), questions: source.questions.length, needsToken: session.token !== null,
    askGroup: session.entry === 'open' && session.ask_group ? wordsOf(getSetting(sql, 'ujian.kind')).group : null,
    rules: { watch: settings.watch, full: settings.full, lock: settings.lock, least: settings.least, all: settings.all },
    attempt: attempt && !over ? attempt.id : null, triesLeft: participant ? Math.max(0, settings.tries - triesOf(sql, participant.id, session.exam_id)) : null, name: participant?.name ?? null,
    results: session.entry === 'open' && phaseOf(session, now) === 'done' && caller.device && levelOf(sql, source.exam, session.id, now) !== 'none'
      ? sql.exec<{ id: number; name: string }>("SELECT id, name FROM ujian_attempts WHERE session_id = ? AND device_hash = ? AND status = 'submitted' ORDER BY id", session.id, caller.device).toArray() : [],
  }
}

export function startAttempt(sql: SqlStorage, code: unknown, caller: Caller, input: Record<string, unknown>): { id: number } | AppError {
  const session = sessionByCode(sql, code), source = session && paperOf(sql, session.exam_id)
  if (!session || !source || source.exam.status !== 'published') return NO_SESSION
  if (!caller.device) return NO_COOKIE
  const now = Date.now(), { settings } = source.exam, registered = session.entry === 'registered'
  const participant = registered ? loggedIn(sql, caller.login) : null
  if (registered && !participant) return NOT_LOGGED_IN
  if (participant && !isMember(sql, session.id, participant)) return NO_SESSION

  const found = unfinished(sql, session, caller, participant?.id ?? null)
  if (found && settle(sql, found, session, source, now).status !== 'submitted') {
    // After a proctor's reset no device holds the attempt: the one that logs in takes it.
    if (found.device_hash === null) sql.exec('UPDATE ujian_attempts SET device_hash = ? WHERE id = ?', caller.device, found.id)
    else if (found.device_hash !== caller.device) return conflict(OTHER_DEVICE, 'device')
    return { id: found.id }
  }

  const phase = phaseOf(session, now)
  if (phase === 'coming') return conflict('Sesi ini belum dibuka.', 'coming')
  if (phase === 'done') return conflict('Sesi ini sudah berakhir.', 'done')
  if (session.paused_at) return conflict(PAUSED, 'paused')
  if (session.token !== null && text(input.token).toUpperCase() !== session.token) return forbidden(TOKEN_WRONG)

  let name: string, group: string, tries = 0
  if (participant) {
    tries = triesOf(sql, participant.id, session.exam_id)
    if (tries >= settings.tries) return conflict('Kesempatan mengerjakan ujian ini sudah habis.', 'tries')
    name = participant.name; group = participant.group_name
  } else {
    name = text(input.name).replace(/\s+/g, ' '); group = session.ask_group ? text(input.group).replace(/\s+/g, ' ') : ''
    if (name.length < 2 || name.length > 100) return invalid('Isi nama kamu, 2 sampai 100 karakter.')
    if (session.ask_group && (!group || group.length > 60)) return invalid(`Isi ${wordsOf(getSetting(sql, 'ujian.kind')).group.toLowerCase()} kamu, paling panjang 60 karakter.`)
    if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_attempts WHERE session_id = ?', session.id).one().n >= session.max_open) return conflict('Sesi ini sudah penuh.', 'full')
  }
  const made = sql.exec<Attempt>('INSERT INTO ujian_attempts (session_id, exam_id, participant_id, name, group_name, try, seed, started_at, paused_before, device_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
    session.id, session.exam_id, participant?.id ?? null, name, group, tries + 1, pick(16), time(now), pausedMs(session, now) / 1000, caller.device).one()
  noteAttempt(sql, { attempt: made, session, source }, true)
  return { id: made.id }
}

/**
 * After a proctor's reset: this browser takes the attempt. Registered participants prove themselves by their login, others
 * by the code the proctor read out. `where` is the attempt, or the link for somebody on another device.
 */
export function resumeAttempt(sql: SqlStorage, where: { id: number } | { code: string }, caller: Caller, input: Record<string, unknown>): { id: number } | AppError {
  if (!caller.device) return NO_COOKIE
  const typed = text(input.code).replace(/\D/g, ''), asked = 'id' in where ? attemptOf(sql, where.id) : null, session = 'id' in where ? asked && sessionOf(sql, asked.session_id) : sessionByCode(sql, where.code)
  if (!session) return GONE
  if (session.entry === 'registered') {
    const participant = loggedIn(sql, caller.login)
    if (!participant) return NOT_LOGGED_IN
    if (!asked || asked.participant_id !== participant.id) return GONE
    if (asked.status === 'submitted' || asked.device_hash === caller.device) return { id: asked.id }
    if (asked.device_hash !== null) return conflict(OTHER_DEVICE, 'device')
    sql.exec('UPDATE ujian_attempts SET device_hash = ? WHERE id = ?', caller.device, asked.id)
    noteAttempt(sql, { attempt: { ...asked, device_hash: caller.device }, session, source: paperOf(sql, session.exam_id)! }, true)
    return { id: asked.id }
  }
  // Six digits can be guessed, so wrong ones are counted for the whole session; every reset starts the count again.
  const key = `resume ${session.id}`, now = Date.now()
  if ((sql.exec<{ failures: number }>('SELECT failures FROM ujian_login_failures WHERE key = ? AND reset_at > ?', key, now).toArray()[0]?.failures ?? 0) >= 10) return { error: 'Terlalu banyak kode salah. Minta kode baru kepada pengawas.', status: 429 }
  const found = typed.length === 6 ? sql.exec<{ id: number }>("SELECT id FROM ujian_attempts WHERE session_id = ? AND status <> 'submitted' AND resume_code = ?", session.id, typed).toArray()[0] : undefined
  if (!found || (asked && asked.id !== found.id)) {
    sql.exec('DELETE FROM ujian_login_failures WHERE key = ? AND reset_at <= ?', key, now)
    sql.exec('INSERT INTO ujian_login_failures (key, failures, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET failures = failures + 1', key, now + 15 * 60_000)
    return forbidden('Kode salah. Tanyakan kepada pengawas.')
  }
  sql.exec('UPDATE ujian_attempts SET device_hash = ?, resume_code = NULL WHERE id = ?', caller.device, found.id)
  noteAttempt(sql, { attempt: attemptOf(sql, found.id)!, session, source: paperOf(sql, session.exam_id)! }, true)
  return found
}

export type MySession = Pick<LinkInfo, 'code' | 'title' | 'subject' | 'session' | 'room' | 'starts_at' | 'ends_at' | 'phase' | 'minutes' | 'attempt'> & { triesLeft: number }
export type MyResult = { id: number; title: string; subject: string; submitted_at: string; score: number | null; passed: boolean | null; answers: boolean }
/** Released results, the newest first: of each exam the try that counts. */
function myResults(sql: SqlStorage, participantId: number, now: number): MyResult[] {
  const rows = sql.exec<{ id: number; exam: number; session: number; participant: number; score: number | null; seconds: number; submitted_at: string }>("SELECT id, exam_id AS exam, session_id AS session, participant_id AS participant, score, coalesce(seconds, 0) AS seconds, submitted_at FROM ujian_attempts WHERE participant_id = ? AND status = 'submitted'", participantId).toArray()
  return [...new Set(rows.map(row => row.exam))].flatMap(exam => {
    const [best] = bestOf(rows.filter(row => row.exam === exam)), found = examOf(sql, exam), level = best && found ? levelOf(sql, found, best.session, now) : 'none'
    if (!best || !found || level === 'none') return []
    const { title, subject, settings } = found
    return [{ id: best.id, title, subject, submitted_at: best.submitted_at, score: best.score, passed: best.score === null || settings.pass === null ? null : best.score >= settings.pass, answers: level === 'answers' }]
  }).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
}
/** A registered participant's own page: their sessions that are open or coming, running ones first. */
export function mine(sql: SqlStorage, caller: Caller): { name: string; number: string; group: string; now: string; sessions: MySession[]; results: MyResult[] } | AppError {
  const participant = loggedIn(sql, caller.login)
  if (!participant) return NOT_LOGGED_IN
  const now = Date.now()
  const sessions = sql.exec<Session>(`SELECT s.* FROM ujian_sessions s JOIN ujian_exams e ON e.id = s.exam_id JOIN ujian_participants p ON p.id = ?
    WHERE s.entry = 'registered' AND s.closed_at IS NULL AND e.status = 'published' AND ${MEMBER} ORDER BY s.starts_at`, participant.id).toArray().flatMap(session => {
    const info = phaseOf(session, now) === 'done' ? null : linkInfo(sql, session.code, caller)
    if (!info || isError(info)) return []
    const { code, title, subject, session: name, room, starts_at, ends_at, phase, minutes, attempt, triesLeft } = info
    return [{ code, title, subject, session: name, room, starts_at, ends_at, phase, minutes, attempt, triesLeft: triesLeft ?? 0 }]
  })
  return { name: participant.name, number: participant.number, group: participant.group_name, now: time(now), sessions, results: myResults(sql, participant.id, now) }
}
