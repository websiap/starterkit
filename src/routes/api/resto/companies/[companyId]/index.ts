import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

export const GET: Handler<Env> = async c => {
  const p = ids(c, 'companyId')
  return p ? reply(c, await database(c.env).restoCompany(c.get('user').id, p.companyId)) : badId(c)
}

export const PUT: Handler<Env> = async c => {
  const p = ids(c, 'companyId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoRenameCompany(c.get('user').id, p.companyId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
