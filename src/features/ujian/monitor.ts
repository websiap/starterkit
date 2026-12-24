// What a session's proctors see and do (SPEC 9): statuses and progress, never a question, a key, or a score (TC-03).
import { getSetting } from '@/features/settings/read'
import type { RpcContext } from '@/server/plugin'
import { owns, staff, type Staff } from './access'
import { attemptEvent, attemptOf, finish, noteAttempt, rowOf, settle, type Attempt } from './attempts'
import { pausedMs, phaseOf, sessionEnd } from './clock'
import { conflict, integer, invalid, isError, missing, text, type AppError, type Exam, type WatchPage } from './contract'
import { examOf, paperOf } from './exams'
import { wordsOf } from './kinds'
import { note, reached } from './live'
import { invited, logAction, linksOf } from './schedule'
import { NO_SESSION, newToken, pick, sessionOf, type Session } from './sessions'

type Watched = { me: Staff; session: Session; exam: Exam; owner: boolean }
/** The session, for its exam's owner, an admin, or a proctor named on it. */
export function watched(sql: SqlStorage, userId: number, id: number): Watched | AppError {
  const me = staff(sql, userId), session = me && sessionOf(sql, id), exam = session && examOf(sql, session.exam_id)
  if (!me || !session || !exam || exam.status === 'draft') return NO_SESSION
  const owner = owns(me, exam.owner_id)
  return owner || sql.exec('SELECT 1 FROM ujian_session_proctors WHERE session_id = ? AND user_id = ?', id, userId).toArray().length ? { me, session, exam, owner } : NO_SESSION
}
/** For an open socket: the sign-in still counts, and so does the right to watch. */
export const mayWatch = (sql: SqlStorage) => (userId: number, hash: string, session: number): boolean =>
  sql.exec('SELECT 1 FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.user_id = ? AND s.expires_at > ? AND u.active = 1 AND u.must_change_password = 0', hash, userId, Date.now()).toArray().length > 0 && !isError(watched(sql, userId, session))

