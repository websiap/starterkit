import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound, poAnswer } from '@/features/shopkit/http'
import { parsePo, PO_CODE } from '@/features/shopkit/po'
import { database } from '@/server/db'

const codeOf = (c: Context<Env>) => { const code = c.req.param('code') ?? ''; return PO_CODE.test(code) ? code : null }

export const GET: Handler<Env> = async (c) => {
  const code = codeOf(c)
  return code ? poAnswer(c, await database(c.env).shopkitGetPo(code)) : notFound(c, 'Periode PO')
}

export const PUT: Handler<Env> = async (c) => {
  const code = codeOf(c)
  if (!code) return notFound(c, 'Periode PO')
  const parsed = parsePo(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  return poAnswer(c, await database(c.env).shopkitSavePo(parsed.value, code))
}

/** Deletes a draft. */
export const DELETE: Handler<Env> = async (c) => {
  const code = codeOf(c)
  return code ? poAnswer(c, await database(c.env).shopkitDeletePo(code)) : notFound(c, 'Periode PO')
}
