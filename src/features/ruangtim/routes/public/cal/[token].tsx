import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { icsCalendar } from '../../../ics'
import { tokenHash } from '../../../tokens'

// The private calendar feed (/cal/<token>.ics) for Google or Apple Calendar: no session, the unguessable token is the
// key. An unknown or rotated token answers 404.
export const GET: Handler<Env> = async c => {
  const hash = await tokenHash(c.req.param('token')?.replace(/\.ics$/, ''))
  const feed = hash ? await database(c.env).ruangtimCalendarFeed(hash, new URL(c.req.url).origin) : null
  if (!feed) return c.text('Tautan kalender tidak ditemukan.', 404)
  return new Response(icsCalendar(feed.name, feed.events, feed.timeZone), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' },
  })
}
