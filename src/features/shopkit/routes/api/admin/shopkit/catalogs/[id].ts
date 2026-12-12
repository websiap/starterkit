import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCatalog } from '@/features/shopkit/catalog'
import { idParam, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** The catalog with the products it holds now. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const catalog = id === null ? null : await database(c.env).shopkitGetCatalog(id)
  return catalog ? c.json(catalog) : notFound(c, 'Katalog')
}

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return notFound(c, 'Katalog')
  const parsed = parseCatalog(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveCatalog(parsed.value, id)
  if (!result) return notFound(c, 'Katalog')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id !== null && await database(c.env).shopkitDeleteCatalog(id) ? c.json({ ok: true }) : notFound(c, 'Katalog')
}
