// Realtime WebSocket fan-out for SapaBot Live Inbox (runs inside Durable Object `Db`).
// Adapted from usecase/feedback's live.ts: sockets only receive lightweight change events, never contents.
import { sessionUser } from '@/features/auth/server'

export const SOCKET_TAG = 'sapabot'
export const LIVE_PATH = '/api/sapabot/live'
export const SESSION_HASH_HEADER = 'x-sapabot-session-hash'

export type LiveEvent = { t: 'ready' } | { t: 'changed'; method: string; at: number }

type Attachment = { hash: string; userId: number }

const NOTIFY_METHODS = new Set([
  'sapabotGetOrCreateConv',
  'sapabotSetConvPaused',
  'sapabotAppendMessage',
  'sapabotReceive',
  'sapabotNoAnswer',
  'sapabotSetSendError',
  'sapabotFinishCampaignSend',
  'sapabotFinishFollowup',
  'sapabotStartTurn',
  'sapabotFinishTurn',
  'sapabotCreateLead',
  'sapabotUpdateLeadStatus',
  'sapabotDeleteLead',
  'sapabotCreateTicket',
  'sapabotResolveTicket',
])

function send(socket: WebSocket, event: LiveEvent) {
  try {
    socket.send(JSON.stringify(event))
  } catch {
    // socket closed meanwhile
  }
}

export function connectStaff(state: DurableObjectState, sql: SqlStorage, hash: string | null): Response {
  const user = sessionUser(sql, hash)
  if (!user || !hash || user.must_change_password) {
    return Response.json({ error: 'Silakan login.' }, { status: 401 })
  }
  const pair = new WebSocketPair()
  pair[1].serializeAttachment({ hash, userId: user.id } satisfies Attachment)
  state.acceptWebSocket(pair[1], [SOCKET_TAG])
  send(pair[1], { t: 'ready' })
  return new Response(null, { status: 101, webSocket: pair[0] })
}

export function receiveStaff(sql: SqlStorage, socket: WebSocket) {
  const attachment = socket.deserializeAttachment() as Attachment | null
  if (!attachment || sessionUser(sql, attachment.hash)?.id !== attachment.userId) {
    socket.close(4001, 'Sesi berakhir')
  }
}

export function broadcastAfterWrite(state: DurableObjectState, method: string) {
  if (NOTIFY_METHODS.has(method)) broadcast(state, method)
}

/** For a write that only sometimes changes what staff see: each refresh of their pages reads the database. */
export function broadcast(state: DurableObjectState, method: string) {
  const sockets = state.getWebSockets(SOCKET_TAG).filter(s => s.readyState === WebSocket.OPEN)
  if (sockets.length === 0) return
  const event: LiveEvent = { t: 'changed', method, at: Date.now() }
  for (const s of sockets) send(s, event)
}
