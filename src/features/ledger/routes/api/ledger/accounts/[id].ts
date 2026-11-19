import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAccountUpdate } from '@/features/ledger/contract'
import { idParam, invalidId, reply } from '@/features/ledger/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const account = await database(c.env).ledgerAccount(id)
  return account ? c.json(account) : c.json({ error: 'Akun tidak ditemukan.' }, 404)
}

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseAccountUpdate(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).ledgerUpdateAccount(id, input))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).ledgerDeleteAccount(id))
}
