import type { RpcContext } from '@/server/plugin'
import type { LiveMessage } from './contract'

// Live updates (docs/mailbox/SPEC.md "Live updates"): a WebSocket per open tab, kept by the Durable Object. It carries
// no mail, only "something changed, fetch again", so a socket that outlives its session shows nothing.

const PATH = '/mailbox/live'

/** The URL the Worker's route asks the Durable Object for. */
export const LIVE_URL = `https://db${PATH}`

/** Every socket is tagged `mailbox`: the inbox is shared, so a change concerns everyone signed in. */
export function connect(ctx: RpcContext, request: Request): Response | null {
  if (new URL(request.url).pathname !== PATH) return null
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
  const pair = new WebSocketPair()
  ctx.state.acceptWebSocket(pair[1], ['mailbox'])
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/** Answers pings without waking the object. */
export const autoRespond = (ctx: RpcContext) => ctx.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))

/** Tells every open tab to fetch again. */
export function signal(ctx: RpcContext, message: LiveMessage) {
  for (const socket of ctx.state.getWebSockets('mailbox')) {
    try { socket.send(JSON.stringify(message)) } catch { /* a socket that is closing: its client reconnects */ }
  }
}

/**
 * The `afterWrite` hook. Opening an email signals only when it marked the email read (`marked_read`), so the other
 * tabs refresh once and the opening tab's refetch of the same email stays quiet (no loop).
 */
export function afterWrite(ctx: RpcContext, method: string, result: unknown) {
  if (!method.startsWith('mailbox') || method === 'mailboxResolveRecipient') return
  if (method === 'mailboxStoreEmail') return result === true ? signal(ctx, { type: 'mail' }) : undefined
  if (method === 'mailboxOpenEmail') return result && typeof result === 'object' && 'marked_read' in result && result.marked_read === true ? signal(ctx, { type: 'changed' }) : undefined
  // A refusal ('taken', 'forbidden', a missing record) changed nothing.
  if (result === null || result === false || typeof result === 'string') return
  signal(ctx, { type: 'changed' })
}
