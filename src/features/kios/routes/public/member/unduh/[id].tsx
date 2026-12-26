import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { buyerHash, download, idOf } from '@/features/kios/http'

/** A digital product's uploaded file: only for a buyer session whose email has a paid order with that product (SPEC 11, TC-19). */
export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  return download(c, id === null ? null : await database(c.env).kiosBuyerFile(await buyerHash(c), id))
}
