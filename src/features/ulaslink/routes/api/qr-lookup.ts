import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'

export const GET: Handler<Env> = async c => {
  if (!c.env.QR_SECRET || c.env.QR_SECRET.length < 32) {
    return c.json({ error: 'Konfigurasi QR_SECRET tidak valid.' }, 503)
  }
  const code = c.req.query('code') ?? ''
  if (!code.trim()) return c.json({ error: 'Kode QR wajib diisi.' }, 400)
  const result = await database(c.env).ulaslinkLookupQrCode(sessionToken(c), code)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result)
}
