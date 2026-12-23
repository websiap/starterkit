// The door of the REST API (`/api/v1`): every route there is made with `api`, which checks the key and its scope.

import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import type { ApiScope } from './contract-automation'
import { hashToken } from './crypto'

type Reply = { ok: true; data: unknown; status?: ContentfulStatusCode } | { ok: false; status: number; error: string }
type Caller = { userId: number; scopes: ApiScope[] }

export const badRequest = (error: string) => ({ ok: false as const, status: 400, error })

/** The answer of the Durable Object, as the API shows it. */
export const shown = <T>(result: { ok: true; data: T } | { ok: false; status: number; error: string }, view: (data: T) => unknown, status?: ContentfulStatusCode): Reply =>
  result.ok ? { ok: true, data: view(result.data), status } : result

/** A route for keys with `scope`; `run` gets the account the key acts as. */
export const api = (scope: ApiScope, run: (c: Context<Env>, db: ReturnType<typeof database>, caller: Caller) => Reply | Promise<Reply>): Handler<Env> =>
  async (c) => {
    const db = database(c.env)
    const key = /^Bearer\s+(\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1] ?? c.req.header('X-API-Key')
    const caller = key ? await db.alurkerjaCheckApiKey(await hashToken(key)) : null
    if (!caller) return c.json({ error: 'Kunci API tidak valid.' }, 401)
    if (caller.stale) c.executionCtx.waitUntil(db.alurkerjaTouchApiKey(caller.id))
    if (!caller.scopes.includes(scope)) return c.json({ error: 'Kunci API ini hanya boleh membaca.' }, 403)
    const reply = await run(c, db, caller)
    return reply.ok ? c.json(reply.data as object, reply.status ?? 200) : c.json({ error: reply.error }, reply.status as ContentfulStatusCode)
  }
