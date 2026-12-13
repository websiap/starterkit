import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { parseWhatsappTemplate } from '@/features/shopkit/whatsapp'
import { database } from '@/server/db'

/** Template WhatsApp, in order. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListWhatsappTemplates())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseWhatsappTemplate(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveWhatsappTemplate(parsed.value, null))!
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
