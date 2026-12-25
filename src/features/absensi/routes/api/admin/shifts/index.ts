import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { parseShift } from '@/features/shifts/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).absensiListShifts(new URL(c.req.url).search))

/** Shared by POST (create) and PUT /api/admin/shifts/:id (update). */
export async function save(c: Context<Env>, id?: number) {
  const input = parseShift(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi nama shift (maks. 100 karakter) dan jam masuk serta pulang yang berbeda (HH:MM), dan pilih minimal satu hari kerja.' }, 400)
  return respond(c, await database(c.env).absensiSaveShift(input, id), id === undefined ? 201 : 200)
}

export const POST: Handler<Env> = (c) => save(c)
