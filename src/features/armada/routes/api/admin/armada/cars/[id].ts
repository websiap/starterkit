import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { badId, idParam, respond } from '@/features/armada/http'
import { database } from '@/server/db'
import { save } from './index'

export const PUT: Handler<Env> = (c) => {
  const id = idParam(c)
  return id === null ? badId(c) : save(c, id)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? badId(c) : respond(c, await database(c.env).armadaDeleteCar(id))
}
