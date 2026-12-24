// The sessions of an exam as its owner manages them (SPEC 7): the list with what would go wrong, changes, closing, a makeup
// session, and why somebody does not see theirs.
import { getSetting } from '@/features/settings/read'
import { owns, staff } from './access'
import { attemptEvent, attemptOf, finish, noteAttempt, type Attempt } from './attempts'
import { deadlineOf, pausedMs, phaseOf, sessionEnd } from './clock'
import { conflict, invalid, isError, missing, text, type AppError, type Exam, type ExamPage, type Person, type SessionNotes, type SessionRow } from './contract'
import { NOW, examOf, ownExam, paperOf, readExam } from './exams'
import { wordsOf, zoneOf } from './kinds'
import { note } from './live'
import { NO_SESSION, checkSession, createSession, linkSession, newToken, sessionOf, takenBy, takenError, type Session } from './sessions'

type Member = { id: number; number: string; name: string; active: number; group_name: string }
const wordOf = (sql: SqlStorage) => wordsOf(getSetting(sql, 'ujian.kind')).participant.toLowerCase()
const time = (ms: number) => new Date(ms).toISOString()

/** Everybody who may log in and belongs to these groups or is named alone. */
const membersOf = (sql: SqlStorage, groups: number[], participants: number[]): Member[] =>
  sql.exec<Member>("SELECT p.id, p.number, p.name, p.active, coalesce(g.name, '') AS group_name FROM ujian_participants p LEFT JOIN ujian_groups g ON g.id = p.group_id WHERE p.active = 1 AND (p.group_id IN (SELECT value FROM json_each(?)) OR p.id IN (SELECT value FROM json_each(?))) ORDER BY p.name", JSON.stringify(groups), JSON.stringify(participants)).toArray()
export const linksOf = (sql: SqlStorage, id: number) => ({
  groups: sql.exec<Person>('SELECT g.id, g.name FROM ujian_session_groups l JOIN ujian_groups g ON g.id = l.group_id WHERE l.session_id = ? ORDER BY g.name', id).toArray(),
  participants: sql.exec<Person & { number: string }>('SELECT p.id, p.name, p.number FROM ujian_session_participants l JOIN ujian_participants p ON p.id = l.participant_id WHERE l.session_id = ? ORDER BY p.name', id).toArray(),
  proctors: sql.exec<Person>("SELECT u.id, coalesce(nullif(u.display_name, ''), u.username) AS name FROM ujian_session_proctors l JOIN users u ON u.id = l.user_id WHERE l.session_id = ? ORDER BY name", id).toArray(),
})
export const invited = (sql: SqlStorage, session: Session): Member[] => {
  if (session.entry === 'open') return []
  const { groups, participants } = linksOf(sql, session.id)
  return membersOf(sql, groups.map(group => group.id), participants.map(person => person.id))
}
const startedExam = (sql: SqlStorage, examId: number) => new Set(sql.exec<{ id: number }>('SELECT DISTINCT a.participant_id AS id FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ? AND a.participant_id IS NOT NULL', examId).toArray().map(row => row.id))
/** Expected in this session, never started the exam, and not waiting for another session of it. */
export function absentOf(sql: SqlStorage, session: Session): Member[] {
  const started = startedExam(sql, session.exam_id), absent = invited(sql, session).filter(person => !started.has(person.id))
  if (!absent.length) return []
  const waiting = new Set(liveSessions(sql).filter(other => other.exam_id === session.exam_id && other.id !== session.id).flatMap(other => invited(sql, other).map(person => person.id)))
  return absent.filter(person => !waiting.has(person.id))
}
const liveSessions = (sql: SqlStorage) => {
  const now = Date.now()
  return sql.exec<Session>("SELECT s.* FROM ujian_sessions s JOIN ujian_exams e ON e.id = s.exam_id WHERE s.closed_at IS NULL AND e.status = 'published'").toArray().filter(session => phaseOf(session, now) !== 'done')
}

export function ownSession(sql: SqlStorage, userId: number, id: number): { session: Session; exam: Exam } | AppError {
  const session = sessionOf(sql, id), exam = session && examOf(sql, session.exam_id)
  return session && exam && owns(staff(sql, userId), exam.owner_id) ? { session, exam } : NO_SESSION
}

