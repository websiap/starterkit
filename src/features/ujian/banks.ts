// Question banks, passages, and questions (SPEC 6).
import { NO_STAFF, owns, staff, type Staff } from './access'
import { LIMITS, conflict, invalid, isError, missing, text, type AppError, type BankPage, type BankQuestion, type BankSummary, type QuestionCore, type Used } from './contract'
import { checkQuestion, checkTags, fileIds, textsOf } from './question'

const GONE = missing('Bank soal')
export type Bank = { id: number; name: string; subject: string; owner_id: number | null; shared: number; active: number }

const bankOf = (sql: SqlStorage, id: number) => sql.exec<Bank>('SELECT id, name, subject, owner_id, shared, active FROM ujian_banks WHERE id = ?', id).toArray()[0] ?? null
/** The bank when this person may change it. */
export function ownBank(sql: SqlStorage, userId: number, id: number): Bank | AppError {
  const bank = bankOf(sql, id)
  return bank && owns(staff(sql, userId), bank.owner_id) ? bank : GONE
}

/** The bank when this person may read it: their own, a shared one, or any for an admin. */
export function readableBank(sql: SqlStorage, userId: number, id: number): { me: Staff; bank: Bank } | AppError {
  const me = staff(sql, userId), bank = bankOf(sql, id)
  return bank && me && (owns(me, bank.owner_id) || bank.shared) ? { me, bank } : GONE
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

export function updateBank(sql: SqlStorage, userId: number, id: number, input: Record<string, unknown>): { id: number } | AppError {
  const bank = ownBank(sql, userId, id)
  if (isError(bank)) return bank
  const checked = bankInput({ ...bank, ...input })
  if (isError(checked)) return checked
  const flag = (key: 'shared' | 'active') => Number(typeof input[key] === 'boolean' ? input[key] : bank[key])
  sql.exec('UPDATE ujian_banks SET name = ?, subject = ?, shared = ?, active = ? WHERE id = ?', checked.name, checked.subject, flag('shared'), flag('active'), id)
  return { id }
}
export function deleteBank(sql: SqlStorage, userId: number, id: number): { ok: true } | AppError {
  const bank = ownBank(sql, userId, id)
  if (isError(bank)) return bank
  sql.exec('DELETE FROM ujian_banks WHERE id = ?', id)
  return { ok: true }
}
/** A bank of one's own with the same passages and questions. Files are not copied: both banks mention the same ones. */
export function copyBank(sql: SqlStorage, userId: number, id: number): { id: number } | AppError {
  const found = readableBank(sql, userId, id)
  if (isError(found)) return found
  const { me, bank } = found
  const copy = sql.exec<{ id: number }>('INSERT INTO ujian_banks (name, subject, owner_id) VALUES (?, ?, ?) RETURNING id', `Salinan ${bank.name}`.slice(0, 100), bank.subject, me.id).one().id
  const passages = new Map(sql.exec<{ id: number }>('SELECT id FROM ujian_passages WHERE bank_id = ? ORDER BY id', id).toArray().map(row =>
    [row.id, sql.exec<{ id: number }>('INSERT INTO ujian_passages (bank_id, title, body) SELECT ?, title, body FROM ujian_passages WHERE id = ? RETURNING id', copy, row.id).one().id]))
  for (const row of sql.exec<{ id: number; passage_id: number | null }>('SELECT id, passage_id FROM ujian_questions WHERE bank_id = ? ORDER BY position', id).toArray()) {
    sql.exec(`INSERT INTO ujian_questions (bank_id, passage_id, type, body, content, explanation, points, audio_id, audio_plays, tags, active, position)
      SELECT ?, ?, type, body, content, explanation, points, audio_id, audio_plays, tags, active, position FROM ujian_questions WHERE id = ?`, copy, row.passage_id === null ? null : passages.get(row.passage_id)!, row.id)
  }
  return { id: copy }
}

/** Drafts that ask bank questions, by question or by bank: titles of one's own, and how many are of others (their titles are not shown). */
function draftsOf(sql: SqlStorage, me: Staff, by: 'q.id' | 'q.bank_id', where: string, ...args: SqlStorageValue[]): Map<number, Used> {
  const used = new Map<number, Used>()
  for (const row of sql.exec<{ key: number; title: string; owner_id: number | null }>(`SELECT DISTINCT ${by} AS key, e.id, e.title, e.owner_id FROM ujian_exams e JOIN ujian_exam_picks p ON p.exam_id = e.id
    JOIN ujian_questions q ON q.id = p.question_id WHERE e.status = 'draft' AND ${where}`, ...args)) {
    const entry = used.get(row.key) ?? { titles: [], others: 0 }
    if (owns(me, row.owner_id)) entry.titles.push(row.title); else entry.others++
    used.set(row.key, entry)
  }
  return used
}
const UNUSED: Used = { titles: [], others: 0 }

export function listBanks(sql: SqlStorage, userId: number): { banks: BankSummary[] } | AppError {
  const me = staff(sql, userId)
  if (!me) return NO_STAFF
  const rows = sql.exec<Bank & { owner: string; questions: number }>(`SELECT b.id, b.name, b.subject, b.owner_id, b.shared, b.active, coalesce(nullif(u.display_name, ''), u.username, '') AS owner,
      (SELECT count(*) FROM ujian_questions q WHERE q.bank_id = b.id) AS questions
    FROM ujian_banks b LEFT JOIN users u ON u.id = b.owner_id WHERE ? OR b.owner_id = ? OR b.shared = 1 ORDER BY b.name COLLATE NOCASE`, Number(me.admin), me.id).toArray()
  const used = draftsOf(sql, me, 'q.bank_id', '1')
  return { banks: rows.map(row => ({ ...shown(row, me), owner: row.owner, questions: row.questions, used: owns(me, row.owner_id) ? used.get(row.id) ?? UNUSED : UNUSED })) }
}
const shown = (bank: Bank, me: Staff) => ({ id: bank.id, name: bank.name, subject: bank.subject, shared: !!bank.shared, active: !!bank.active, mine: owns(me, bank.owner_id), own: bank.owner_id === me.id })

type Row = Omit<BankQuestion, 'content' | 'tags' | 'active' | 'used'> & { content: string; tags: string; active: number }
export function readBank(sql: SqlStorage, userId: number, id: number): BankPage | AppError {
  const found = readableBank(sql, userId, id)
  if (isError(found)) return found
  const { me, bank } = found, mine = owns(me, bank.owner_id), used = mine ? draftsOf(sql, me, 'q.id', 'q.bank_id = ?', id) : new Map<number, Used>()
  return {
    bank: { ...shown(bank, me), owner: bank.owner_id === null ? '' : staffName(sql, bank.owner_id) },
    questions: sql.exec<Row>('SELECT id, passage_id, type, body, content, explanation, points, audio_id, audio_plays, tags, active FROM ujian_questions WHERE bank_id = ? ORDER BY position, id', id).toArray()
      .map(row => ({ ...row, content: JSON.parse(row.content), tags: JSON.parse(row.tags), active: !!row.active, used: used.get(row.id) ?? UNUSED }) as BankQuestion),
    passages: sql.exec<{ id: number; title: string; body: string }>('SELECT id, title, body FROM ujian_passages WHERE bank_id = ? ORDER BY title COLLATE NOCASE', id).toArray(),
    clips: sql.exec<{ id: string; name: string; size: number }>("SELECT id, name, size FROM ujian_files WHERE id IN (SELECT audio_id FROM ujian_questions WHERE bank_id = ? AND audio_id IS NOT NULL) ORDER BY name", id).toArray(),
  }
}
const staffName = (sql: SqlStorage, id: number) => sql.exec<{ name: string }>("SELECT coalesce(nullif(display_name, ''), username) AS name FROM users WHERE id = ?", id).toArray()[0]?.name ?? ''

/** Tags in use in the banks this person reads, the most used first. */
export function listTags(sql: SqlStorage, userId: number): { tags: string[] } | AppError {
  const me = staff(sql, userId)
  if (!me) return NO_STAFF
  return { tags: sql.exec<{ tag: string }>(`SELECT t.value AS tag FROM ujian_questions q JOIN ujian_banks b ON b.id = q.bank_id, json_each(q.tags) t
    WHERE q.tags <> '[]' AND (? OR b.owner_id = ? OR b.shared = 1) GROUP BY t.value ORDER BY count(*) DESC, t.value LIMIT 300`, Number(me.admin), me.id).toArray().map(row => row.tag) }
}

// ---------------------------------------------------------------- passages and questions

/** Every image a text mentions must be there: a sweep may have removed one that was uploaded long before. */
const lostImage = (sql: SqlStorage, texts: string[]): AppError | null => {
  const ids = fileIds(...texts)
  return ids.length && sql.exec<{ n: number }>("SELECT count(*) AS n FROM ujian_files WHERE kind = 'image' AND id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)).one().n < ids.length
    ? invalid('Ada gambar yang sudah tidak tersimpan. Hapus dari teks, lalu pasang lagi.') : null
}

function checkPassage(input: Record<string, unknown> | undefined): { title: string; body: string } | AppError {
  const title = text(input?.title), body = text(input?.body)
  if (!title || title.length > 100) return invalid('Isi judul bacaan, paling panjang 100 karakter.')
  return !body || body.length > LIMITS.passage ? invalid('Isi bacaan, paling panjang 20.000 karakter.') : { title, body }
}
export function savePassage(sql: SqlStorage, userId: number, bankId: number, input: Record<string, unknown>, id: number | null = null): { id: number } | AppError {
  const bank = ownBank(sql, userId, bankId), checked = checkPassage(input)
  if (isError(bank)) return bank
  if (isError(checked)) return checked
  const { title, body } = checked
  const lost = lostImage(sql, [body])
  if (lost) return lost
  const now = new Date().toISOString()
  const saved = id === null ? sql.exec<{ id: number }>('INSERT INTO ujian_passages (bank_id, title, body, updated_at) VALUES (?, ?, ?, ?) RETURNING id', bankId, title, body, now)
    : sql.exec<{ id: number }>('UPDATE ujian_passages SET title = ?, body = ?, updated_at = ? WHERE id = ? AND bank_id = ? RETURNING id', title, body, now, id, bankId)
  return saved.toArray()[0] ?? missing('Bacaan')
}

const FULL = invalid('Satu bank paling banyak 1.000 soal. Buat bank baru.')
const countOf = (sql: SqlStorage, bankId: number) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_questions WHERE bank_id = ?', bankId).one().n
const rowOf = (question: QuestionCore, tags: string[], passage: number | null) => [passage, question.type, question.body, JSON.stringify(question.content), question.explanation, question.points,
  question.audio_id, question.audio_plays, JSON.stringify(tags), new Date().toISOString()]
const insertQuestion = (sql: SqlStorage, bankId: number, values: ReturnType<typeof rowOf>, active: boolean) =>
  sql.exec<{ id: number }>(`INSERT INTO ujian_questions (passage_id, type, body, content, explanation, points, audio_id, audio_plays, tags, updated_at, active, bank_id, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM ujian_questions WHERE bank_id = ?)) RETURNING id`, ...values, Number(active), bankId, bankId).one()

/** Many questions at once, each with the place of its passage in `passages` or null. All are checked first, so all or none is saved. */
export function importQuestions(sql: SqlStorage, userId: number, bankId: number, input: Record<string, unknown>): { questions: number; passages: number } | AppError {
  const bank = ownBank(sql, userId, bankId), list = Array.isArray(input.questions) ? input.questions as Record<string, unknown>[] : [], texts = Array.isArray(input.passages) ? input.passages as Record<string, unknown>[] : []
  if (isError(bank)) return bank
  if (!list.length || list.length > LIMITS.importRows) return invalid(`Impor 1 sampai ${LIMITS.importRows} soal sekaligus.`)
  if (countOf(sql, bankId) + list.length > LIMITS.bankQuestions) return FULL
  const ready: { question: QuestionCore; tags: string[]; passage: number | null }[] = []
  for (const [i, raw] of list.entries()) {
    const question = checkQuestion(raw), tags = checkTags(raw?.tags), wrong = isError(question) ? question : isError(tags) ? tags : null
    if (wrong) return invalid(`Soal ke-${i + 1}: ${wrong.error}`)
    ready.push({ question: { ...question as QuestionCore, audio_id: null, audio_plays: 0 }, tags: tags as string[], passage: typeof raw.passage === 'number' && texts[raw.passage] ? raw.passage : null })
  }
  const used = [...new Set(ready.flatMap(item => item.passage ?? []))], wrong = used.map(at => checkPassage(texts[at])).find(isError)
  if (wrong) return wrong
  const lost = lostImage(sql, [...ready.flatMap(item => textsOf(item.question)), ...texts.map(item => text(item?.body))])
  if (lost) return lost
  const made = new Map<number, number>()
  for (const at of used) {
    const saved = savePassage(sql, userId, bankId, texts[at]!)
    if (isError(saved)) return saved
    made.set(at, saved.id)
  }
  for (const { question, tags, passage } of ready) insertQuestion(sql, bankId, rowOf(question, tags, passage === null ? null : made.get(passage)!), true)
  return { questions: ready.length, passages: made.size }
}

export function saveQuestion(sql: SqlStorage, userId: number, bankId: number, input: Record<string, unknown>, id: number | null = null): { id: number } | AppError {
  const bank = ownBank(sql, userId, bankId)
  if (isError(bank)) return bank
  const question = checkQuestion(input), tags = checkTags(input.tags)
  if (isError(question)) return question
  if (isError(tags)) return tags
  const passage = input.passage_id ?? null
  if (passage !== null && !sql.exec('SELECT 1 FROM ujian_passages WHERE id = ? AND bank_id = ?', Number(passage), bankId).toArray().length) return missing('Bacaan')
  const lost = lostImage(sql, textsOf(question))
  if (lost) return lost
  if (question.audio_id && !sql.exec("SELECT 1 FROM ujian_files WHERE id = ? AND kind = 'audio'", question.audio_id).toArray().length) return missing('Audio')
  const values = rowOf(question, tags, passage === null ? null : Number(passage))
  if (id === null) {
    if (countOf(sql, bankId) >= LIMITS.bankQuestions) return FULL
    return insertQuestion(sql, bankId, values, input.active !== false)
  }
  return sql.exec<{ id: number }>(`UPDATE ujian_questions SET passage_id = ?, type = ?, body = ?, content = ?, explanation = ?, points = ?, audio_id = ?, audio_plays = ?, tags = ?, updated_at = ?, active = coalesce(?, active)
    WHERE id = ? AND bank_id = ? RETURNING id`, ...values, typeof input.active === 'boolean' ? Number(input.active) : null, id, bankId).toArray()[0] ?? missing('Soal')
}

export function deletePassage(sql: SqlStorage, userId: number, bankId: number, id: number): { ok: true } | AppError {
  const bank = ownBank(sql, userId, bankId)
  if (isError(bank)) return bank
  const { n } = sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_questions WHERE bank_id = ? AND passage_id = ?', bankId, id).one()
  if (n) return conflict(`Bacaan ini masih dipakai ${n} soal.`)
  return sql.exec('DELETE FROM ujian_passages WHERE id = ? AND bank_id = ? RETURNING id', id, bankId).toArray().length ? { ok: true } : missing('Bacaan')
}
export function deleteQuestion(sql: SqlStorage, userId: number, bankId: number, id: number): { ok: true } | AppError {
  const bank = ownBank(sql, userId, bankId)
  if (isError(bank)) return bank
  return sql.exec('DELETE FROM ujian_questions WHERE id = ? AND bank_id = ? RETURNING id', id, bankId).toArray().length ? { ok: true } : missing('Soal')
}

/** Switches several questions on or off, or adds tags to them: all of them, or none when one would get too many. */
export function changeQuestions(sql: SqlStorage, userId: number, bankId: number, input: Record<string, unknown>): { changed: number } | AppError {
  const bank = ownBank(sql, userId, bankId), ids = Array.isArray(input.ids) ? input.ids.filter(id => Number.isSafeInteger(id)) : []
  if (isError(bank)) return bank
  const rows = sql.exec<{ id: number; tags: string }>('SELECT id, tags FROM ujian_questions WHERE bank_id = ? AND id IN (SELECT value FROM json_each(?))', bankId, JSON.stringify(ids)).toArray()
  if (!rows.length) return missing('Soal')
  if (typeof input.active === 'boolean') sql.exec('UPDATE ujian_questions SET active = ? WHERE bank_id = ? AND id IN (SELECT value FROM json_each(?))', Number(input.active), bankId, JSON.stringify(ids))
  if (Array.isArray(input.tags)) {
    const added = checkTags(input.tags)
    if (isError(added)) return added
    if (!added.length) return invalid('Tulis paling sedikit satu tag.')
    const next = rows.map(row => ({ id: row.id, tags: checkTags([...JSON.parse(row.tags) as string[], ...added]) }))
    const wrong = next.find(row => isError(row.tags))
    if (wrong) return wrong.tags as AppError
    for (const row of next) sql.exec('UPDATE ujian_questions SET tags = ? WHERE id = ?', JSON.stringify(row.tags), row.id)
  }
  return { changed: rows.length }
}

/** Puts a question at place `to` (from 0). Only the rows between its old and new place are written. */
export function moveQuestion(sql: SqlStorage, userId: number, bankId: number, id: number, to: unknown): { ok: true } | AppError {
  const bank = ownBank(sql, userId, bankId)
  if (isError(bank)) return bank
  const rows = sql.exec<{ id: number; position: number }>('SELECT id, position FROM ujian_questions WHERE bank_id = ? ORDER BY position, id', bankId).toArray(), from = rows.findIndex(row => row.id === id)
  if (from < 0) return missing('Soal')
  if (typeof to !== 'number' || !Number.isInteger(to) || to < 0 || to >= rows.length) return invalid('Urutan tidak valid.')
  const order = [...rows]
  order.splice(to, 0, ...order.splice(from, 1))
  order.forEach((row, i) => { if (row.position !== rows[i]!.position) sql.exec('UPDATE ujian_questions SET position = ? WHERE id = ?', rows[i]!.position, row.id) })
  return { ok: true }
}
