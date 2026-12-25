import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { refused, saveWebCipher } from '@/features/vaultkit/web-routes'

export const PUT = (c: Context<Env>) => saveWebCipher(c, c.req.param('id')!)

/** Deletes for good, and only from the trash. */
export async function DELETE(c: Context<Env>) {
  const result = await database(c.env).vaultkitWebDeleteCipher(c.get('user').id, c.req.param('id')!)
  return result === 'ok' ? c.json({ ok: true }) : refused(c, result)
}