/** The exam's page: its questions, settings, and sessions. */
export function examPage(sql: SqlStorage, userId: number, examId: number): ExamPage | AppError {
  const page = readExam(sql, userId, examId)
  if (isError(page)) return page
  const now = Date.now(), word = wordOf(sql), rows = sql.exec<Session>('SELECT * FROM ujian_sessions WHERE exam_id = ? ORDER BY starts_at, id', examId).toArray()
  const counts = new Map(sql.exec<{ id: number; started: number; submitted: number }>("SELECT a.session_id AS id, count(*) AS started, sum(a.status = 'submitted') AS submitted FROM ujian_attempts a JOIN ujian_sessions s ON s.id = a.session_id WHERE s.exam_id = ? GROUP BY a.session_id", examId).toArray().map(row => [row.id, row]))
  const busy = rows.some(session => phaseOf(session, now) !== 'done')
  const live = busy ? liveSessions(sql).map(session => ({ session, ids: new Set(invited(sql, session).map(person => person.id)) })) : []
  const files = busy ? [...paperOf(sql, examId)!.files] : []
  const lost = files.length - (files.length ? sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_files WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(files)).one().n : 0)
  return { ...page, sessions: rows.map((session): SessionRow => {
    const phase = phaseOf(session, now), people = invited(sql, session), links = linksOf(sql, session.id), problems: string[] = []
    if (phase !== 'done') {
      if (session.entry === 'registered' && !people.length) problems.push(`Belum ada ${word}.`)
      if (!links.proctors.length) problems.push('Belum ada pengawas.')
      if (lost) problems.push(`${lost} gambar atau audio di soal hilang.`)
      const twice = people.filter(person => live.some(other => other.session.id !== session.id && other.ids.has(person.id) && Date.parse(other.session.starts_at) < sessionEnd(session, now) && sessionEnd(other.session, now) > Date.parse(session.starts_at)))
      if (twice.length) problems.push(`${twice.length} ${word} punya sesi lain di waktu yang sama: ${short(twice.map(person => person.name))}.`)
    }
    return {
      id: session.id, name: session.name, room: session.room, entry: session.entry, code: session.code, token: session.token, starts_at: session.starts_at, ends_at: session.ends_at, until: session.closed_at ?? time(sessionEnd(session, now)),
      phase, paused: !!session.paused_at && phase !== 'done', max_open: session.max_open, ask_group: !!session.ask_group, ...links,
      expected: people.length, started: counts.get(session.id)?.started ?? 0, submitted: counts.get(session.id)?.submitted ?? 0,
      absent: phase === 'done' && session.entry === 'registered' ? absentOf(sql, session).map(person => person.name) : [], problems,
    }
  }) }
}
const short = (names: string[]) => names.slice(0, 3).join(', ') + (names.length > 3 ? `, dan ${names.length - 3} lainnya` : '')

/** What the form can say before it is saved: how many, who is taken, and how many that day in all (SPEC 14). */
export function sessionNotes(sql: SqlStorage, userId: number, examId: number, input: Record<string, unknown>): SessionNotes | AppError {
  const own = ownExam(sql, userId, examId)
  if (isError(own)) return own
  const list = (value: unknown) => Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id)) : []
  const registered = input.entry !== 'open', groups = registered ? list(input.groups) : [], participants = registered ? list(input.participants) : [], except = typeof input.session === 'number' ? input.session : null
  const expected = registered ? membersOf(sql, groups, participants).length : Number(input.max_open) || 0
  const start = typeof input.starts_at === 'string' ? Date.parse(input.starts_at) : NaN, shift = zoneOf(getSetting(sql, 'ujian.timezone')).offset * 3600_000
  const midnight = Math.floor((start + shift) / 86400_000) * 86400_000 - shift
  const others = Number.isFinite(start) ? sql.exec<Session>('SELECT * FROM ujian_sessions WHERE starts_at >= ? AND starts_at < ? AND id IS NOT ?', time(midnight), time(midnight + 86400_000), except).toArray() : []
  return { expected, taken: takenBy(sql, examId, groups, participants, except), day: expected + others.reduce((sum, session) => sum + (session.entry === 'open' ? session.max_open : invited(sql, session).length), 0) }
}

