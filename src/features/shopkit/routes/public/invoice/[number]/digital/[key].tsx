import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { serveDigital } from '@/features/shopkit/media'
import { storeNotFound } from '@/features/shopkit/site/Document'

/** A digital product's file, for whoever holds a paid order's invoice link (`?s=` secret). */
export const GET: Handler<Env> = async (c) => {
  const number = c.req.param('number') ?? ''
  const file = await database(c.env).shopkitDigitalDownload(number, c.req.query('s') ?? '', c.req.param('key') ?? '')
  const response = file && await serveDigital(c, file.key, file.name)
  return response || storeNotFound(c, `/invoice/${number}`, 'File tidak tersedia', 'File ini hanya bisa diunduh dari halaman invoice pesanan yang sudah dibayar.')
}
