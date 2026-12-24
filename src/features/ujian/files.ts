// Records of images and audio (SPEC 3 and 14): who may load one, and which nobody mentions any more. The bytes are in R2
// (file-store.ts), never here.
import { NO_STAFF, staff } from './access'
import { attemptFiles, type Caller } from './attempts'
import { readableBank } from './banks'
import { isError, missing, type AppError, type FileKind, type StoredFile } from './contract'
import { ownExam } from './exams'
import { fileIds } from './question'

const GONE = missing('File')
const fileOf = (sql: SqlStorage, id: string) => sql.exec<StoredFile & { owner_id: number | null }>('SELECT id, key, kind, type, size, owner_id FROM ujian_files WHERE id = ?', id).toArray()[0] ?? null
const sent = ({ id, key, kind, type, size }: StoredFile): StoredFile => ({ id, key, kind, type, size })

/** The record comes before the bytes: when the upload fails, it is taken back or swept, and no object is ever without one. */
export function addFile(sql: SqlStorage, userId: number, file: { id: string; kind: FileKind; type: string; size: number; name: string }): StoredFile | AppError {
  if (!staff(sql, userId)) return NO_STAFF
  sql.exec('INSERT INTO ujian_files (id, key, kind, type, size, name, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', file.id, file.id, file.kind, file.type, file.size, file.name.slice(0, 100), userId, new Date().toISOString())
  return { ...file, key: file.id }
}
export function dropFile(sql: SqlStorage, userId: number, id: string): { ok: true } {
  sql.exec('DELETE FROM ujian_files WHERE id = ? AND owner_id = ?', id, userId)
  return { ok: true }
}

/** A file on a bank's page: one the bank mentions, or one this person just uploaded. */
export function bankFile(sql: SqlStorage, userId: number, bankId: number, id: string): StoredFile | AppError {
  const found = readableBank(sql, userId, bankId), file = fileOf(sql, id)
  if (isError(found) || !file) return GONE
  if (file.owner_id === userId) return sent(file)
  const mark = `file:${id})`
  return sql.exec(`SELECT 1 FROM ujian_questions WHERE bank_id = ? AND (audio_id = ? OR instr(body, ?) OR instr(content, ?) OR instr(explanation, ?))
    UNION ALL SELECT 1 FROM ujian_passages WHERE bank_id = ? AND instr(body, ?) LIMIT 1`, bankId, id, mark, mark, mark, bankId, mark).toArray().length ? sent(file) : GONE
}
/** A file on an exam's page: one of its questions, or of the bank questions a draft will ask. */
export function examFile(sql: SqlStorage, userId: number, examId: number, id: string): StoredFile | AppError {
  const own = ownExam(sql, userId, examId), file = fileOf(sql, id)
  if (isError(own) || !file) return GONE
  const mark = `file:${id})`, has = (q: string, p: string) => `SELECT 1 FROM ${q} WHERE (q.audio_id = ? OR instr(q.body, ?) OR instr(q.content, ?) OR instr(q.explanation, ?)) AND x.exam_id = ? UNION ALL SELECT 1 FROM ${p} WHERE instr(t.body, ?) AND x.exam_id = ? LIMIT 1`
  const query = own.exam.status === 'draft'
    ? has('ujian_exam_picks x JOIN ujian_questions q ON q.id = x.question_id', 'ujian_exam_picks x JOIN ujian_questions q ON q.id = x.question_id JOIN ujian_passages t ON t.id = q.passage_id')
    : has('ujian_exam_questions x JOIN ujian_exam_questions q ON q.id = x.id', 'ujian_exam_passages x JOIN ujian_exam_passages t ON t.id = x.id')
  return sql.exec(query, id, mark, mark, mark, examId, mark, examId).toArray().length ? sent(file) : GONE
}
/** A file for a participant: only one their own paper shows. */
export function attemptFile(sql: SqlStorage, attemptId: number, caller: Caller, id: string): StoredFile | AppError {
  const files = attemptFiles(sql, attemptId, caller), file = !isError(files) && files.has(id) ? fileOf(sql, id) : null
  return file ? sent(file) : GONE
}

/** Takes away the records of files older than a day that no question, passage, or exam mentions. Returns their rows. */
export type SweptFile = { id: string; key: string; kind: string; type: string; size: number; name: string; owner_id: number | null; created_at: string }
export function takeUnused(sql: SqlStorage, now: number): SweptFile[] {
  const old = sql.exec<SweptFile>('SELECT * FROM ujian_files WHERE created_at < ?', new Date(now - 86400_000).toISOString()).toArray()
  if (!old.length) return []
  const used = new Set<string>()
  for (const table of ['ujian_questions', 'ujian_exam_questions']) for (const row of sql.exec<{ audio_id: string | null; text: string }>(`SELECT audio_id, body || char(10) || content || char(10) || explanation AS text FROM ${table}`)) {
    if (row.audio_id) used.add(row.audio_id)
    fileIds(row.text).forEach(id => used.add(id))
  }
  for (const table of ['ujian_passages', 'ujian_exam_passages']) for (const row of sql.exec<{ body: string }>(`SELECT body FROM ${table}`)) fileIds(row.body).forEach(id => used.add(id))
  const unused = old.filter(file => !used.has(file.id))
  for (const file of unused) sql.exec('DELETE FROM ujian_files WHERE id = ?', file.id)
  return unused
}
export function giveBack(sql: SqlStorage, files: SweptFile[]) {
  for (const f of files) sql.exec('INSERT OR IGNORE INTO ujian_files (id, key, kind, type, size, name, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', f.id, f.key, f.kind, f.type, f.size, f.name, f.owner_id, f.created_at)
}
