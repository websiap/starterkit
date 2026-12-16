import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { t } from '@/locale'

export const DELETE: Handler<Env> = async c => {
  const id = c.req.param('id')
  if (!id || !/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) return c.json({ error: t('ID tidak valid.') }, 400)
  return await database(c.env).mcpRevokeConnection(c.get('user').id, Number(id)) ? c.json({ revoked: true }) : c.json({ error: t('Koneksi tidak ditemukan.') }, 404)
}
