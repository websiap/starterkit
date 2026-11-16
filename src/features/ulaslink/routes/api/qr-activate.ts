import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { verifyQrCode } from '@/features/ulaslink/qr'
import type { CreateBusinessInput } from '@/features/ulaslink/contract'

export const POST: Handler<Env> = async c => {
  if (!c.env.QR_SECRET || c.env.QR_SECRET.length < 32) {
    return c.json({ error: 'Konfigurasi QR_SECRET tidak valid.' }, 503)
  }
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const code = typeof input.code === 'string' ? input.code.trim() : ''
  if (!code) return c.json({ error: 'Kode QR wajib diisi.' }, 400)
  const validId = await verifyQrCode(code, c.env.QR_SECRET)
  if (!validId) return c.json({ error: 'Kode QR tidak valid.' }, 400)

  const payload: CreateBusinessInput = {
    name: String(input.name ?? ''),
    googleReviewUrl: String(input.googleReviewUrl ?? ''),
    whatsappContact: String(input.whatsappContact ?? ''),
    qrCode: code,
    ratingThreshold: 4,
    gatingEnabled: false,
  }

  const result = await database(c.env).ulaslinkCreateBusiness(sessionToken(c), payload)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ redirectUrl: result.google_review_url }, 201)
}
