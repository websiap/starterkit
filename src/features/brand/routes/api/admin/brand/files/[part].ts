import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isLogoKind } from '@/features/brand/contract'
import { t } from '@/locale'

/** Removes `logo`, `logo-dark`, or `icon` (all its sizes). */
export const DELETE: Handler<Env> = async (c) => {
  const part = c.req.param('part')
  if (part !== 'icon' && !isLogoKind(part)) return c.json({ error: t('Berkas tidak dikenal.') }, 404)
  await database(c.env).brandRemove(c.get('user').id, part)
  return c.json({ ok: true })
}
