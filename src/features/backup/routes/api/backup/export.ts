import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { t } from '@/locale'

// One full backup for the holder of the Worker's BACKUP_EXPORT_CODE (otherwise 404), opened by the browser itself (a
// link click) so the dump streams straight to disk. Public: the code stands in for an admin session.
export const access = 'public'

export const GET: Handler<Env> = async c => {
  if (!c.env.BACKUP_EXPORT_CODE) return c.json({ error: t('Tidak ditemukan.') }, 404)
  const result = await database(c.env).startBackupExport(c.req.query('code') ?? null)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode, { 'Cache-Control': 'no-store' })
  return new Response(result.stream, {
    headers: {
      'Content-Type': 'application/sql; charset=utf-8',
      'Content-Disposition': `attachment; filename="${result.fileName}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
