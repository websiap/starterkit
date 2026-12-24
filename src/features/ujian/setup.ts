// First run (SPEC 4): the wizard's answers, the sample, and what the first page shows.
import { getSetting, putSetting } from '@/features/settings/server'
import { NO_STAFF, adminOnly, staff } from './access'
import { phaseOf, sessionEnd } from './clock'
import { conflict, invalid, isError, text, type AppError } from './contract'
import { addPicks, createExam, publishExam, updateExam, forgetPaper } from './exams'
import { createBank, savePassage, saveQuestion } from './banks'
import { ZONES, isKind } from './kinds'
import { SAMPLE_BANK, SAMPLE_EXAM, SAMPLE_PASSAGE, SAMPLE_QUESTIONS } from './sample'
import { createSession, type Session } from './sessions'

type Kept = { bank: number; exam: number }
export function sampleOf(sql: SqlStorage): Kept | null {
  try {
    const kept = JSON.parse(getSetting(sql, 'ujian.sample') || 'null') as Kept | null
    return kept && sql.exec('SELECT 1 FROM ujian_banks WHERE id = ? UNION SELECT 1 FROM ujian_exams WHERE id = ?', kept.bank, kept.exam).toArray().length ? kept : null
  } catch { return null }
}

/** Saves the wizard's steps; `ready` opens the app for the other staff. Returns the public settings that changed. */
export function saveSetup(sql: SqlStorage, userId: number, input: Record<string, unknown>): { settings: Record<string, string | boolean> } | AppError {
  const refused = adminOnly(sql, userId)
  if (refused) return refused
  const settings: Record<string, string | boolean> = {}
  if ('kind' in input) { if (!isKind(input.kind)) return invalid('Pilih jenis lembaga.'); settings['ujian.kind'] = input.kind }
  if ('name' in input) {
    const name = text(input.name)
    if (!name) return invalid('Nama lembaga wajib diisi.')
    if (name.length > 80) return invalid('Nama lembaga paling panjang 80 karakter.')
    settings['site.title'] = name
  }
  if ('city' in input) { const city = text(input.city); if (city.length > 60) return invalid('Nama kota paling panjang 60 karakter.'); settings['ujian.city'] = city }
  if ('timezone' in input) { if (typeof input.timezone !== 'string' || !Object.hasOwn(ZONES, input.timezone)) return invalid('Pilih zona waktu.'); settings['ujian.timezone'] = input.timezone }
  if (input.ready === true) settings['ujian.ready'] = true
  for (const [key, value] of Object.entries(settings)) putSetting(sql, key, value, userId)
  return { settings }
}

/** One bank with every type, one exam, and one session that is open for a week (SPEC 4). */
export function createSample(sql: SqlStorage, userId: number): { exam: number; code: string } | AppError {
  const refused = adminOnly(sql, userId)
  if (refused) return refused
  if (sampleOf(sql)) return conflict('Contoh sudah ada.')
  const bank = createBank(sql, userId, SAMPLE_BANK)
  if (isError(bank)) return bank
  const passage = savePassage(sql, userId, bank.id, SAMPLE_PASSAGE)
  if (isError(passage)) return passage
  const ids: number[] = []
  for (const { passage: uses, ...question } of SAMPLE_QUESTIONS) {
    const saved = saveQuestion(sql, userId, bank.id, { ...question, passage_id: uses ? passage.id : null })
    if (isError(saved)) return saved
    ids.push(saved.id)
  }
  const exam = createExam(sql, userId, SAMPLE_EXAM)
  if (isError(exam)) return exam
  const now = Date.now()
  for (const step of [
    () => updateExam(sql, userId, exam.id, { settings: { minutes: 30, tries: 10, release: 'submit', shows: 'answers' } }),
    () => addPicks(sql, userId, exam.id, ids),
    () => publishExam(sql, userId, exam.id),
  ]) { const done = step(); if (isError(done)) return done }
  const session = createSession(sql, userId, exam.id, { name: 'Sesi contoh', entry: 'open', ask_group: false, starts_at: new Date(now).toISOString(), ends_at: new Date(now + 7 * 86400_000).toISOString() })
  if (isError(session)) return session
  putSetting(sql, 'ujian.sample', JSON.stringify({ bank: bank.id, exam: exam.id } satisfies Kept), userId)
  return { exam: exam.id, code: session.code }
}
/** Removes the sample with everything made from it: its sessions and attempts go with the exam. */
export function deleteSample(sql: SqlStorage, userId: number): { ok: true } | AppError {
  const refused = adminOnly(sql, userId), kept = sampleOf(sql)
  if (refused) return refused
  if (kept) {
    sql.exec('DELETE FROM ujian_exams WHERE id = ?', kept.exam)
    sql.exec('DELETE FROM ujian_banks WHERE id = ?', kept.bank)
    forgetPaper(sql, kept.exam)
  }
  putSetting(sql, 'ujian.sample', null, userId)
  return { ok: true }
}

export type SessionCard = Pick<Session, 'id' | 'exam_id' | 'name' | 'room' | 'entry' | 'code' | 'starts_at'> & { ends_at: string; title: string; subject: string; paused: boolean; phase: 'coming' | 'open' | 'done'; working: number; submitted: number }
/** The first page: sessions this person owns or watches that run now, come, or ended in the last week. */
export function home(sql: SqlStorage, userId: number): { ready: boolean; sample: boolean; now: string; sessions: SessionCard[] } | AppError {
  const me = staff(sql, userId), now = Date.now()
  if (!me) return NO_STAFF
  const rows = sql.exec<Session & { title: string; subject: string; working: number; submitted: number }>(`SELECT s.*, e.title, e.subject,
      (SELECT count(*) FROM ujian_attempts a WHERE a.session_id = s.id AND a.status <> 'submitted') AS working,
      (SELECT count(*) FROM ujian_attempts a WHERE a.session_id = s.id AND a.status = 'submitted') AS submitted
    FROM ujian_sessions s JOIN ujian_exams e ON e.id = s.exam_id
    WHERE e.status = 'published' AND s.ends_at > ? AND (? OR e.owner_id = ? OR EXISTS (SELECT 1 FROM ujian_session_proctors w WHERE w.session_id = s.id AND w.user_id = ?))
    ORDER BY s.starts_at LIMIT 200`, new Date(now - 7 * 86400_000).toISOString(), Number(me.admin), me.id, me.id).toArray()
  return {
    ready: getSetting(sql, 'ujian.ready'), sample: sampleOf(sql) !== null, now: new Date(now).toISOString(),
    sessions: rows.map(row => ({
      id: row.id, exam_id: row.exam_id, name: row.name, room: row.room, entry: row.entry, code: row.code, starts_at: row.starts_at, ends_at: row.closed_at ?? new Date(sessionEnd(row, now)).toISOString(),
      title: row.title, subject: row.subject, paused: row.paused_at !== null && !row.closed_at, working: row.working, submitted: row.submitted,
      phase: phaseOf(row, now),
    })),
  }
}
