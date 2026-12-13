import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { dayOf, isCode, normalizeCode, RESERVED_CODES, type Zone } from '@/features/pintaslink/contract'
import { countable, visitOf } from '@/features/pintaslink/visit'
import { PublicLayout } from '@/public/layout'
import { database } from '@/server/db'

/** Counts the visit after the answer is sent. Nothing that goes wrong here may reach the visitor. */
async function record(c: Context<Env>, linkId: number) {
  try {
    if (!countable(c.req.method, c.req.raw.headers)) return
    const zone = (c.get('publicSettings')?.['pintaslink.timezone'] ?? 'Asia/Jakarta') as Zone
    await database(c.env).pintaslinkRecordVisit(linkId, await visitOf(c.req.raw, c.env.AUTH_PEPPER, linkId, dayOf(Date.now(), zone)))
  } catch (error) { console.error('pintaslink: visit not recorded', error) }
}

/**
 * `/:code`. Plugin routes are registered before the starter's /login, /app and /admin, so anything that is not a link
 * must go on with `next()`: without it those pages disappear.
 */
export const GET: Handler<Env> = async (c, next) => {
  const code = normalizeCode(c.req.param('code') ?? '')
  if (!isCode(code) || RESERVED_CODES.has(code)) return next()
  const link = await database(c.env).pintaslinkResolve(code)
  if (!link) return next()
  c.header('Cache-Control', 'no-store')
  if (link === 'gone') {
    c.status(410)
    return c.render(
      <PublicLayout>
        <main class="hero">
          <p class="eyebrow">410</p>
          <h1>Link ini tidak aktif</h1>
          <p>Pemiliknya sudah menonaktifkan atau menghapus link ini.</p>
        </main>
      </PublicLayout>
    )
  }
  c.executionCtx.waitUntil(record(c, link.id))
  // Never 301 or 308: browsers keep those, losing later visits and ignoring a changed destination.
  return c.redirect(link.destination, 302)
}
