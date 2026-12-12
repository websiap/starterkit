import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { idParam, notFound } from '@/features/shopkit/http'
import { removeUnused } from '@/features/shopkit/media'
import { parseCourier } from '@/features/shopkit/shipping'
import { database } from '@/server/db'

/** The courier with each rate's region name. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const courier = id === null ? null : await database(c.env).shopkitGetCourier(id)
  return courier ? c.json(courier) : notFound(c, 'Kurir')
}

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return notFound(c, 'Kurir')
  const parsed = parseCourier(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveCourier(parsed.value, id)
  if (!result) return notFound(c, 'Kurir')
  if ('errors' in result) return c.json(result, 422)
  await removeUnused(c.env, result.unusedImages)
  return c.json(result.courier)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const result = id === null ? null : await database(c.env).shopkitDeleteCourier(id)
  if (!result) return notFound(c, 'Kurir')
  await removeUnused(c.env, result.unusedImages)
  return c.json({ ok: true })
}
