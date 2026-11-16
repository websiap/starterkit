import type { Context, Handler } from 'hono'
import { jsonInput, sessionToken } from '@/features/auth/http'
import type { DomainResult } from '@/features/catatbareng/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export function respond<T>(c: Context<Env>, result: DomainResult<T>) {
  return result.ok ? c.json(result.data, result.status) : c.json({ error: result.error, code: result.code }, result.status)
}

export const GET: Handler<Env> = async (c) => {
  const query = new URL(c.req.url).searchParams
  return respond(c, await database(c.env).catatbarengListExpenses(sessionToken(c), { start: query.get('start') ?? undefined, end: query.get('end') ?? undefined, accountId: query.get('accountId') ?? undefined }))
}

export const POST: Handler<Env> = async (c) => respond(c, await database(c.env).catatbarengCreateExpense(sessionToken(c), await jsonInput(c)))
