// What the API routes share: reading ids and bodies, and turning a rule's refusal into an answer.
import type { Context, Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { MESSAGES, isFail, positiveId } from './contract'
import { forgetVisitors } from './site/session'
import { verifyTurnstile } from './turnstile'

type Db = ReturnType<typeof database>
type Call = (db: Db, userId: number, id: number, body: Record<string, unknown>) => Promise<object>

/** Answers with `result`, or with a refusal's message and status. */
export function reply(c: Context<Env>, result: object, status: 200 | 201 = 200) {
  if (isFail(result)) return c.json({ error: result.error }, result.status)
  if (c.req.method !== 'GET') forgetVisitors()
  return c.json(result, status)
}

/** A route about one record: `id` comes from the path (404 when it is no number), the body is read for writes. */
export const onRecord = (run: Call, status: 200 | 201 = 200): Handler<Env> => async c => {
  const id = positiveId(c.req.param('id'))
  if (id === null) return c.json({ error: MESSAGES.missing }, 404)
  const body = c.req.method === 'GET' || c.req.method === 'DELETE' ? {} : await jsonInput(c)
  if (!body) return c.json({ error: 'Input tidak valid.' }, 400)
  return reply(c, await run(database(c.env), c.get('user').id, id, body), status)
}

/** Whether a post may go on: accounts that are not approved pass Turnstile first, when its keys are set. */
export async function passesTurnstile(c: Context<Env>, token: unknown): Promise<boolean> {
  const check = await database(c.env).urunjawabTurnstile(c.get('user').id)
  return !check || await verifyTurnstile(check.secret, typeof token === 'string' ? token : '', c.req.header('CF-Connecting-IP') ?? '')
}
export const turnstileFailed = (c: Context<Env>) => c.json({ error: MESSAGES.turnstile }, 400)
