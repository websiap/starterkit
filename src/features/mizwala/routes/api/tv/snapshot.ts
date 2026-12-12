import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { keepScreenCookie, screenHash, screenSecret } from '@/features/mizwala/screen-cookie'

export const access = 'public'

const header = (value: string | undefined, max: number) => value && value.length <= max ? value : null

/**
 * The screen's content. `If-None-Match` with the current version answers 304. The TV reports what it shows in
 * `X-Mizwala-Applied` (a version), `X-Mizwala-Storage` (free bytes), and `X-Mizwala-App` (its build).
 */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const storage = Number(c.req.header('X-Mizwala-Storage'))
  const result = await database(c.env).mizwalaScreenSnapshot(await screenHash(c), {
    applied: header(c.req.header('X-Mizwala-Applied'), 80),
    storageFree: Number.isSafeInteger(storage) && storage >= 0 ? storage : null,
    appVersion: header(c.req.header('X-Mizwala-App'), 40),
  })
  if ('error' in result) return c.json({ error: result.error }, result.status)
  keepScreenCookie(c, screenSecret(c)!)
  c.header('ETag', result.etag)
  if (c.req.header('If-None-Match') === result.etag) return c.body(null, 304)
  return c.body(result.body, 200, { 'Content-Type': 'application/json; charset=utf-8' })
}
