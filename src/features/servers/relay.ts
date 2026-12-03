import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { parseHello, parseSize, TERMINAL_CLOSE, type AgentHello, type SessionEnd, type TerminalEvent } from './contract'
import { decodeFrame, encodeFrame, FRAME, frameJson, PING, PONG, type Frame } from './frames'

// One relay per server (`RELAY.getByName(String(serverId))`): it holds the agent's socket and the terminals'
// sockets, and passes bytes between them. It keeps no data of its own and cannot read Db's tables: the Worker checks
// credentials and claims the session before it forwards an upgrade here, and the relay reports to Db through write
// RPC methods (status, session ends). Sockets use the Hibernation API; what the relay must remember about a socket
// lives in its attachment, and the idle and maximum time of terminals in one alarm.

/** The tag of the agent's socket, and the role header of its forwarded upgrade. */
export const AGENT = 'agent'
/** The tag of every terminal socket, and the role header of its forwarded upgrade. */
export const TERMINAL = 'terminal'
const terminalTag = (sessionId: number) => `${TERMINAL}:${sessionId}`

/** Headers the Worker sets on an upgrade it forwards, after checking who is connecting. */
export const RELAY_HEADERS = {
  serverId: 'X-Server-Id',
  role: 'X-Relay-Role',
  sessionId: 'X-Session-Id',
  idleMs: 'X-Idle-Ms',
  maxMs: 'X-Max-Ms',
  cols: 'X-Cols',
  rows: 'X-Rows',
} as const

/** `ended`: no longer the server's agent (replaced, revoked, or already reported offline). */
type AgentAttachment = { kind: 'agent'; serverId: number; hello: AgentHello | null; ended?: true }
/** `ended`: the session's end was already reported. */
type TerminalAttachment = { kind: 'terminal'; serverId: number; sessionId: number; startedAt: number; lastInput: number; idleMs: number; maxMs: number; ended?: true }
type Attachment = AgentAttachment | TerminalAttachment

/** Close codes the agent sees. 4000+: do not count as a network failure. */
export const CLOSE = { replaced: 4000, revoked: 4001, badFrame: 4002 } as const

/** Largest message a terminal page may send (a paste). */
const MAX_INPUT = 64 * 1024

const attachmentOf = <T extends Attachment>(socket: WebSocket) => socket.deserializeAttachment() as T | null

