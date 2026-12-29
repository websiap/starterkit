import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { FILE_NAMES } from '@/features/brand/contract'

/**
 * A stored logo or icon. Pages link it with its version (`?v=`), which changes with the bytes, so it may be cached
 * for a year. `nosniff`: the type comes from the stored row, checked on upload; never an SVG.
 */
export const publicSettings = false
export const GET: Handler<Env> = async (c) => {
  const name = c.req.param('file')!
  const file = FILE_NAMES.includes(name) ? await database(c.env).brandFile(name) : null
  if (!file) return c.notFound()
  return new Response(file.bytes, {
    headers: {
      'Content-Type': file.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
