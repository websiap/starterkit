import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseLabel } from '@/features/mailbox/contract'
import { badRequest, caller } from '@/features/mailbox/http'

export const LABEL_RULE = 'Nama label 1-40 karakter, warna seperti #2563eb.'

/** The caller's own labels, an admin's included: labels stay per account. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mailboxListLabels(caller(c)))

export const POST: Handler<Env> = async (c) => {
  const input = parseLabel(await jsonInput(c), false)
  if (!input) return badRequest(c, LABEL_RULE)
  const label = await database(c.env).mailboxCreateLabel(caller(c), input)
  return label === 'taken' ? c.json({ error: 'Label itu sudah ada.' }, 409) : c.json(label, 201)
}
