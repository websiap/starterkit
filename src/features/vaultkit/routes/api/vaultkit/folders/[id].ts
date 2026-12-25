import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { refused, saveWebFolder } from '@/features/vaultkit/web-routes'

export const PUT = (c: Context<Env>) => saveWebFolder(c, c.req.param('id')!)

/** Its items stay, without a folder. */
export async function DELETE(c: Context<Env>) {
  const result = await database(c.env).vaultkitWebDeleteFolder(c.get('user').id, c.req.param('id')!)
  return result === 'ok' ? c.json({ ok: true }) : refused(c, result)
}
