import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { notifyServer } from '@/features/alerts/telegram'
import { DOWN_AFTER_MS, parseHello, parseMetrics, parseSize, RECORDING_MAX_BYTES, recordingPrefix, TERMINAL_CLOSE, type AgentHello, type Metrics, type SessionEnd, type TerminalEvent } from './contract'
import { decodeFrame, encodeFrame, FRAME, frameJson, PING, PONG, type Frame } from './frames'

// One relay per server (`RELAY.getByName(String(serverId))`): it holds the agent's socket and the terminals'
// sockets, and passes bytes between them. It keeps no data of its own and cannot read Db's tables: the Worker checks
// credentials and claims the session before it forwards an upgrade here, and the relay reports to Db through write
// RPC methods (status, session ends). Sockets use the Hibernation API; what the relay must remember about a socket
// lives in its attachment, and the idle and maximum time of terminals in one alarm.
//
// The one thing it keeps in storage is the agent's state for down alerts (`Watch`): it must outlive the sockets. The
// same alarm turns a drop into "down" after DOWN_AFTER_MS, and while the agent is up it checks every CHECK_MS that
// the agent's socket still exists (a relay restarted without a close event, or a replacement that never said hello,
// would otherwise leave the server marked online).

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
type AgentAttachment = { kind: 'agent'; serverId: number; hello: AgentHello | null; metrics?: Metrics; ended?: true }
/** `ended`: the session's end was already reported. `chunks` and `recorded`: the recording written so far. */
type TerminalAttachment = {
  kind: 'terminal'; serverId: number; sessionId: number; startedAt: number; lastInput: number; idleMs: number; maxMs: number
  chunks: number; recorded: number; ended?: true
}
type Attachment = AgentAttachment | TerminalAttachment

/**
 * The agent's state for alerts. `up`: said hello. `lost`: dropped at `since`. `down`: away for DOWN_AFTER_MS since
 * `since`, and the down alert went out (a recovery alert follows its return). No watch: never connected, or revoked.
 */
type Watch = { serverId: number; state: 'up' | 'lost' | 'down'; since: number }
const WATCH = 'watch'
/** While the agent is up, the alarm checks this often that its socket is still there (each check is a billed request). */
export const CHECK_MS = 15 * 60 * 1000

/** Close codes the agent sees. 4000+: do not count as a network failure. */
export const CLOSE = { replaced: 4000, revoked: 4001, badFrame: 4002 } as const

/** Largest message a terminal page may send (a paste). */
const MAX_INPUT = 64 * 1024
/** Recording buffers are written to R2 at this size, or this long after their first unwritten line. */
const FLUSH_BYTES = 64 * 1024
const FLUSH_MS = 10_000

/**
 * A session's recording (asciicast v2, output and resizes only, never input) waiting to be written. A pending
 * flush timer keeps the object from hibernating, so the buffer is written before memory could be dropped.
 */
type Recording = {
  lines: string[]; bytes: number; next: number; total: number; startedAt: number; stopped: boolean
  decoder: TextDecoder; timer: ReturnType<typeof setTimeout> | null; writing: Promise<void>
}

const attachmentOf = <T extends Attachment>(socket: WebSocket) => socket.deserializeAttachment() as T | null

