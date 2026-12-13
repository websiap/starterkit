import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { idParam, invalidRequest, notFound } from '@/features/shopkit/http'
import { removeUnused } from '@/features/shopkit/media'
import { parsePage } from '@/features/shopkit/page'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const page = id === null ? null : await database(c.env).shopkitGetPage(id)
  return page ? c.json(page) : notFound(c, 'Halaman')
}

/** Saves the form. Images the save dropped and nothing else uses are deleted. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return notFound(c, 'Halaman')
  const parsed = parsePage(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSavePage(parsed.value, id)
  if (!result) return notFound(c, 'Halaman')
  if ('errors' in result) return c.json(result, 422)
  await removeUnused(c.env, result.unusedImages)
  return c.json(result.page)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const result = id === null ? null : await database(c.env).shopkitDeletePage(id)
  if (!result) return notFound(c, 'Halaman')
  await removeUnused(c.env, result.unusedImages)
  return c.json({ ok: true })
}
