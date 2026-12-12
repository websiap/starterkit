import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, reply } from '@/features/mizwala/http'

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return reply(c, id === null ? null : await database(c.env).mizwalaDeleteBookLine(id), 'Baris kas tidak ditemukan.')
}
