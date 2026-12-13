import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseBundle } from '@/features/shopkit/bundle'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { removeUnused } from '@/features/shopkit/media'
import { database } from '@/server/db'

const BUNDLE_CODE = /^B-[A-Za-z0-9]{5}$/
const codeOf = (c: Context<Env>) => { const code = c.req.param('code') ?? ''; return BUNDLE_CODE.test(code) ? code : null }

export const GET: Handler<Env> = async (c) => {
  const code = codeOf(c)
  const bundle = code ? await database(c.env).shopkitGetBundle(code) : null
  return bundle ? c.json(bundle) : notFound(c, 'Bundle')
}

/** Saves the whole form. An image the save dropped and nothing else uses is deleted. */
export const PUT: Handler<Env> = async (c) => {
  const code = codeOf(c)
  if (!code) return notFound(c, 'Bundle')
  const parsed = parseBundle(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveBundle(parsed.value, code)
  if (!result) return notFound(c, 'Bundle')
  if ('errors' in result) return c.json(result, 422)
  await removeUnused(c.env, result.unusedImages)
  return c.json(result.bundle)
}

export const DELETE: Handler<Env> = async (c) => {
  const code = codeOf(c)
  const result = code ? await database(c.env).shopkitDeleteBundle(code) : null
  if (!result) return notFound(c, 'Bundle')
  await removeUnused(c.env, result.unusedImages)
  return c.json({ ok: true })
}