export function watchPage(sql: SqlStorage, userId: number, id: number): WatchPage | AppError {
  const open = watched(sql, userId, id)
  if (isError(open)) return open
  const { session, exam } = open, now = Date.now(), source = paperOf(sql, exam.id)!, numbers = new Map<number, string>()
  const attempts = sql.exec<Attempt>('SELECT * FROM ujian_attempts WHERE session_id = ? ORDER BY id', id).toArray(), people = invited(sql, session)
  for (const person of people) numbers.set(person.id, person.number)
  // Somebody who was moved out of the session since they started still has a number.
  for (const row of sql.exec<{ id: number; number: string }>('SELECT id, number FROM ujian_participants WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(attempts.flatMap(attempt => attempt.participant_id !== null && !numbers.has(attempt.participant_id) ? [attempt.participant_id] : []))).toArray()) numbers.set(row.id, row.number)
  return {
    id, exam_id: exam.id, title: exam.title, name: session.name, room: session.room, entry: session.entry, code: session.code, token: session.token, owner: open.owner,
    starts_at: session.starts_at, until: session.closed_at ?? new Date(sessionEnd(session, now)).toISOString(), phase: phaseOf(session, now), paused: !!session.paused_at && !session.closed_at,
    total: source.questions.length, lock: exam.settings.watch ? exam.settings.lock : 0, group: wordsOf(getSetting(sql, 'ujian.kind')).group,
    proctors: linksOf(sql, id).proctors.map(person => person.name),
    people: people.map(({ id, name, number, group_name }) => ({ id, name, number, group: group_name })),
    rows: attempts.map(attempt => ({ ...rowOf({ attempt, session, source }, now), number: numbers.get(attempt.participant_id ?? -1) ?? '' })),
    log: sql.exec<WatchPage['log'][number]>(`SELECT l.id, l.action, l.detail, l.created_at, coalesce(a.name, '') AS whom, coalesce(nullif(u.display_name, ''), u.username, '') AS who
      FROM ujian_session_log l LEFT JOIN ujian_attempts a ON a.id = l.attempt_id LEFT JOIN users u ON u.id = l.user_id WHERE l.session_id = ? ORDER BY l.id DESC LIMIT 50`, id).toArray(),
  }
}

// ---------------------------------------------------------------- for one participant

type Target = Watched & { attempt: Attempt }
function target(sql: SqlStorage, userId: number, sessionId: number, attemptId: number): Target | AppError {
  const open = watched(sql, userId, sessionId), attempt = attemptOf(sql, attemptId)
  if (isError(open)) return open
  if (!attempt || attempt.session_id !== sessionId) return missing(wordsOf(getSetting(sql, 'ujian.kind')).participant)
  const now = settle(sql, attempt, open.session, paperOf(sql, open.exam.id)!, Date.now())
  return now.status === 'submitted' ? conflict('Jawabannya sudah dikumpulkan.') : { ...open, attempt: now }
}
/** Everybody concerned hears of the change. */
function done(sql: SqlStorage, { me, session, exam }: Watched, attempt: Attempt, action: string, detail = '') {
  logAction(sql, session.id, me.id, action, attempt.id, detail)
  noteAttempt(sql, { attempt, session, source: paperOf(sql, exam.id)! })
}

export function unlock(sql: SqlStorage, userId: number, sessionId: number, attemptId: number): { ok: true } | AppError {
  const open = target(sql, userId, sessionId, attemptId)
  if (isError(open)) return open
  if (open.attempt.status !== 'locked') return conflict('Ujiannya tidak terkunci.')
  sql.exec("UPDATE ujian_attempts SET status = 'active', violations = 0 WHERE id = ?", attemptId)
  done(sql, open, { ...open.attempt, status: 'active', violations: 0 }, 'unlock')
  return { ok: true }
}
/** Lets go of the device. A registered participant logs in again; somebody from an open link types the code. */
export function resetDevice(sql: SqlStorage, userId: number, sessionId: number, attemptId: number): { code: string | null } | AppError {
  const open = target(sql, userId, sessionId, attemptId)
  if (isError(open)) return open
  const { attempt } = open, code = attempt.participant_id === null ? pick(6, '0123456789') : null
  sql.exec('UPDATE ujian_attempts SET device_hash = NULL, resume_code = ? WHERE id = ?', code, attemptId)
  if (attempt.participant_id !== null) sql.exec('DELETE FROM ujian_logins WHERE participant_id = ?', attempt.participant_id)
  else sql.exec('DELETE FROM ujian_login_failures WHERE key = ?', `resume ${sessionId}`)
  note(sql, { drop: attemptId })
  done(sql, open, { ...attempt, device_hash: null, resume_code: code }, 'reset')
  return { code }
}
export function addMinutes(sql: SqlStorage, userId: number, sessionId: number, attemptId: number, typed: unknown): { ok: true } | AppError {
  const minutes = integer(typed, 1, 60), open = target(sql, userId, sessionId, attemptId)
  if (isError(open)) return open
  if (minutes === null) return invalid('Tambahan waktu harus 1 sampai 60 menit.')
  const extra_seconds = open.attempt.extra_seconds + minutes * 60
  sql.exec('UPDATE ujian_attempts SET extra_seconds = ? WHERE id = ?', extra_seconds, attemptId)
  done(sql, open, { ...open.attempt, extra_seconds }, 'extra', String(minutes))
  note(sql, { attempt: attemptId, event: () => ({ t: 'message', text: `Pengawas menambah waktumu ${minutes} menit.` }) })
  return { ok: true }
}
export function submitFor(sql: SqlStorage, userId: number, sessionId: number, attemptId: number): { ok: true } | AppError {
  const open = target(sql, userId, sessionId, attemptId)
  if (isError(open)) return open
  done(sql, open, finish(sql, open.attempt, open.session, paperOf(sql, open.exam.id)!, 'proctor', Date.now()), 'submit')
  return { ok: true }
}

// ---------------------------------------------------------------- for the session

/** To one participant, or to all who are working. Says how many were connected: nobody else will see it. */
export function sendMessage({ sql, state }: Pick<RpcContext, 'sql' | 'state'>, userId: number, sessionId: number, attemptId: number | null, typed: unknown): { reached: number } | AppError {
  const message = text(typed), open = attemptId === null ? watched(sql, userId, sessionId) : target(sql, userId, sessionId, attemptId)
  if (isError(open)) return open
  if (!message || message.length > 200) return invalid('Isi pesan, paling panjang 200 karakter.')
  const to = attemptId === null ? { room: sessionId } : { attempt: attemptId }
  logAction(sql, sessionId, userId, 'message', attemptId, message)
  note(sql, { ...to, event: () => ({ t: 'message', text: message }) })
  note(sql, { staff: sessionId, event: () => ({ t: 'refresh' }) })
  return { reached: reached(state, to) }
}

/** Tells the staff to read the session again, and every participant who is working their new state. */
function tellAll(sql: SqlStorage, { me, exam }: Watched, sessionId: number, action: string) {
  const session = sessionOf(sql, sessionId)!, source = paperOf(sql, exam.id)!
  logAction(sql, sessionId, me.id, action)
  for (const attempt of sql.exec<Attempt>("SELECT * FROM ujian_attempts WHERE session_id = ? AND status <> 'submitted'", sessionId).toArray()) note(sql, { attempt: attempt.id, event: () => attemptEvent({ attempt, session, source }) })
  note(sql, { staff: sessionId, event: () => ({ t: 'refresh' }) })
}
const running = (open: Watched): AppError | null => phaseOf(open.session, Date.now()) === 'open' ? null : conflict('Sesi ini tidak sedang berjalan.')

export function pauseSession(sql: SqlStorage, userId: number, id: number): { ok: true } | AppError {
  const open = watched(sql, userId, id)
  if (isError(open)) return open
  const wrong = running(open)
  if (wrong) return wrong
  if (open.session.paused_at) return conflict('Sesi ini sudah dijeda.')
  sql.exec('UPDATE ujian_sessions SET paused_at = ? WHERE id = ?', new Date().toISOString(), id)
  tellAll(sql, open, id, 'pause')
  return { ok: true }
}
export function resumeSession(sql: SqlStorage, userId: number, id: number): { ok: true } | AppError {
  const open = watched(sql, userId, id)
  if (isError(open)) return open
  if (!open.session.paused_at || open.session.closed_at) return conflict('Sesi ini tidak sedang dijeda.')
  sql.exec('UPDATE ujian_sessions SET paused_seconds = ?, paused_at = NULL WHERE id = ?', pausedMs(open.session, Date.now()) / 1000, id)
  tellAll(sql, open, id, 'resume')
  return { ok: true }
}
/** Those who already started keep working; only who comes later needs the new one. */
export function renewToken(sql: SqlStorage, userId: number, id: number): { token: string } | AppError {
  const open = watched(sql, userId, id)
  if (isError(open)) return open
  if (phaseOf(open.session, Date.now()) === 'done') return conflict('Sesi ini sudah berakhir.')
  if (open.session.token === null) return conflict('Sesi ini tidak memakai token.')
  const token = newToken()
  sql.exec('UPDATE ujian_sessions SET token = ? WHERE id = ?', token, id)
  logAction(sql, id, userId, 'token')
  note(sql, { staff: id, event: () => ({ t: 'refresh' }) })
  return { token }
}
