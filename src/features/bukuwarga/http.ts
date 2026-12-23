import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isError, parseId } from './contract'
import { forgetKeptLink } from './resident-http'

// Server-only helpers for the thin routes under routes/.

type Db = ReturnType<typeof database>
export type Call = { c: Context<Env>; db: Db; user: number; input: Record<string, unknown>; search: string; param: (name: string) => string; id: number }

/** `{ error, status }` becomes a JSON error; anything else is sent with status `ok`. */
export const reply = (c: Context<Env>, result: unknown, ok: 200 | 201 = 200) =>
  isError(result) ? c.json(result.errors ? { error: result.error, errors: result.errors } : { error: result.error }, result.status as ContentfulStatusCode) : c.json(result as object, ok)

/** A route that calls one RPC method. Reads the JSON body of a write, and answers 400 for a malformed `:id`. */
export const route = (run: (call: Call) => unknown, ok: 200 | 201 = 200): Handler<Env> => async (c) => {
  const typed = c.req.param('id'), id = typed === undefined ? 0 : parseId(typed)
  if (id === null) return c.json({ error: 'ID tidak valid.' }, 400)
  let input: Record<string, unknown> = {}
  if (c.req.method !== 'GET' && c.req.method !== 'DELETE') {
    const body = await jsonInput(c)
    if (!body) return c.json({ error: 'Isi permintaan tidak valid.' }, 400)
    input = body
  }
  const result = await run({ c, db: database(c.env), user: c.get('user')?.id ?? 0, input, search: new URL(c.req.url).search, param: name => c.req.param(name) ?? '', id })
  if (c.req.method !== 'GET') forgetKeptLink()
  return reply(c, result, ok)
}

/** The signed-in user of a page outside the SPA (a print page), or 0. The RPC method then decides what they may see. */
export const officerId = async (c: Context<Env>) => {
  const token = sessionToken(c)
  const user = token ? (await database(c.env).authStatus(token)).user : null
  // Like /api and /app: nothing opens before the temporary password is changed.
  return user && !user.must_change_password ? user.id : 0
}