/** The start and the way in stay as they are once a session runs; a finished one does not change. */
export function updateSession(sql: SqlStorage, userId: number, id: number, raw: Record<string, unknown>): { id: number } | AppError {
  const own = ownSession(sql, userId, id)
  if (isError(own)) return own
  const { session } = own, now = Date.now(), phase = phaseOf(session, now), word = wordOf(sql)
  if (phase === 'done') return conflict('Sesi ini sudah berakhir, jadi tidak bisa diubah.')
  const input = checkSession(sql, raw)
  if (isError(input)) return input
  if (phase === 'open' && (input.starts_at !== session.starts_at || input.entry !== session.entry)) return conflict('Sesi sudah berjalan. Waktu mulai dan cara masuk tidak bisa diubah.')
  if (Date.parse(input.ends_at) + pausedMs(session, now) <= now) return invalid('Waktu selesai sudah lewat. Untuk mengakhiri sesi, pakai Tutup sesi.')
  const taken = takenBy(sql, session.exam_id, input.groups, input.participants, id)
  if (taken.length) return takenError(taken, word)
  if (input.entry === 'registered') {
    const kept = JSON.stringify(membersOf(sql, input.groups, input.participants).map(person => person.id))
    const out = sql.exec<{ name: string }>("SELECT name FROM ujian_attempts WHERE session_id = ? AND status <> 'submitted' AND participant_id NOT IN (SELECT value FROM json_each(?))", id, kept).toArray()
    if (out.length) return conflict(`${out.length} ${word} sedang mengerjakan, jadi tidak bisa dikeluarkan: ${short(out.map(row => row.name))}.`)
  }
  sql.exec('UPDATE ujian_sessions SET name = ?, room = ?, entry = ?, token = ?, starts_at = ?, ends_at = ?, max_open = ?, ask_group = ? WHERE id = ?',
    input.name, input.room, input.entry, input.needsToken ? session.token ?? newToken() : null, input.starts_at, input.ends_at, input.max_open, input.ask_group, id)
  linkSession(sql, id, input)
  const changed = sessionOf(sql, id)!, source = paperOf(sql, session.exam_id)!
  if (input.ends_at !== session.ends_at) for (const attempt of sql.exec<Attempt>("SELECT * FROM ujian_attempts WHERE session_id = ? AND status <> 'submitted'", id).toArray()) note(sql, { attempt: attempt.id, event: () => attemptEvent({ attempt, session: changed, source }) })
  note(sql, { staff: id, event: () => ({ t: 'refresh' }) })
  return { id }
}

export function deleteSession(sql: SqlStorage, userId: number, id: number): { ok: true } | AppError {
  const own = ownSession(sql, userId, id)
  if (isError(own)) return own
  if (sql.exec('SELECT 1 FROM ujian_attempts WHERE session_id = ? LIMIT 1', id).toArray().length) return conflict('Sesi ini sudah dikerjakan, jadi tidak bisa dihapus.')
  sql.exec('DELETE FROM ujian_sessions WHERE id = ?', id)
  return { ok: true }
}

export const logAction = (sql: SqlStorage, sessionId: number, userId: number, action: string, attemptId: number | null = null, detail = '') =>
  sql.exec('INSERT INTO ujian_session_log (session_id, user_id, attempt_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)', sessionId, userId, attemptId, action, detail, NOW())

/** Ends a session now and submits everybody who still works, also the locked ones. */
export function closeSession(sql: SqlStorage, userId: number, id: number): { submitted: number } | AppError {
  const own = ownSession(sql, userId, id)
  if (isError(own)) return own
  const { session, exam } = own, now = Date.now(), source = paperOf(sql, exam.id)!
  if (session.closed_at) return conflict('Sesi ini sudah ditutup.')
  if (now < Date.parse(session.starts_at)) return conflict('Sesi ini belum dibuka. Hapus saja.')
  const open = sql.exec<{ id: number }>("SELECT id FROM ujian_attempts WHERE session_id = ? AND status <> 'submitted'", id).toArray()
  for (const row of open) {
    const attempt = attemptOf(sql, row.id)!, deadline = deadlineOf(session, attempt, exam.settings.minutes, now)
    noteAttempt(sql, { attempt: finish(sql, attempt, session, source, deadline <= now ? 'time' : 'proctor', Math.min(deadline, now)), session, source })
  }
  sql.exec('UPDATE ujian_sessions SET closed_at = ?, paused_seconds = ?, paused_at = NULL WHERE id = ?', time(Math.min(now, sessionEnd(session, now))), pausedMs(session, now) / 1000, id)
  logAction(sql, id, userId, 'close')
  note(sql, { staff: id, event: () => ({ t: 'refresh' }) })
  return { submitted: open.length }
}

