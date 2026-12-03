import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAiPrice } from '@/features/feedback/contract'
import { bad, invalid } from '@/features/feedback/http'

/** `{ model, inputPerM, outputPerM }`: a model's price in US dollars per million tokens, replacing an earlier one. */
export const PUT: Handler<Env> = async (c) => {
  const parsed = parseAiPrice(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  return c.json(await database(c.env).feedbackSetAiPrice(parsed.input))
}

/** `?model=`: the model counts no cost again. */
export const DELETE: Handler<Env> = async (c) => {
  const model = c.req.query('model')?.trim()
  if (!model) return bad(c, 'Nama model wajib diisi.')
  return await database(c.env).feedbackDeleteAiPrice(model) ? c.json({ deleted: true }) : c.json({ error: 'Harga model tidak ditemukan.' }, 404)
}
