import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseShiftSet } from '@/features/shifts/contract'
import { database } from '@/server/db'

/** POST /api/admin/shifts/set `{ start_time, names, work_days }`: one shift per name, together covering 24 hours. */
export const POST: Handler<Env> = async (c) => {
  const shifts = parseShiftSet(await jsonInput(c))
  if (!shifts) return c.json({ error: 'Isi jam mulai (HH:MM), jumlah pembagian, nama setiap shift (maks. 100 karakter), dan minimal satu hari kerja.' }, 400)
  return c.json({ items: await database(c.env).absensiCreateShiftSet(shifts) }, 201)
}
