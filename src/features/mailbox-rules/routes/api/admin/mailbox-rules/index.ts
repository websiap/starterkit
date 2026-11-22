import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { MAX_RULES, RULE_HINT, parseRule } from '@/features/mailbox-rules/contract'
import type { Refusal } from '@/features/mailbox-rules/server'

// Under /api/admin, so admins only.

export const refused = (c: Context<Env>, refusal: Refusal) => refusal === 'loop'
  ? c.json({ error: 'Alamat tujuan ada di domain email aplikasi ini: suratnya akan kembali ke sini terus-menerus. Pakai alamat di domain lain.' }, 400)
  : c.json({ error: `Paling banyak ${MAX_RULES} aturan.` }, 409)

/** The rules in order, with the mail domain (forwarding to it would loop). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mailboxRulesList())

export const POST: Handler<Env> = async (c) => {
  const input = parseRule(await jsonInput(c))
  if (!input) return c.json({ error: RULE_HINT }, 400)
  const rule = await database(c.env).mailboxRulesCreate(input)
  return typeof rule === 'string' ? refused(c, rule) : c.json(rule, 201)
}
