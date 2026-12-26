import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { buyerHash, download, idOf } from '@/features/kios/http'

/** An add-on's uploaded file: only for a buyer session whose email has a paid order with that add-on (SPEC 18, TC-34). */
export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  return download(c, id === null ? null : await database(c.env).kiosBuyerAddonFile(await buyerHash(c), id))
}