/** A session for exactly those who were expected and never started; the caller only sets when. */
export function makeupSession(sql: SqlStorage, userId: number, id: number, input: Record<string, unknown>): { id: number; code: string; token: string | null } | AppError {
  const own = ownSession(sql, userId, id)
  if (isError(own)) return own
  const { session } = own
  if (phaseOf(session, Date.now()) !== 'done') return conflict('Sesi ini belum berakhir.')
  const participants = absentOf(sql, session).map(person => person.id)
  if (!participants.length) return conflict(`Tidak ada ${wordOf(sql)} yang perlu susulan.`)
  return createSession(sql, userId, session.exam_id, { ...input, entry: 'registered', groups: [], participants })
}

/** Why the participant with this number does or does not get the session (SPEC 7). */
export function whyNot(sql: SqlStorage, userId: number, id: number, number: string): { ok: boolean; name: string; reason: string } | AppError {
  const own = ownSession(sql, userId, id)
  if (isError(own)) return own
  const { session, exam } = own, words = wordsOf(getSetting(sql, 'ujian.kind')), who = words.participant.toLowerCase(), now = Date.now(), phase = phaseOf(session, now)
  const person = sql.exec<Member & { group_id: number | null }>("SELECT p.id, p.number, p.name, p.active, p.group_id, coalesce(g.name, '') AS group_name FROM ujian_participants p LEFT JOIN ujian_groups g ON g.id = p.group_id WHERE p.number = ?", text(number)).toArray()[0]
  if (!person) return missing(`${words.participant} dengan nomor ini`)
  const no = (reason: string) => ({ ok: false, name: person.name, reason })
  if (!person.active) return no(`Akun ${who} ini nonaktif, jadi tidak bisa masuk. Aktifkan lagi di halaman ${words.participant}.`)
  if (exam.status !== 'published') return no('Ujian ini sudah diarsipkan.')
  if (session.entry === 'open') return no('Sesi ini dibuka lewat tautan, jadi tidak muncul setelah masuk. Bagikan tautannya.')
  const { groups, participants } = linksOf(sql, id)
  if (!participants.some(row => row.id === person.id) && !groups.some(group => group.id === person.group_id))
    return no(`${person.group_name ? `${words.group}-nya ${person.group_name}` : `Belum punya ${words.group.toLowerCase()}`}, dan tidak termasuk sesi ini.`)
  if (phase === 'done') return no('Sesi ini sudah berakhir.')
  const attempts = sql.exec<{ session_id: number; status: string }>('SELECT session_id, status FROM ujian_attempts WHERE participant_id = ? AND exam_id = ?', person.id, exam.id).toArray(), running = attempts.find(row => row.status !== 'submitted')
  if (running && running.session_id === id) return { ok: true, name: person.name, reason: running.status === 'locked' ? 'Sedang mengerjakan, tapi terkunci. Buka kuncinya di Pengawasan.' : 'Sedang mengerjakan sesi ini.' }
  if (attempts.length >= exam.settings.tries) return no(`Kesempatannya sudah habis: ${attempts.length} dari ${exam.settings.tries} terpakai.`)
  if (phase === 'coming') return no('Sesi ini belum dibuka. Sudah terlihat di halamannya, dan bisa dikerjakan saat waktunya tiba.')
  return { ok: true, name: person.name, reason: `Sesi ini muncul setelah ${who} masuk dengan nomor ini.` }
}

/** Staff who can be named as a proctor. */
export function listStaff(sql: SqlStorage, userId: number): { staff: Person[] } | AppError {
  return staff(sql, userId) ? { staff: sql.exec<Person>("SELECT id, coalesce(nullif(display_name, ''), username) AS name FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE").toArray() } : missing('Akun')
}
