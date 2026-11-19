import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const writeOff = c.req.param('writeOffId')
  if (id === null || !writeOff || !/^[1-9]\d{0,15}$/.test(writeOff)) return invalidId(c)
  return reply(c, await database(c.env).salesDeleteWriteOff(id, Number(writeOff)))
}
