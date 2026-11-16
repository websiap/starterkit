import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { parseEnrollment } from '@/features/face/contract'
import { database } from '@/server/db'

/** POST /api/face: the employee registers their own face (once). The body is `{ descriptor: number[128] }`, computed in the browser. */
export const POST: Handler<Env> = async (c) => {
  const descriptor = parseEnrollment(await jsonInput(c))
  if (!descriptor) return c.json({ error: 'Data wajah tidak valid. Ulangi pendaftaran wajah.' }, 400)
  return respond(c, await database(c.env).absensiEnrollFace(c.get('user').id, descriptor), 201)
}
