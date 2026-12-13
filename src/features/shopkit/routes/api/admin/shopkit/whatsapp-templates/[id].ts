import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { parseWhatsappTemplate } from '@/features/shopkit/whatsapp'
import { database } from '@/server/db'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return notFound(c, 'Template')
  const parsed = parseWhatsappTemplate(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveWhatsappTemplate(parsed.value, id)
  if (!result) return notFound(c, 'Template')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const result = id ? await database(c.env).shopkitDeleteWhatsappTemplate(id) : null
  return result ? c.json(result) : notFound(c, 'Template')
}
