import { PING, PONG, type LiveKind, type LiveNotice } from './contract'
import { access } from './scope'

// Live updates over hibernatable WebSockets. A socket is tagged `outlet:<id>` and `user:<id>` after the Worker route
// checked access. Messages are invalidation notices only (see LiveNotice): they carry no data, so a socket can never
// leak anything the API would not. Triggers on bills, lines, and payments fill resto_live_events (migration
// resto_0007), so no mutation can forget to notify; flush() sends one grouped notice per outlet and forgets the events.

export const outletTag = (id: number) => `outlet:${id}`
export const userTag = (id: number) => `user:${id}`
export const screenTag = (id: number) => `screen:${id}`
const TAGS_HEADER = 'X-Live-Tags'
const ORDER: LiveKind[] = ['queue', 'bill', 'table']

/** Built by a Worker route after it checked who may listen; the Durable Object trusts these tags. */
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

/** May this user listen to this outlet? Any role of the outlet may. */
export const canListen = (sql: SqlStorage, userId: number, outletId: number) => access(sql, userId, { outletId }) !== null

/** Sends the recorded changes to the sockets of their outlets, then forgets them. Synchronous reads and writes. */
export function flush(ctx: DurableObjectState) {
  const sql = ctx.storage.sql
  const events = sql.exec<{ seq: number; outlet_id: number; kind: LiveKind }>('SELECT seq, outlet_id, kind FROM resto_live_events ORDER BY seq').toArray()
  if (!events.length) return
  sql.exec('DELETE FROM resto_live_events WHERE seq <= ?', events.at(-1)!.seq)
  const byOutlet = new Map<number, Set<LiveKind>>()
  for (const event of events) (byOutlet.get(event.outlet_id) ?? byOutlet.set(event.outlet_id, new Set()).get(event.outlet_id)!).add(event.kind)
  for (const [outletId, kinds] of byOutlet) {
    const text = JSON.stringify({ outletId, kinds: ORDER.filter(k => kinds.has(k)) } satisfies LiveNotice)
    for (const socket of ctx.getWebSockets(outletTag(outletId))) {
      try { socket.send(text) } catch { /* closing; the client reconnects */ }
    }
  }
}

/** Closes every socket of a user, for example after their membership was deactivated or their role changed. The client reconnects and is checked again. */
export function closeUser(ctx: DurableObjectState, userId: number) {
  for (const socket of ctx.getWebSockets(userTag(userId))) {
    try { socket.close(1008, 'Akses berubah') } catch { /* already closed */ }
  }
}

/** Closes every socket of a paired screen (when revoked or its stations changed). The screen reconnects and checks its state. */
export function closeScreen(ctx: DurableObjectState, screenId: number, code = 4001, reason = 'Layar berubah') {
  for (const socket of ctx.getWebSockets(screenTag(screenId))) {
    try { socket.close(code, reason) } catch { /* already closed */ }
  }
}

/** Sends a live invalidation notice directly to every socket of one outlet (used when customer display settings or active bill change). */
export function notifyOutlet(ctx: DurableObjectState, outletId: number, kinds: LiveKind[] = ['bill']) {
  const text = JSON.stringify({ outletId, kinds } satisfies LiveNotice)
  for (const socket of ctx.getWebSockets(outletTag(outletId))) {
    try { socket.send(text) } catch { /* closing; client reconnects */ }
  }
}
