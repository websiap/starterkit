import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isFailure, parseCar } from '@/features/armada/contract'
import { respond } from '@/features/armada/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).armadaListCars(new URL(c.req.url).search))

/** Shared by POST (add) and PUT /api/admin/armada/cars/:id (change). */
export async function save(c: Context<Env>, id?: number) {
  const input = parseCar(await jsonInput(c))
  return respond(c, isFailure(input) ? input : await database(c.env).armadaSaveCar(input, id), id === undefined ? 201 : 200)
}

export const POST: Handler<Env> = (c) => save(c)
