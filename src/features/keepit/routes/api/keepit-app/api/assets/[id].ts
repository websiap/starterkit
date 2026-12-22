import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { objectKey } from '../../../../../assets'
import { appCaller } from '../../../../../http'

/** The part of a file a `Range` header asks for; null for the whole file, false when there is no such part. */
function rangeOf(header: string | undefined, size: number): { offset: number; length: number } | null | false {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? []
  if (from === undefined || to === undefined || (!from && !to)) return null
  const offset = from ? Number(from) : Math.max(size - Number(to), 0)
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1
  return offset > end ? false : { offset, length: end - offset + 1 }
}

/** GET /api/assets/:id: the file, for its owner only. */
export const GET: Handler<Env> = async c => {
  const caller = await appCaller(c)
  if (!caller) return c.json({ error: 'Unauthorized' }, 401)
  const id = c.req.param('id')!
  const file = await database(c.env).keepitGetAsset(caller.user.id, id)
  if (!file) return c.json({ error: 'Asset not found' }, 404)
  const range = rangeOf(c.req.header('Range'), file.size)
  if (range === false) return c.body(null, 416, { 'Content-Range': `bytes */${file.size}` })
  const object = await c.env.FILES.get(objectKey(caller.user.id, id), range ? { range } : {})
  if (!object) return c.json({ error: 'Asset not found' }, 404)
  return c.body(object.body, range ? 206 : 200, {
    'Content-Type': file.contentType,
    'Content-Length': String(range ? range.length : file.size),
    'Accept-Ranges': 'bytes',
    ...(range ? { 'Content-Range': `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}` } : {}),
    // A file never changes under its id. It is somebody's upload: nothing in it may run.
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
  })
}
