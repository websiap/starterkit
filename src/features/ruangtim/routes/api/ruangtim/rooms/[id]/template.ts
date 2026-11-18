import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { TEMPLATE_IDS, type TemplateId } from '../../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

/** `{ template }`: gives an empty board a template's lists. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ruang tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body || !TEMPLATE_IDS.includes(body.template as TemplateId)) return invalid(c, 'Template tidak valid.')
  return answer(c, await database(c.env).ruangtimApplyTemplate(userIdOf(c), id, body.template as TemplateId))
}
