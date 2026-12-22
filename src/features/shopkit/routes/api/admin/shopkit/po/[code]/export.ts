import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { poAnswer, tableDownload } from '@/features/shopkit/http'
import { refuse } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** The recap as a file: `?format=csv|xlsx`. */
export const GET: Handler<Env> = async (c) => {
  const refused = await refuse(c, 'po.view')
  if (refused) return refused
  const code = c.req.param('code') ?? ''
  const result = await database(c.env).shopkitPoTable(code)
  return 'error' in result ? poAnswer(c, result) : tableDownload(c, result.table, `rekap-${code}`, 'Rekap PO')
}
