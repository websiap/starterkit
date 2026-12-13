import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey } from '@/features/auth/http'
import { imageUpload, removeUnused, storeImageFile } from '@/features/shopkit/media'
import { buyerAnswer, mailDeliverSoon } from '@/features/shopkit/http'
import { notifyBuyer } from '@/features/shopkit/notifications'
import { parsePaymentReport } from '@/features/shopkit/order'
import { database } from '@/server/db'

// Public: Konfirmasi Pembayaran from the invoice page. Multipart: the form's fields, the order's `secret`, and an
// optional proof image (`file`). The image is stored only for a link that can take a report.
export const access = 'public'
export const upload = imageUpload

export const POST: Handler<Env> = async (c) => {
  const number = c.req.param('number') ?? ''
  const form = await c.req.formData().catch(() => null)
  if (!form) return c.json({ error: 'Permintaan tidak valid.' }, 400)
  const fields = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string'))
  const secret = typeof fields.secret === 'string' ? fields.secret : ''
  const parsed = parsePaymentReport(fields)
  if ('errors' in parsed) return c.json(parsed, 422)
  const db = database(c.env)
  let proof: string | null = null
  const file = form.get('file')
  if (file instanceof File && file.size > 0 && await db.shopkitCanReportPayment(number, secret)) {
    const stored = await storeImageFile(c, file)
    if ('error' in stored) return stored.error
    proof = stored.key
  }
  const result = await db.shopkitReportPayment(number, secret, parsed.value, proof, clientKey(c), notifyBuyer(new URL(c.req.url).origin))
  if (!('ok' in result) && proof) await removeUnused(c.env, [proof])
  if ('ok' in result) mailDeliverSoon(c)
  return buyerAnswer(c, result)
}
