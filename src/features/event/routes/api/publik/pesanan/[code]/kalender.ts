import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { orderKey, orderMissing } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

const stamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '')
/** RFC 5545 text: backslash, semicolon, comma, and newlines escaped. */
const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** The order's date as an .ics file, for "Tambahkan ke kalender". */
export const GET: Handler<Env> = async (c) => {
  const { code, token } = orderKey(c)
  const order = await database(c.env).eventPublicOrder(code, token)
  if (!order || (order.status !== 'completed' && order.status !== 'awaiting_transfer')) return orderMissing(c)
  const url = new URL(c.req.url)
  const location = order.event.location_type === 'online' ? order.event.online_url : [order.event.venue_name, order.event.venue_address].filter(Boolean).join(', ')
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GelarEvent//ID', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${order.code}@${url.host}`, `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(order.date.starts_at)}`, `DTEND:${stamp(order.date.ends_at)}`,
    `SUMMARY:${escape(order.event.title + (order.date.label ? ` (${order.date.label})` : ''))}`,
    ...(location ? [`LOCATION:${escape(location)}`] : []),
    `DESCRIPTION:${escape(`Pesanan ${order.code}. Tiket: ${url.origin}/pesanan/${order.code}?t=${token}`)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ]
  return new Response(lines.join('\r\n') + '\r\n', { headers: {
    'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${order.code}.ics"`, 'Cache-Control': 'no-store',
  } })
}
