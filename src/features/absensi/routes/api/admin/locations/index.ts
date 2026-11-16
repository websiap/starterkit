import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { parseLocation } from '@/features/locations/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).absensiListLocations(new URL(c.req.url).search))

/** Shared by POST (create) and PUT /api/admin/locations/:id (update). */
export async function save(c: Context<Env>, id?: number) {
  const input = parseLocation(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi nama lokasi, koordinat yang valid, dan radius 10–5000 meter.' }, 400)
  return respond(c, await database(c.env).absensiSaveLocation(input, id), id === undefined ? 201 : 200)
}

export const POST: Handler<Env> = (c) => save(c)