export class ServerRelay extends DurableObject<Cloudflare.Env> {
  private recordings = new Map<number, Recording>()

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
      const now = Date.now()
      return this.acceptTerminal({ kind: 'terminal', serverId, sessionId, startedAt: now, lastInput: now, idleMs, maxMs, chunks: 0, recorded: 0 }, size)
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
    await this.ctx.storage.delete(WATCH)
    await this.scheduleAlarm()
  }

  private watch() {
    return this.ctx.storage.get<Watch>(WATCH)
  }

  /** Whether an agent is connected, what it said in its hello, and its latest metrics. */
  status(): { connected: boolean; hello: AgentHello | null; metrics: Metrics | null } {
    const attachment = this.agent() ? attachmentOf<AgentAttachment>(this.agent()!)! : null
    return { connected: !!attachment, hello: attachment?.hello ?? null, metrics: attachment?.metrics ?? null }
  }

  private async agentMessage(socket: WebSocket, attachment: AgentAttachment, message: ArrayBuffer) {
    const frame = decodeFrame(message)
    if (!frame) return socket.close(CLOSE.badFrame, 'Frame tidak dikenal')
    if (frame.type === FRAME.hello) {
      const hello = parseHello(frameJson(frame))
      if (!hello) return socket.close(CLOSE.badFrame, 'Hello tidak valid')
      socket.serializeAttachment({ ...attachment, hello } satisfies AgentAttachment)
      await database(this.env).serversAgentSeen(attachment.serverId, hello)
      const before = await this.watch()
      const now = Date.now()
      await this.ctx.storage.put(WATCH, { serverId: attachment.serverId, state: 'up', since: now } satisfies Watch)
      await this.scheduleAlarm()
      if (before?.state === 'down') await notifyServer(this.env, 'up', attachment.serverId, now - before.since)
      return
    }
    if (!attachment.hello) return
    if (frame.type === FRAME.metrics) {
      const metrics = parseMetrics(frameJson(frame), Date.now())
      if (metrics) socket.serializeAttachment({ ...attachment, metrics } satisfies AgentAttachment)
    } else if (frame.type === FRAME.data) {
      const terminal = this.terminal(frame.session)
      if (!terminal) return this.toAgent(FRAME.close, frame.session) // a session this relay no longer has
      try { terminal.send(frame.payload) } catch { /* the page is closing */ }
      const recording = this.recording(attachmentOf<TerminalAttachment>(terminal)!)
      this.record(recording, frame.session, 'o', recording.decoder.decode(frame.payload, { stream: true }))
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
    await this.agentLost(attachment.serverId)
  }

  /** The agent is gone: its shells too. The server is offline, and down if it stays away for DOWN_AFTER_MS. */
  private async agentLost(serverId: number) {
    await this.endTerminals(this.terminals(), TERMINAL_CLOSE.agentLost, 'Koneksi agent terputus', 'agent_lost')
    await database(this.env).serversAgentSeen(serverId, null)
    const watch = await this.watch()
    if (watch?.state === 'up') await this.ctx.storage.put(WATCH, { serverId, state: 'lost', since: Date.now() } satisfies Watch)
    await this.scheduleAlarm()
  }

  /**
   * The alarm's look at the agent: up without a socket means it left unnoticed (reported now); lost for
   * DOWN_AFTER_MS means down (alerted once).
   */
  private async checkAgent(now: number) {
    const watch = await this.watch()
    if (watch?.state === 'up' && !this.agent()) await this.agentLost(watch.serverId)
    else if (watch?.state === 'lost' && now >= watch.since + DOWN_AFTER_MS && !this.agent()) {
      await this.ctx.storage.put(WATCH, { ...watch, state: 'down' } satisfies Watch)
      await notifyServer(this.env, 'down', watch.serverId, now - watch.since)
    }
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
    const header = { version: 2, width: size.cols, height: size.rows, timestamp: Math.floor(attachment.startedAt / 1000), env: { TERM: 'xterm-256color' } }
    this.recording(attachment).lines.push(JSON.stringify(header))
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
    if (!size) return
    this.toAgent(FRAME.resize, attachment.sessionId, JSON.stringify(size))
    this.record(this.recording(attachment), attachment.sessionId, 'r', `${size.cols}x${size.rows}`)
  }

  // ---- Recordings

  /** The session's recording buffer; after a restart it continues from the chunk count kept in the attachment. */
  private recording(attachment: TerminalAttachment): Recording {
    let recording = this.recordings.get(attachment.sessionId)
    if (!recording) {
      recording = {
        lines: [], bytes: 0, next: attachment.chunks, total: attachment.recorded, startedAt: attachment.startedAt,
        stopped: attachment.recorded >= RECORDING_MAX_BYTES, decoder: new TextDecoder(), timer: null, writing: Promise.resolve(),
      }
      this.recordings.set(attachment.sessionId, recording)
    }
    return recording
  }

  private record(recording: Recording, sessionId: number, type: 'o' | 'r', data: string) {
    if (recording.stopped || !data) return
    let line = JSON.stringify([Math.round(Date.now() - recording.startedAt) / 1000, type, data])
    if (recording.total + line.length > RECORDING_MAX_BYTES) {
      recording.stopped = true
      line = JSON.stringify([Math.round(Date.now() - recording.startedAt) / 1000, 'o', '\r\n[Rekaman berhenti: batas 50 MB tercapai]\r\n'])
    }
    recording.lines.push(line)
    recording.bytes += line.length + 1
    recording.total += line.length + 1
    if (recording.bytes >= FLUSH_BYTES || recording.stopped) this.flush(sessionId)
    else recording.timer ??= setTimeout(() => this.flush(sessionId), FLUSH_MS)
  }

  /** Writes the buffered lines as the next chunk; chunks of one session are written one after another. */
  private flush(sessionId: number): Promise<void> {
    const recording = this.recordings.get(sessionId)
    if (!recording) return Promise.resolve()
    if (recording.timer) { clearTimeout(recording.timer); recording.timer = null }
    if (recording.lines.length) {
      const key = recordingPrefix(sessionId) + String(recording.next++).padStart(6, '0')
      const body = recording.lines.join('\n') + '\n'
      recording.lines = []
      recording.bytes = 0
      recording.writing = recording.writing
        .then(() => this.env.RECORDINGS.put(key, body, { httpMetadata: { contentType: 'application/x-asciicast' } }))
        .then(() => undefined, error => console.error('servers: recording chunk not written', key, error))
      for (const socket of this.ctx.getWebSockets(terminalTag(sessionId))) {
        const attachment = attachmentOf<TerminalAttachment>(socket)
        try { if (attachment) socket.serializeAttachment({ ...attachment, chunks: recording.next, recorded: recording.total } satisfies TerminalAttachment) } catch { /* closed */ }
      }
    }
    return recording.writing
  }

  /** The session ended: write what is left and forget the buffer. */
  private async finishRecording(sessionId: number) {
    const recording = this.recordings.get(sessionId)
    if (!recording) return
    const tail = recording.decoder.decode()
    if (tail) this.record(recording, sessionId, 'o', tail)
    await this.flush(sessionId)
    this.recordings.delete(sessionId)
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
    await Promise.all(ids.map(id => this.finishRecording(id)))
    if (ids.length) await database(this.env).serversEndSessions(ids, end)
  }

  /** An admin closes a running session. One this relay no longer holds (it restarted) is only recorded as ended. */
  async closeSession(sessionId: number) {
    const terminal = this.terminal(sessionId)
    if (terminal) await this.endTerminals([terminal], TERMINAL_CLOSE.forced, 'Ditutup oleh admin', 'forced')
    else await database(this.env).serversEndSessions([sessionId], 'forced')
  }

  /** The alarm rings at the earliest idle or maximum deadline of the open terminals, or of the agent's watch. */
  private async scheduleAlarm() {
    const deadlines = this.terminals().map(socket => {
      const { startedAt, lastInput, idleMs, maxMs } = attachmentOf<TerminalAttachment>(socket)!
      return Math.min(startedAt + maxMs, lastInput + idleMs)
    })
    const watch = await this.watch()
    if (watch?.state === 'up') deadlines.push(Date.now() + CHECK_MS)
    if (watch?.state === 'lost') deadlines.push(watch.since + DOWN_AFTER_MS)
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
    await this.checkAgent(now)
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
