import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { database } from '@/server/db'
import { save } from './index'

export const PUT: Handler<Env> = (c) => {
  const id = idParam(c)
  return id === null ? invalidId(c) : save(c, id)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? invalidId(c) : respond(c, await database(c.env).absensiDeleteLocation(id))
}
