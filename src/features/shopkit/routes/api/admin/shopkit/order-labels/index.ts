import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseLabelSet } from '@/features/shopkit/label'
import { database } from '@/server/db'

/** Order Custom Labels: every set with its statuses. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListLabelSets())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseLabelSet(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveLabelSet(parsed.value)
  return result && 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
