import type { RpcContext } from '@/server/plugin'
import type { LiveMessage } from './contract'

// Live updates (docs/mailbox/SPEC.md "Live updates"): a WebSocket per open tab, kept by the Durable Object. It carries
// no mail, only "something changed, fetch again", so a socket that outlives its session shows nothing.

const PATH = '/mailbox/live'

/** The URL the Worker's route asks the Durable Object for; the caller's id and role come from the session, not the client. */
export const liveUrl = (userId: number, admin: boolean) => `https://db${PATH}?user=${userId}&admin=${admin ? 1 : 0}`

/** Sockets are tagged `mailbox`, `u:<user id>`, and `admin` for an admin's. */
export function connect(ctx: RpcContext, request: Request): Response | null {
  const url = new URL(request.url)
  if (url.pathname !== PATH) return null
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
  const user = Number(url.searchParams.get('user'))
  if (!Number.isSafeInteger(user) || user < 1) return new Response('Bad request', { status: 400 })
  const pair = new WebSocketPair()
  ctx.state.acceptWebSocket(pair[1], ['mailbox', `u:${user}`, ...(url.searchParams.get('admin') === '1' ? ['admin'] : [])])
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/** Answers pings without waking the object. */
export const autoRespond = (ctx: RpcContext) => ctx.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))

/** Tells the owner's sockets and the admins' (everyone's when the owner is unknown) to fetch again. */
export function signal(ctx: RpcContext, owner: number | null, message: LiveMessage) {
  const sockets = owner === null ? ctx.state.getWebSockets('mailbox') : new Set([...ctx.state.getWebSockets(`u:${owner}`), ...ctx.state.getWebSockets('admin')])
  for (const socket of sockets) {
    try { socket.send(JSON.stringify(message)) } catch { /* a socket that is closing: its client reconnects */ }
  }
}

/** Methods whose result names the account whose mail or aliases changed (`user_id`); StoreEmail returns the owner's id. */
const QUIET = new Set(['mailboxResolveRecipient', 'mailboxOpenEmail'])

/** The `afterWrite` hook. Opening an email is quiet: the tab that opened it refreshes itself, and a signal would loop. */
export function afterWrite(ctx: RpcContext, method: string, result: unknown) {
  if (!method.startsWith('mailbox') || QUIET.has(method)) return
  if (method === 'mailboxStoreEmail') return typeof result === 'number' ? signal(ctx, result, { type: 'mail' }) : undefined
  // A refusal ('taken', a missing record) changed nothing.
  if (result === null || result === false || typeof result === 'string') return
  const owner = result && typeof result === 'object' && 'user_id' in result && typeof result.user_id === 'number' ? result.user_id : null
  signal(ctx, owner, { type: 'changed' })
}
