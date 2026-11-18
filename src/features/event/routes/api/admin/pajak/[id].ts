import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTaxFee } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const missing = { error: 'Pajak atau biaya tidak ditemukan.' }

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseTaxFee(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const saved = await database(c.env).eventSaveTaxFee(input, id)
  return saved ? c.json(saved) : c.json(missing, 404)
}

/** Removes the rule from every ticket; orders already placed keep what they were charged. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return await database(c.env).eventDeleteTaxFee(id) ? c.json({ deleted: true }) : c.json(missing, 404)
}
