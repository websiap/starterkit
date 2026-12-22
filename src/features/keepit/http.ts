// What routes share: the Karakeep app as a caller (a Bearer API key instead of a session, for every route under the
// plugin's serverApi prefix), and sending a file.
import type { Context } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { objectKey } from './assets'

/** The account behind the request's API key and the key's id, or null without a valid one. */
export async function appCaller(c: Context<Env>) {
  const key = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
  const found = key ? await database(c.env).keepitKeyUser(key) : null
  // Not worth failing the request for: during a backup, say, the next one tries again.
  if (found?.stale) await database(c.env).keepitTouchKey(found.apiKeyId).catch(() => null)
  return found
}

/** The part of a file a `Range` header asks for; null for the whole file, false when there is no such part. */
function rangeOf(header: string | undefined, size: number): { offset: number; length: number } | null | false {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? []
  if (from === undefined || to === undefined || (!from && !to)) return null
  const offset = from ? Number(from) : Math.max(size - Number(to), 0)
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1
  return offset > end ? false : { offset, length: end - offset + 1 }
}

/** A file the user may see (`:id`), whole or the part asked for; null when there is none. */
export async function sendAsset(c: Context<Env>, userId: number) {
  const id = c.req.param('id')!
  const file = await database(c.env).keepitGetAsset(userId, id)
  if (!file) return null
  const range = rangeOf(c.req.header('Range'), file.size)
  if (range === false) return c.body(null, 416, { 'Content-Range': `bytes */${file.size}` })
  const object = await c.env.FILES.get(objectKey(file.ownerId, id), range ? { range } : {})
  if (!object) return null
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
