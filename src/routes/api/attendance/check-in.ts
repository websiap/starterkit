import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { parsePosition } from '@/features/attendance/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const position = parsePosition(await jsonInput(c))
  if (!position) return c.json({ error: 'Lokasi tidak valid. Izinkan akses lokasi lalu coba lagi.' }, 400)
  return respond(c, await database(c.env).checkIn(c.get('user').id, position), 201)
}
