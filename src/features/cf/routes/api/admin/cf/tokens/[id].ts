import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseTokenInput } from '@/features/cf/contract'
import { checkToken } from '@/features/cf/tokens'
import { database } from '@/server/db'

const tokenId = (c: Context<Env>) => {
  const id = c.req.param('id')
  return id && /^[1-9]\d{0,9}$/.test(id) ? Number(id) : null
}

/** Replaces the token's value; the label stays. */
export const PUT: Handler<Env> = async (c) => {
  const id = tokenId(c)
  if (id === null) return c.json({ error: 'ID tidak valid.' }, 400)
  const input = parseTokenInput(await jsonInput(c), false)
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const checked = await checkToken(c.env, input.token)
  if (!checked.ok) return c.json({ error: checked.error }, checked.status)
  const result = await database(c.env).cfReplaceToken(id, checked)
  return result.ok ? c.json({ token: result.token, skipped: result.skipped }) : c.json({ error: result.error }, result.status)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = tokenId(c)
  if (id === null) return c.json({ error: 'ID tidak valid.' }, 400)
  return await database(c.env).cfDeleteToken(id) ? c.json({ deleted: true }) : c.json({ error: 'Token tidak ditemukan.' }, 404)
}