export class ServerRelay extends DurableObject<Cloudflare.Env> {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    // Keep-alive pings (agent and pages) are answered by the runtime and never wake the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
  }

  override async fetch(request: Request): Promise<Response> {
    const header = (name: string) => request.headers.get(name)
    const serverId = Number(header(RELAY_HEADERS.serverId))
    if (header('Upgrade')?.toLowerCase() !== 'websocket' || !Number.isSafeInteger(serverId) || serverId < 1) return new Response(null, { status: 400 })
    if (header(RELAY_HEADERS.role) === AGENT) return this.acceptAgent(serverId)
    if (header(RELAY_HEADERS.role) === TERMINAL) {
      const sessionId = Number(header(RELAY_HEADERS.sessionId))
      const idleMs = Number(header(RELAY_HEADERS.idleMs))
      const maxMs = Number(header(RELAY_HEADERS.maxMs))
      const size = parseSize(header(RELAY_HEADERS.cols), header(RELAY_HEADERS.rows))
      if (!Number.isSafeInteger(sessionId) || sessionId < 1 || !(idleMs > 0) || !(maxMs > 0) || !size) return new Response(null, { status: 400 })
      return this.acceptTerminal({ kind: 'terminal', serverId, sessionId, startedAt: Date.now(), lastInput: Date.now(), idleMs, maxMs }, size)
    }
    return new Response(null, { status: 404 })
  }

  // ---- The agent

  /** The connected agent that said hello, if any. */
  private agent(): WebSocket | null {
    return this.ctx.getWebSockets(AGENT).find(socket => {
      const attachment = attachmentOf<AgentAttachment>(socket)
      return attachment && !attachment.ended && attachment.hello
    }) ?? null
  }

  private toAgent(type: Frame['type'], session: number, payload?: Uint8Array | string) {
    try { this.agent()?.send(encodeFrame(type, session, payload)) } catch { /* closing */ }
  }

  /** A new agent connection replaces the old one (an agent that reconnected before the old socket timed out). */
  private async acceptAgent(serverId: number): Promise<Response> {
    await this.closeAgents(CLOSE.replaced, 'Diganti koneksi baru')
    const pair = new WebSocketPair()
    pair[1].serializeAttachment({ kind: 'agent', serverId, hello: null } satisfies AgentAttachment)
    this.ctx.acceptWebSocket(pair[1], [AGENT])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /** Closes every agent socket without reporting it offline (it was replaced, or the server is gone); its shells are gone. */
  private async closeAgents(code: number, reason: string) {
    for (const socket of this.ctx.getWebSockets(AGENT)) {
      const attachment = attachmentOf<AgentAttachment>(socket)!
      socket.serializeAttachment({ ...attachment, ended: true } satisfies AgentAttachment)
      try { socket.close(code, reason) } catch { /* already closed */ }
    }
    await this.endTerminals(this.terminals(), TERMINAL_CLOSE.agentLost, 'Koneksi agent terputus', 'agent_lost')
  }

  /** Called by the Worker when the server is deleted or enrolled again: its agent may no longer stay connected. */
  async disconnect() {
    await this.closeAgents(CLOSE.revoked, 'Akses agent dicabut')
  }

  /** Whether an agent is connected and what it said in its hello. */
  status(): { connected: boolean; hello: AgentHello | null } {
    const agent = this.agent()
    const hello = agent ? attachmentOf<AgentAttachment>(agent)!.hello : null
    return { connected: !!hello, hello }
  }

  private async agentMessage(socket: WebSocket, attachment: AgentAttachment, message: ArrayBuffer) {
    const frame = decodeFrame(message)
    if (!frame) return socket.close(CLOSE.badFrame, 'Frame tidak dikenal')
    if (frame.type === FRAME.hello) {
      const hello = parseHello(frameJson(frame))
      if (!hello) return socket.close(CLOSE.badFrame, 'Hello tidak valid')
      socket.serializeAttachment({ ...attachment, hello } satisfies AgentAttachment)
      await database(this.env).serversAgentSeen(attachment.serverId, hello)
      return
    }
    if (!attachment.hello) return
    if (frame.type === FRAME.data) {
      const terminal = this.terminal(frame.session)
      if (!terminal) return this.toAgent(FRAME.close, frame.session) // a session this relay no longer has
      try { terminal.send(frame.payload) } catch { /* the page is closing */ }
    } else if (frame.type === FRAME.exit) {
      const terminal = this.terminal(frame.session)
      if (!terminal) return
      const code = Number((frameJson(frame) as { code?: unknown } | null)?.code ?? -1)
      try { terminal.send(JSON.stringify({ t: 'exit', code } satisfies TerminalEvent)) } catch { /* closing */ }
      await this.endTerminals([terminal], 1000, 'Sesi selesai', 'exit', false)
    }
  }

  /** An agent that had said hello and was not replaced is now offline, and its shells are gone. */
  private async agentGone(socket: WebSocket) {
    const attachment = attachmentOf<AgentAttachment>(socket)
    if (!attachment || attachment.ended || !attachment.hello) return
    socket.serializeAttachment({ ...attachment, ended: true } satisfies AgentAttachment)
    await this.endTerminals(this.terminals(), TERMINAL_CLOSE.agentLost, 'Koneksi agent terputus', 'agent_lost')
    await database(this.env).serversAgentSeen(attachment.serverId, null)
  }

  // ---- Terminals

  private async acceptTerminal(attachment: TerminalAttachment, size: { cols: number; rows: number }): Promise<Response> {
    if (!this.agent()) {
      await database(this.env).serversEndSessions([attachment.sessionId], 'agent_lost')
      return new Response(null, { status: 409 })
    }
    const pair = new WebSocketPair()
    pair[1].serializeAttachment(attachment)
    this.ctx.acceptWebSocket(pair[1], [TERMINAL, terminalTag(attachment.sessionId)])
    this.toAgent(FRAME.open, attachment.sessionId, JSON.stringify(size))
    await this.scheduleAlarm()
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /** Terminal sockets whose end is not reported yet. */
  private terminals(): WebSocket[] {
    return this.ctx.getWebSockets(TERMINAL).filter(socket => !attachmentOf<TerminalAttachment>(socket)?.ended)
  }

  private terminal(sessionId: number): WebSocket | null {
    return this.ctx.getWebSockets(terminalTag(sessionId)).find(socket => !attachmentOf<TerminalAttachment>(socket)?.ended) ?? null
  }

  private terminalMessage(socket: WebSocket, attachment: TerminalAttachment, message: string | ArrayBuffer) {
    if (typeof message !== 'string') {
      if (message.byteLength > MAX_INPUT) return
      socket.serializeAttachment({ ...attachment, lastInput: Date.now() } satisfies TerminalAttachment)
      this.toAgent(FRAME.data, attachment.sessionId, new Uint8Array(message))
      return
    }
    let control: { t?: unknown; cols?: unknown; rows?: unknown } | null = null
    try { control = JSON.parse(message) } catch { return }
    const size = control?.t === 'resize' ? parseSize(control.cols, control.rows) : null
    if (size) this.toAgent(FRAME.resize, attachment.sessionId, JSON.stringify(size))
  }

  /**
   * Closes terminal sockets, records how they ended, and (unless the agent is gone or the shell already exited)
   * tells the agent to hang up their shells.
   */
  private async endTerminals(sockets: WebSocket[], code: number, reason: string, end: SessionEnd, hangUp = end !== 'agent_lost') {
    const ids: number[] = []
    for (const socket of sockets) {
      const attachment = attachmentOf<TerminalAttachment>(socket)
      if (!attachment || attachment.ended) continue
      socket.serializeAttachment({ ...attachment, ended: true } satisfies TerminalAttachment)
      ids.push(attachment.sessionId)
      if (hangUp) this.toAgent(FRAME.close, attachment.sessionId)
      try { socket.close(code, reason) } catch { /* already closed */ }
    }
    if (ids.length) await database(this.env).serversEndSessions(ids, end)
  }

  /** An admin closes a running session. One this relay no longer holds (it restarted) is only recorded as ended. */
  async closeSession(sessionId: number) {
    const terminal = this.terminal(sessionId)
    if (terminal) await this.endTerminals([terminal], TERMINAL_CLOSE.forced, 'Ditutup oleh admin', 'forced')
    else await database(this.env).serversEndSessions([sessionId], 'forced')
  }

  /** The alarm rings at the earliest idle or maximum deadline of the open terminals. */
  private async scheduleAlarm() {
    const deadlines = this.terminals().map(socket => {
      const { startedAt, lastInput, idleMs, maxMs } = attachmentOf<TerminalAttachment>(socket)!
      return Math.min(startedAt + maxMs, lastInput + idleMs)
    })
    if (!deadlines.length) return this.ctx.storage.deleteAlarm()
    const next = Math.min(...deadlines)
    const current = await this.ctx.storage.getAlarm()
    // Input only moves deadlines later: an earlier alarm rings, finds nothing due, and sets the next one.
    if (current === null || current > next) await this.ctx.storage.setAlarm(next)
  }

  override async alarm() {
    const now = Date.now()
    const idle: WebSocket[] = []
    const max: WebSocket[] = []
    for (const socket of this.terminals()) {
      const { startedAt, lastInput, idleMs, maxMs } = attachmentOf<TerminalAttachment>(socket)!
      if (now >= startedAt + maxMs) max.push(socket)
      else if (now >= lastInput + idleMs) idle.push(socket)
    }
    await this.endTerminals(max, TERMINAL_CLOSE.max, 'Batas lama sesi tercapai', 'max')
    await this.endTerminals(idle, TERMINAL_CLOSE.idle, 'Sesi tidak aktif terlalu lama', 'idle')
    await this.ctx.storage.deleteAlarm()
    await this.scheduleAlarm()
  }

  // ---- Socket events

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const attachment = attachmentOf(socket)
    if (!attachment || attachment.ended) return
    if (attachment.kind === 'agent') {
      if (typeof message !== 'string') await this.agentMessage(socket, attachment, message)
    } else {
      this.terminalMessage(socket, attachment, message)
    }
  }

  override async webSocketClose(socket: WebSocket, code: number) {
    try { socket.close(code === 1005 || code === 1006 ? 1000 : code) } catch { /* already closed */ }
    await this.socketGone(socket)
  }

  override async webSocketError(socket: WebSocket) {
    await this.socketGone(socket)
  }

  private async socketGone(socket: WebSocket) {
    const attachment = attachmentOf(socket)
    if (attachment?.kind === 'agent') await this.agentGone(socket)
    else if (attachment?.kind === 'terminal') await this.endTerminals([socket], 1000, 'Ditutup', 'closed')
  }
}
