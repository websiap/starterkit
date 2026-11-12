import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { UserError } from './sql'

/** Source-compatible result status: validation errors use HTTP 400 rather than a successful mutation. */
export function reply(c: Context<Env>, result: { ok: boolean; error?: string }) {
  return c.json(result, result.ok ? 200 : 400)
}

export function route(handler: Handler<Env>): Handler<Env> {
  return async (c, next) => {
    try { return await handler(c, next) } catch (error) {
      if (error instanceof UserError) return c.json({ ok: false, error: error.message }, 400)
      throw error
    }
  }
}

export async function input(c: Context<Env>): Promise<Record<string, unknown>> {
  let value: unknown
  try { value = await c.req.json() } catch { throw new UserError('JSON tidak valid.') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new UserError('Format data tidak valid.')
  return value as Record<string, unknown>
}
export { database }
