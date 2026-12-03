import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { parseHello, type AgentHello } from './contract'
import { decodeFrame, FRAME, frameJson, PING, PONG } from './frames'

// One relay per server (`RELAY.getByName(String(serverId))`): it holds the agent's socket and, later, the terminals'
// sockets, and passes bytes between them. It keeps no data of its own and cannot read Db's tables: the Worker checks
// credentials before it forwards an upgrade here, and the relay reports status to Db through write RPC methods.
// Sockets use the Hibernation API; what the relay must remember about a socket lives in its attachment.

/** The tag of the agent's socket, and the role header of its forwarded upgrade. */
export const AGENT = 'agent'

/** Header the Worker sets on an upgrade it forwards, after checking who is connecting. */
export const RELAY_HEADERS = { serverId: 'X-Server-Id', role: 'X-Relay-Role' } as const

/** `ended`: no longer the server's agent (replaced, revoked, or already reported offline). */
type AgentAttachment = { serverId: number; hello: AgentHello | null; ended?: true }

/** Close codes the agent sees. 4000+: do not count as a network failure. */
export const CLOSE = { replaced: 4000, revoked: 4001, badFrame: 4002 } as const

export class ServerRelay extends DurableObject<Cloudflare.Env> {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    // Keep-alive pings are answered by the runtime and never wake the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
  }

  override async fetch(request: Request): Promise<Response> {
    const serverId = Number(request.headers.get(RELAY_HEADERS.serverId))
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' || !Number.isSafeInteger(serverId) || serverId < 1) {
      return new Response(null, { status: 400 })
    }
    if (request.headers.get(RELAY_HEADERS.role) === AGENT) return this.acceptAgent(serverId)
    return new Response(null, { status: 404 })
  }

  /** A new agent connection replaces the old one (an agent that reconnected before the old socket timed out). */
  private acceptAgent(serverId: number): Response {
    this.closeAgents(CLOSE.replaced, 'Diganti koneksi baru')
    const pair = new WebSocketPair()
    pair[1].serializeAttachment({ serverId, hello: null } satisfies AgentAttachment)
    this.ctx.acceptWebSocket(pair[1], [AGENT])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /** Closes every agent socket without reporting it offline (it was replaced, or the server is gone). */
  private closeAgents(code: number, reason: string) {
    for (const socket of this.ctx.getWebSockets(AGENT)) {
      const attachment = socket.deserializeAttachment() as AgentAttachment
      socket.serializeAttachment({ ...attachment, ended: true } satisfies AgentAttachment)
      try { socket.close(code, reason) } catch { /* already closed */ }
    }
  }

  /** Called by the Worker when the server is deleted or enrolled again: its agent may no longer stay connected. */
  disconnect() {
    this.closeAgents(CLOSE.revoked, 'Akses agent dicabut')
  }

  /** Whether an agent is connected and what it said in its hello. */
  status(): { connected: boolean; hello: AgentHello | null } {
    const socket = this.ctx.getWebSockets(AGENT).find(each => !(each.deserializeAttachment() as AgentAttachment).ended)
    const hello = socket ? (socket.deserializeAttachment() as AgentAttachment).hello : null
    return { connected: !!hello, hello }
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (typeof message === 'string') return
    const attachment = socket.deserializeAttachment() as AgentAttachment
    if (attachment.ended) return
    const frame = decodeFrame(message)
    if (!frame) return socket.close(CLOSE.badFrame, 'Frame tidak dikenal')
    if (frame.type === FRAME.hello) {
      const hello = parseHello(frameJson(frame))
      if (!hello) return socket.close(CLOSE.badFrame, 'Hello tidak valid')
      socket.serializeAttachment({ ...attachment, hello } satisfies AgentAttachment)
      await database(this.env).serversAgentSeen(attachment.serverId, hello)
    }
  }

  override async webSocketClose(socket: WebSocket, code: number) {
    try { socket.close(code === 1005 || code === 1006 ? 1000 : code) } catch { /* already closed */ }
    await this.agentGone(socket)
  }

  override async webSocketError(socket: WebSocket) {
    await this.agentGone(socket)
  }

  /** An agent that had said hello and was not replaced is now offline. */
  private async agentGone(socket: WebSocket) {
    const attachment = socket.deserializeAttachment() as AgentAttachment | null
    if (!attachment || attachment.ended || !attachment.hello) return
    socket.serializeAttachment({ ...attachment, ended: true } satisfies AgentAttachment)
    await database(this.env).serversAgentSeen(attachment.serverId, null)
  }
}
