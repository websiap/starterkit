import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The IP and WhatsApp allow/block lists (INVENTORY 16.1–16.2). Administrator only: a rule here decides who may give.
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsAccessRules(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

// Adds or replaces one entry: `{ kind: 'ip' | 'number', rule: 'block' | 'allow', value, note? }`.
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsSaveAccessRule(c.get('user').id, await c.req.json().catch(() => null))
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
