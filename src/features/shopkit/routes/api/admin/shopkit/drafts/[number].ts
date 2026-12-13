import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { DRAFT_NUMBER, parseDraft } from '@/features/shopkit/draft'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

const numberOf = (n: string | undefined) => (n && DRAFT_NUMBER.test(n) ? n : null)

export const GET: Handler<Env> = async (c) => {
  const number = numberOf(c.req.param('number'))
  const draft = number ? await database(c.env).shopkitGetDraft(number) : null
  return draft ? c.json(draft) : notFound(c, 'Draft')
}

export const PUT: Handler<Env> = async (c) => {
  const number = numberOf(c.req.param('number'))
  if (!number) return notFound(c, 'Draft')
  const parsed = parseDraft(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveDraft(c.get('user').id, parsed.value, number)
  if (!result) return notFound(c, 'Draft')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const number = numberOf(c.req.param('number'))
  const result = number ? await database(c.env).shopkitDeleteDraft(number) : null
  return result ? c.json(result) : notFound(c, 'Draft')
}
