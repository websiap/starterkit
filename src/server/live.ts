import type { LiveChanged, LiveInvoice } from '@/features/live/contract'
import { PING, PONG } from '@/features/live/contract'

// Live updates over hibernatable WebSockets. Each socket carries tags saying what it may hear:
// `user:<id>` (that user's merchants), `admin` (every merchant), or `invoice:<id>` (one public pay page).
// Triggers fill gb_live_events (migration gb_0005); flush() sends and deletes them after every write.

export const userTag = (id: number) => `user:${id}`
export const ADMIN_TAG = 'admin'
export const invoiceTag = (id: string) => `invoice:${id}`

const TAGS_HEADER = 'X-Live-Tags'

/** Built by a Worker route after it checked who may listen to what; the Durable Object trusts these tags. */
export function liveRequest(url: string, tags: string[]) {
  return new Request(url, { headers: { Upgrade: 'websocket', [TAGS_HEADER]: JSON.stringify(tags) } })
}

/** Pings are answered by the runtime, so an idle connection never wakes the Durable Object. */
export function enableAutoPong(ctx: DurableObjectState) {
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
}

export function accept(ctx: DurableObjectState, request: Request): Response {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 })
  const tags = JSON.parse(request.headers.get(TAGS_HEADER) ?? '[]') as string[]
  const { 0: client, 1: server } = new WebSocketPair()
  ctx.acceptWebSocket(server, tags)
  return new Response(null, { status: 101, webSocket: client })
}

function send(ctx: DurableObjectState, tag: string, message: LiveChanged | LiveInvoice) {
  const text = JSON.stringify(message)
  for (const socket of ctx.getWebSockets(tag)) {
    try { socket.send(text) } catch { /* closing; the client reconnects */ }
  }
}

type Event = { seq: number; kind: 'invoice' | 'callback' | 'gobiz'; merchant_id: string; invoice_id: string | null; status: string | null; user_id: number | null }

/** Sends the recorded changes to the sockets allowed to see them, then forgets them. Synchronous reads and writes. */
export function flush(ctx: DurableObjectState) {
  const sql = ctx.storage.sql
  const events = sql.exec<Event>(`SELECT e.seq, e.kind, e.merchant_id, e.invoice_id, e.status, m.user_id
    FROM gb_live_events e LEFT JOIN gb_merchants m ON m.id = e.merchant_id ORDER BY e.seq`).toArray()
  if (!events.length) return
  sql.exec('DELETE FROM gb_live_events WHERE seq <= ?', events.at(-1)!.seq)

  const all: LiveChanged['merchants'] = {}
  const byUser = new Map<number, LiveChanged['merchants']>()
  for (const event of events) {
    const add = (target: LiveChanged['merchants']) => {
      const kinds = target[event.merchant_id] ??= []
      if (!kinds.includes(event.kind)) kinds.push(event.kind)
    }
    add(all)
    if (event.user_id !== null) {
      if (!byUser.has(event.user_id)) byUser.set(event.user_id, {})
      add(byUser.get(event.user_id)!)
    }
    if (event.kind === 'invoice' && event.invoice_id && event.status) send(ctx, invoiceTag(event.invoice_id), { type: 'invoice', id: event.invoice_id, status: event.status })
  }
  for (const [user, merchants] of byUser) send(ctx, userTag(user), { type: 'changed', merchants })
  send(ctx, ADMIN_TAG, { type: 'changed', merchants: all })
}
