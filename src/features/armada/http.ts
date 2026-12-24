import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { isFailure } from './contract'

/** The `:id` of the path, or null when it is not a positive whole number. */
export function idParam(c: Context<Env>): number | null {
  const id = c.req.param('id')
  return id && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}
export const badId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)

/** Answers what a `Db` method returned: a refusal with its status, or the value. */
export const respond = (c: Context<Env>, result: object, status: 200 | 201 = 200) =>
  isFailure(result) ? c.json({ error: result.error }, result.status) : c.json(result, status)
