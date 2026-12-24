// What the database gives for AI help (SPEC 13): the provider an admin chose, and the texts that may be sent. The call itself
// is made in the Worker (ai-ask.ts), so no write waits for it.
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import { NO_STAFF, staff } from './access'
import { ownBank } from './banks'
import { LIMITS, conflict, invalid, isError, missing, type AppError, type Answers } from './contract'
import { ownExam, paperOf } from './exams'

export type AiConfig = { provider: string; url: string; model: string; key: string }
/** Points, texts, and nobody's name, number, or group. */
export type EssayTask = { question: string; passage: string | null; rubric: string; max: number; answers: { attempt: number; text: string }[] }
const OFF = conflict('Bantuan AI belum aktif. Admin bisa mengisinya di Pengaturan.')

async function configOf({ sql, storage, env }: RpcContext): Promise<AiConfig | null> {
  if (!getSetting(sql, 'ujian.aiOn')) return null
  const provider = getSetting(sql, 'ujian.aiProvider'), url = getSetting(sql, 'ujian.aiUrl'), model = getSetting(sql, 'ujian.aiModel')
  if (!model || (provider === 'other' && !url)) return null
  const key = await getSecret(storage, env, 'ujian.aiKey').catch(() => null)
  return key ? { provider, url, model, key } : null
}

/** Whether the pages show their AI buttons. */
export const aiOn = async (ctx: RpcContext, userId: number): Promise<{ on: boolean } | AppError> => staff(ctx.sql, userId) ? { on: await configOf(ctx) !== null } : NO_STAFF

export async function aiForBank(ctx: RpcContext, userId: number, bankId: number): Promise<{ config: AiConfig } | AppError> {
  const bank = ownBank(ctx.sql, userId, bankId)
  if (isError(bank)) return bank
  const config = await configOf(ctx)
  return config ? { config } : OFF
}

export async function aiForEssays(ctx: RpcContext, userId: number, examId: number, questionId: number, input: unknown): Promise<{ config: AiConfig; task: EssayTask } | AppError> {
  const { sql } = ctx, own = ownExam(sql, userId, examId), ids = Array.isArray(input) ? [...new Set(input.filter(id => Number.isSafeInteger(id)))] : []
  if (isError(own)) return own
  const source = own.exam.status === 'draft' ? null : paperOf(sql, examId), question = source?.byId.get(String(questionId))
  if (!source || question?.type !== 'essay') return missing('Soal')
  if (!ids.length || ids.length > LIMITS.aiAnswers) return invalid(`Pilih 1 sampai ${LIMITS.aiAnswers} jawaban.`)
  const answers = sql.exec<{ id: number; answers: string }>("SELECT id, answers FROM ujian_attempts WHERE exam_id = ? AND status = 'submitted' AND id IN (SELECT value FROM json_each(?))", examId, JSON.stringify(ids)).toArray()
    .flatMap(row => { const text = (JSON.parse(row.answers) as Answers)[questionId]; return typeof text === 'string' ? [{ attempt: row.id, text }] : [] })
  if (answers.length < ids.length) return missing('Jawaban')
  const config = await configOf(ctx)
  return config ? { config, task: { question: question.body, passage: source.passages.find(passage => passage.id === question.passage_id)?.body ?? null, rubric: question.content.rubric, max: question.points, answers } } : OFF
}
