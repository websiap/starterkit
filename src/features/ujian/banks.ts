// Question banks, passages, and questions (SPEC 6).
import { NO_STAFF, owns, staff } from './access'
import { LIMITS, invalid, isError, missing, text, type AppError } from './contract'
import { checkQuestion, checkTags } from './question'

const GONE = missing('Bank soal')
export type Bank = { id: number; name: string; subject: string; owner_id: number | null; shared: number; active: number }

const bankOf = (sql: SqlStorage, id: number) => sql.exec<Bank>('SELECT id, name, subject, owner_id, shared, active FROM ujian_banks WHERE id = ?', id).toArray()[0] ?? null
/** The bank when this person may change it. */
export function ownBank(sql: SqlStorage, userId: number, id: number): Bank | AppError {
  const bank = bankOf(sql, id)
  return bank && owns(staff(sql, userId), bank.owner_id) ? bank : GONE
}

function bankInput(input: Record<string, unknown>): { name: string; subject: string } | AppError {
  const name = text(input.name), subject = text(input.subject)
  if (!name) return invalid('Nama bank wajib diisi.')
  if (name.length > 100) return invalid('Nama bank paling panjang 100 karakter.')
  return subject.length > 60 ? invalid('Nama mata pelajaran paling panjang 60 karakter.') : { name, subject }
}
export function createBank(sql: SqlStorage, userId: number, input: Record<string, unknown>): { id: number } | AppError {
  const me = staff(sql, userId), checked = bankInput(input)
  if (!me) return NO_STAFF
  return isError(checked) ? checked : sql.exec<{ id: number }>('INSERT INTO ujian_banks (name, subject, owner_id) VALUES (?, ?, ?) RETURNING id', checked.name, checked.subject, me.id).one()
}

export function savePassage(sql: SqlStorage, userId: number, bankId: number, input: Record<string, unknown>, id: number | null = null): { id: number } | AppError {
  const bank = ownBank(sql, userId, bankId), title = text(input.title), body = text(input.body)
  if (isError(bank)) return bank
  if (!title || title.length > 100) return invalid('Isi judul bacaan, paling panjang 100 karakter.')
  if (!body || body.length > LIMITS.passage) return invalid('Isi bacaan, paling panjang 20.000 karakter.')
  const now = new Date().toISOString()
  const saved = id === null ? sql.exec<{ id: number }>('INSERT INTO ujian_passages (bank_id, title, body, updated_at) VALUES (?, ?, ?, ?) RETURNING id', bankId, title, body, now)
    : sql.exec<{ id: number }>('UPDATE ujian_passages SET title = ?, body = ?, updated_at = ? WHERE id = ? AND bank_id = ? RETURNING id', title, body, now, id, bankId)
  return saved.toArray()[0] ?? missing('Bacaan')
}

export function saveQuestion(sql: SqlStorage, userId: number, bankId: number, input: Record<string, unknown>, id: number | null = null): { id: number } | AppError {
  const bank = ownBank(sql, userId, bankId)
  if (isError(bank)) return bank
  const question = checkQuestion(input), tags = checkTags(input.tags)
  if (isError(question)) return question
  if (isError(tags)) return tags
  const passage = input.passage_id ?? null
  if (passage !== null && !sql.exec('SELECT 1 FROM ujian_passages WHERE id = ? AND bank_id = ?', Number(passage), bankId).toArray().length) return missing('Bacaan')
  if (question.audio_id && !sql.exec("SELECT 1 FROM ujian_files WHERE id = ? AND kind = 'audio'", question.audio_id).toArray().length) return missing('Audio')
  const values = [passage === null ? null : Number(passage), question.type, question.body, JSON.stringify(question.content), question.explanation, question.points,
    question.audio_id, question.audio_plays, JSON.stringify(tags), new Date().toISOString()]
  if (id === null) {
    return sql.exec<{ id: number }>(`INSERT INTO ujian_questions (passage_id, type, body, content, explanation, points, audio_id, audio_plays, tags, updated_at, bank_id, position)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM ujian_questions WHERE bank_id = ?)) RETURNING id`, ...values, bankId, bankId).one()
  }
  return sql.exec<{ id: number }>(`UPDATE ujian_questions SET passage_id = ?, type = ?, body = ?, content = ?, explanation = ?, points = ?, audio_id = ?, audio_plays = ?, tags = ?, updated_at = ?
    WHERE id = ? AND bank_id = ? RETURNING id`, ...values, id, bankId).toArray()[0] ?? missing('Soal')
}
