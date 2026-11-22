import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { RULE_HINT, isId, parseRule } from '@/features/mailbox-rules/contract'
import { refused } from '../index'

export const missingRule = (c: Context<Env>) => c.json({ error: 'Aturan tidak ditemukan.' }, 404)

/** Replaces the rule's condition and action (the form sends the whole rule); its place and hit count stay. */
export const PUT: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!isId(id)) return missingRule(c)
  const input = parseRule(await jsonInput(c))
  if (!input) return c.json({ error: RULE_HINT }, 400)
  const rule = await database(c.env).mailboxRulesUpdate(id, input)
  if (rule === null) return missingRule(c)
  return typeof rule === 'string' ? refused(c, rule) : c.json(rule)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!isId(id) || !(await database(c.env).mailboxRulesDelete(id))) return missingRule(c)
  return c.json({ ok: true })
}
