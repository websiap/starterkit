// Live updates (docs/feedback/SPEC.md, "Realtime"), the `usecase/ruangtim` approach. Staff: one WebSocket per tab,
// tagged `feedback` and `staff`, checked against the session. Widget: one WebSocket while the panel is open, tagged
// `feedback` and `v:<visitorId>`, opened with a short ticket. Sockets only receive change events (ids and `seq`), never
// contents: pages refetch through the API. Writes record what they changed with `changed`; `afterWrite` sends it. The
// socket handlers never write. Runs inside the Durable Object.
import { sessionUser } from '@/features/auth/server'

export const SOCKET_TAG = 'feedback'
/** The paths the Worker's live routes forward upgrades to (`Db.fetch`). */
export const STAFF_PATH = '/api/feedback/live'
export const VISITOR_PATH = '/feedback/visitor-live'
const STAFF_TAG = 'staff'
const visitorTag = (visitorId: number) => `v:${visitorId}`

/** What a socket receives. Staff: a conversation changed (and the Inbox counts with it). Visitor: their conversation. */
export type LiveEvent =
  | { t: 'conversation'; id: number; productId: number; seq: number }
  | { t: 'ready' }

type Attachment = { kind: 'staff'; hash: string; userId: number } | { kind: 'visitor'; visitorId: number }

// Conversations changed by the write that is running, per database (tests run several objects in one isolate).
const pending = new WeakMap<SqlStorage, Set<number>>()

/** Records that a conversation changed; sent after the write method returns. Call inside the write. */
export function changed(sql: SqlStorage, conversationId: number) {
  const set = pending.get(sql)
  if (set) set.add(conversationId)
  else pending.set(sql, new Set([conversationId]))
}

const openSockets = (state: DurableObjectState, tag: string) => state.getWebSockets(tag).filter(socket => socket.readyState === WebSocket.OPEN)

function send(socket: WebSocket, event: LiveEvent) {
  try { socket.send(JSON.stringify(event)) } catch { /* closed meanwhile */ }
}

function accept(state: DurableObjectState, attachment: Attachment, tags: string[]): Response {
  const pair = new WebSocketPair()
  pair[1].serializeAttachment(attachment)
  state.acceptWebSocket(pair[1], [SOCKET_TAG, ...tags])
  send(pair[1], { t: 'ready' })
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/** A staff socket for the session `hash`; 401 when the session cannot use the app. */
export function connectStaff(state: DurableObjectState, sql: SqlStorage, hash: string | null): Response {
  const user = sessionUser(sql, hash)
  if (!user || !hash || user.must_change_password) return Response.json({ error: 'Silakan login.' }, { status: 401 })
  return accept(state, { kind: 'staff', hash, userId: user.id }, [STAFF_TAG])
}

/** A widget socket for a visitor the Worker verified with a ticket; 404 when the visitor is gone. */
export function connectVisitor(state: DurableObjectState, sql: SqlStorage, productId: number, visitorId: number): Response {
  if (!sql.exec('SELECT 1 FROM fb_visitors WHERE id = ? AND product_id = ?', visitorId, productId).toArray().length) {
    return Response.json({ error: 'Pengunjung tidak ditemukan.' }, { status: 404 })
  }
  return accept(state, { kind: 'visitor', visitorId }, [visitorTag(visitorId)])
}

/** A message from a page (only pings, answered by the runtime): a staff socket re-checks its session. */
export function receive(sql: SqlStorage, socket: WebSocket) {
  const attachment = socket.deserializeAttachment() as Attachment | null
  if (attachment?.kind === 'staff' && sessionUser(sql, attachment.hash)?.id !== attachment.userId) socket.close(4001, 'Sesi berakhir')
}

/**
 * Sends the recorded changes: every staff socket hears of every conversation (all staff work on all products), a
 * visitor's sockets of their own. `checkSessions` (after another plugin's write: sign out, a deleted or deactivated
 * account) closes staff sockets whose session ended.
 */
export function flush(state: DurableObjectState, sql: SqlStorage, checkSessions: boolean) {
  const ids = [...(pending.get(sql) ?? [])]
  pending.delete(sql)
  if (!ids.length && !checkSessions) return
  const staff = openSockets(state, STAFF_TAG)
  if (checkSessions) {
    const sessions = new Map<string, number | null>()
    for (const socket of staff) {
      const attachment = socket.deserializeAttachment() as Attachment | null
      if (attachment?.kind !== 'staff') continue
      if (!sessions.has(attachment.hash)) sessions.set(attachment.hash, sessionUser(sql, attachment.hash)?.id ?? null)
      if (sessions.get(attachment.hash) !== attachment.userId) socket.close(4001, 'Sesi berakhir')
    }
  }
  if (!ids.length) return
  const rows = sql.exec<{ id: number; product_id: number; visitor_id: number; last_seq: number }>(
    `SELECT id, product_id, visitor_id, last_seq FROM fb_conversations WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).toArray()
  for (const row of rows) {
    const event: LiveEvent = { t: 'conversation', id: row.id, productId: row.product_id, seq: row.last_seq }
    for (const socket of openSockets(state, STAFF_TAG)) send(socket, event)
    for (const socket of openSockets(state, visitorTag(row.visitor_id))) send(socket, event)
  }
}

/** Closes a visitor's sockets (their data was deleted, or they signed out). */
export function closeVisitor(state: DurableObjectState, visitorId: number) {
  for (const socket of openSockets(state, visitorTag(visitorId))) socket.close(4001, 'Sesi berakhir')
}
