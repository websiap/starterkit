import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { notifyServer } from '@/features/alerts/telegram'
import { DOWN_AFTER_MS, parseHello, parseMetrics, parseSize, RECORDING_MAX_BYTES, recordingPrefix, RESUME_MS, TERMINAL_CLOSE, type AgentHello, type Metrics, type ResumableSession, type SessionEnd, type TerminalEvent } from './contract'
import { decodeFrame, encodeFrame, FRAME, frameJson, PING, PONG, type Frame } from './frames'

// One relay per server (`RELAY.getByName(String(serverId))`): it holds the agent's socket and the terminals'
// sockets, and passes bytes between them. It cannot read Db's tables: the Worker checks
// credentials and claims the session before it forwards an upgrade here, and the relay reports to Db through write
// RPC methods (status, session ends). Sockets use the Hibernation API; what the relay must remember about a socket
// lives in its attachment, and the idle and maximum time of terminals in one alarm.
//
// A page that loses its connection does not end its session: the session moves to storage (`Detached`) with the end of
// its output (`Output`), and the page may resume it within RESUME_MS. Only a page that closes with 1000 ends it.
//
// Storage also keeps the agent's state for down alerts (`Watch`): it must outlive the sockets. The
// same alarm turns a drop into "down" after DOWN_AFTER_MS, and while the agent is up it checks every CHECK_MS that
// the agent's socket still exists (a relay restarted without a close event, or a replacement that never said hello,
// would otherwise leave the server marked online).

/** The tag of the agent's socket, and the role header of its forwarded upgrade. */
export const AGENT = 'agent'
/** The tag of every terminal socket, and the role header of its forwarded upgrade. */
export const TERMINAL = 'terminal'
/** The role header of a terminal page that comes back to its running session. */
export const RESUME = 'resume'

/** Headers the Worker sets on an upgrade it forwards, after checking who is connecting. */
export const RELAY_HEADERS = {
  serverId: 'X-Server-Id',
  role: 'X-Relay-Role',
  sessionId: 'X-Session-Id',
  idleMs: 'X-Idle-Ms',
  maxMs: 'X-Max-Ms',
  cols: 'X-Cols',
  rows: 'X-Rows',
  login: 'X-Login',
  received: 'X-Received',
} as const

/** `ended`: no longer the server's agent (replaced, revoked, or already reported offline). */
type AgentAttachment = { kind: 'agent'; serverId: number; hello: AgentHello | null; metrics?: Metrics; ended?: true }
/**
 * A terminal session: in its socket's attachment, or in storage (`detached:<id>`) while its page is disconnected.
 * `login`: hash of the login session that opened it, the only one that may resume it. `ended`: this socket no longer
 * holds the session (its end was reported, or the session moved). `chunks` and `recorded`: the recording written so far.
 */
type TerminalAttachment = {
  kind: 'terminal'; serverId: number; sessionId: number; login: string; startedAt: number; lastInput: number; idleMs: number; maxMs: number
  chunks: number; recorded: number; ended?: true
}
/** A session whose page lost its connection at `detachedAt`; its shell runs on for RESUME_MS. */
type Detached = TerminalAttachment & { detachedAt: number }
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

/**
 * The end of a session's output, for a page that comes back: `total` bytes so far, the last `size` of them in `chunks`.
 * Written to storage (`output:<id>`) OUTPUT_SAVE_MS after a change: the object may hibernate while the page is away.
 */
type Output = { chunks: Uint8Array[]; size: number; total: number; timer: ReturnType<typeof setTimeout> | null }
type SavedOutput = { total: number; bytes: Uint8Array }
const OUTPUT_BYTES = 256 * 1024
const OUTPUT_SAVE_MS = 10_000
const DETACHED = 'detached:'
const OUTPUT = 'output:'

const joined = (output: Output): Uint8Array => {
  const bytes = new Uint8Array(output.size)
  let at = 0
  for (const chunk of output.chunks) { bytes.set(chunk, at); at += chunk.length }
  return bytes
}

const attachmentOf = <T extends Attachment>(socket: WebSocket) => socket.deserializeAttachment() as T | null

export class ServerRelay extends DurableObject<Cloudflare.Env> {
  private recordings = new Map<number, Recording>()
  private outputs = new Map<number, Output>()
  /**
   * The socket of each session that has a page. Not looked up with getWebSockets: the runtime drops a closed socket
   * from there before its close event arrives, and the session must not look gone in between.
   */
  private pages = new Map<number, WebSocket>()
  /** Sessions without a page, as stored. */
  private detached = new Map<number, Detached>()

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    // Keep-alive pings (agent and pages) are answered by the runtime and never wake the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
    for (const [, session] of ctx.storage.kv.list<Detached>({ prefix: DETACHED })) this.detached.set(session.sessionId, session)
    for (const socket of ctx.getWebSockets(TERMINAL)) {
      const session = attachmentOf<TerminalAttachment>(socket)
      if (session && !session.ended) this.pages.set(session.sessionId, socket)
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const header = (name: string) => request.headers.get(name)
    const serverId = Number(header(RELAY_HEADERS.serverId))
    if (header('Upgrade')?.toLowerCase() !== 'websocket' || !Number.isSafeInteger(serverId) || serverId < 1) return new Response(null, { status: 400 })
    if (header(RELAY_HEADERS.role) === AGENT) return this.acceptAgent(serverId)
    const sessionId = Number(header(RELAY_HEADERS.sessionId))
    const login = header(RELAY_HEADERS.login)
    if (header(RELAY_HEADERS.role) === RESUME) {
      const size = parseSize(header(RELAY_HEADERS.cols), header(RELAY_HEADERS.rows))
      if (!login || !size) return new Response(null, { status: 400 })
      const received = header(RELAY_HEADERS.received)
      return this.resumeTerminal(sessionId, login, size, received ? Number(received) : null)
    }
    if (header(RELAY_HEADERS.role) === TERMINAL) {
      const idleMs = Number(header(RELAY_HEADERS.idleMs))
      const maxMs = Number(header(RELAY_HEADERS.maxMs))
      const size = parseSize(header(RELAY_HEADERS.cols), header(RELAY_HEADERS.rows))
      if (!Number.isSafeInteger(sessionId) || sessionId < 1 || !(idleMs > 0) || !(maxMs > 0) || !size || !login) return new Response(null, { status: 400 })
      const now = Date.now()
      return this.acceptTerminal({ kind: 'terminal', serverId, sessionId, login, startedAt: now, lastInput: now, idleMs, maxMs, chunks: 0, recorded: 0 }, size)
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
    await this.endTerminals(this.sessions(), TERMINAL_CLOSE.agentLost, 'Koneksi agent terputus', 'agent_lost')
    // No session is left: drop output of sessions that vanished with a restart.
    for (const [key] of [...this.ctx.storage.kv.list({ prefix: OUTPUT })]) this.ctx.storage.kv.delete(key)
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
      const session = this.session(frame.session)
      if (!session) return this.toAgent(FRAME.close, frame.session) // a session this relay no longer has
      this.keepOutput(frame.session, frame.payload)
      try { this.terminal(frame.session)?.send(frame.payload) } catch { /* the page is closing */ }
      const recording = this.recording(session)
      this.record(recording, frame.session, 'o', recording.decoder.decode(frame.payload, { stream: true }))
    } else if (frame.type === FRAME.exit) {
      const session = this.session(frame.session)
      if (!session) return
      const code = Number((frameJson(frame) as { code?: unknown } | null)?.code ?? -1)
      try { this.terminal(frame.session)?.send(JSON.stringify({ t: 'exit', code } satisfies TerminalEvent)) } catch { /* closing */ }
      await this.endTerminals([session], 1000, 'Sesi selesai', 'exit', false)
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
    await this.endTerminals(this.sessions(), TERMINAL_CLOSE.agentLost, 'Koneksi agent terputus', 'agent_lost')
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
    this.ctx.acceptWebSocket(pair[1], [TERMINAL])
    this.pages.set(attachment.sessionId, pair[1])
    this.toAgent(FRAME.open, attachment.sessionId, JSON.stringify(size))
    const header = { version: 2, width: size.cols, height: size.rows, timestamp: Math.floor(attachment.startedAt / 1000), env: { TERM: 'xterm-256color' } }
    this.recording(attachment).lines.push(JSON.stringify(header))
    await this.scheduleAlarm()
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /**
   * A page comes back to its session, detached or still held by a socket that died unnoticed (which it replaces). It
   * gets the output after its first `received` bytes, or all that is kept when it has none or too little is kept.
   */
  private async resumeTerminal(sessionId: number, login: string, size: { cols: number; rows: number }, received: number | null): Promise<Response> {
    const session = this.session(sessionId)
    if (!session || session.login !== login || !this.agent()) return new Response(null, { status: 404 })
    const old = this.terminal(sessionId)
    if (old) {
      old.serializeAttachment({ ...session, ended: true } satisfies TerminalAttachment)
      try { old.close(TERMINAL_CLOSE.takenOver, 'Sesi dilanjutkan di koneksi lain') } catch { /* already closed */ }
    }
    this.forgetDetached(sessionId)
    const { detachedAt: _, ...attachment } = session as Detached
    const pair = new WebSocketPair()
    pair[1].serializeAttachment(attachment satisfies TerminalAttachment)
    this.ctx.acceptWebSocket(pair[1], [TERMINAL])
    this.pages.set(sessionId, pair[1])

    const output = this.output(sessionId)
    const first = output.total - output.size
    const reset = received === null || !(received >= first && received <= output.total)
    let replay = joined(output)
    if (!reset) replay = replay.subarray(received - first)
    // Older output is gone: start at a line, not inside a character or an escape sequence.
    else if (first > 0) replay = replay.subarray(replay.indexOf(10) + 1)
    pair[1].send(JSON.stringify({ t: 'resumed', at: output.total - replay.length, replay: replay.length, reset } satisfies TerminalEvent))
    if (replay.length) pair[1].send(replay)
    this.resize(attachment, size)
    await this.scheduleAlarm()
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /** The page is gone without closing its session (a lost connection, a reload): the shell waits for it. */
  private async detach(socket: WebSocket, session: TerminalAttachment) {
    socket.serializeAttachment({ ...session, ended: true } satisfies TerminalAttachment)
    this.pages.delete(session.sessionId)
    this.storeDetached({ ...session, detachedAt: Date.now() })
    await this.scheduleAlarm()
  }

  private storeDetached(session: Detached) {
    this.detached.set(session.sessionId, session)
    this.ctx.storage.kv.put(DETACHED + session.sessionId, session)
  }

  private forgetDetached(sessionId: number) {
    if (this.detached.delete(sessionId)) this.ctx.storage.kv.delete(DETACHED + sessionId)
  }

  /** The running sessions that login session (its hash) may resume, newest first. */
  resumable(login: string): ResumableSession[] {
    return this.sessions().filter(session => session.login === login)
      .map(({ sessionId, startedAt, lastInput }) => ({ id: sessionId, startedAt, lastInput, connected: this.pages.has(sessionId) }))
      .sort((a, b) => b.id - a.id)
  }

  /** Every running session, with or without a page. */
  private sessions(): (TerminalAttachment | Detached)[] {
    return [...[...this.pages.values()].map(socket => attachmentOf<TerminalAttachment>(socket)!), ...this.detached.values()]
  }

  private session(sessionId: number): TerminalAttachment | Detached | null {
    const socket = this.terminal(sessionId)
    return socket ? attachmentOf<TerminalAttachment>(socket) : this.detached.get(sessionId) ?? null
  }

  /** The socket of the page that shows the session, if one is connected. */
  private terminal(sessionId: number): WebSocket | null {
    return this.pages.get(sessionId) ?? null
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
    if (size) this.resize(attachment, size)
  }

  private resize(session: TerminalAttachment, size: { cols: number; rows: number }) {
    this.toAgent(FRAME.resize, session.sessionId, JSON.stringify(size))
    this.record(this.recording(session), session.sessionId, 'r', `${size.cols}x${size.rows}`)
  }

  // ---- Output kept for a page that comes back

  private output(sessionId: number): Output {
    let output = this.outputs.get(sessionId)
    if (!output) {
      const saved = this.ctx.storage.kv.get<SavedOutput>(OUTPUT + sessionId)
      output = { chunks: saved ? [saved.bytes] : [], size: saved?.bytes.length ?? 0, total: saved?.total ?? 0, timer: null }
      this.outputs.set(sessionId, output)
    }
    return output
  }

  private keepOutput(sessionId: number, payload: Uint8Array) {
    const output = this.output(sessionId)
    output.chunks.push(payload)
    output.size += payload.length
    output.total += payload.length
    while (output.chunks.length > 1 && output.size - output.chunks[0].length >= OUTPUT_BYTES) output.size -= output.chunks.shift()!.length
    // The pending timer also keeps the object from hibernating before the output is saved.
    output.timer ??= setTimeout(() => {
      output.timer = null
      const bytes = joined(output)
      output.chunks = [bytes]
      this.ctx.storage.kv.put(OUTPUT + sessionId, { total: output.total, bytes } satisfies SavedOutput)
    }, OUTPUT_SAVE_MS)
  }

  private forgetOutput(sessionId: number) {
    const timer = this.outputs.get(sessionId)?.timer
    if (timer) clearTimeout(timer)
    this.outputs.delete(sessionId)
    this.ctx.storage.kv.delete(OUTPUT + sessionId)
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
      const written = { chunks: recording.next, recorded: recording.total }
      const socket = this.terminal(sessionId)
      const detached = this.detached.get(sessionId)
      if (socket) try { socket.serializeAttachment({ ...attachmentOf<TerminalAttachment>(socket)!, ...written } satisfies TerminalAttachment) } catch { /* closed */ }
      else if (detached) this.storeDetached({ ...detached, ...written })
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
   * Ends sessions: closes their pages' sockets, records how they ended, and (unless the agent is gone or the shell already exited)
   * tells the agent to hang up their shells.
   */
  private async endTerminals(sessions: TerminalAttachment[], code: number, reason: string, end: SessionEnd, hangUp = end !== 'agent_lost') {
    const ids: number[] = []
    for (const { sessionId } of sessions) {
      const session = this.session(sessionId)
      if (!session) continue // already ended
      const socket = this.terminal(sessionId)
      if (socket) {
        socket.serializeAttachment({ ...session, ended: true } satisfies TerminalAttachment)
        try { socket.close(code, reason) } catch { /* already closed */ }
        this.pages.delete(sessionId)
      }
      this.forgetDetached(sessionId)
      this.forgetOutput(sessionId)
      ids.push(sessionId)
      if (hangUp) this.toAgent(FRAME.close, sessionId)
    }
    await Promise.all(ids.map(id => this.finishRecording(id)))
    if (ids.length) await database(this.env).serversEndSessions(ids, end)
  }

  /** An admin closes a running session. One this relay no longer holds (it restarted) is only recorded as ended. */
  async closeSession(sessionId: number) {
    const session = this.session(sessionId)
    if (session) await this.endTerminals([session], TERMINAL_CLOSE.forced, 'Ditutup oleh admin', 'forced')
    else await database(this.env).serversEndSessions([sessionId], 'forced')
  }

  /** The alarm rings at the earliest idle, maximum, or resume deadline of the running sessions, or of the agent's watch. */
  private async scheduleAlarm() {
    const deadlines = this.sessions().map(session => Math.min(session.startedAt + session.maxMs, session.lastInput + session.idleMs,
      'detachedAt' in session ? session.detachedAt + RESUME_MS : Infinity))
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
    const idle: TerminalAttachment[] = []
    const max: TerminalAttachment[] = []
    const abandoned: TerminalAttachment[] = []
    for (const session of this.sessions()) {
      if (now >= session.startedAt + session.maxMs) max.push(session)
      else if (now >= session.lastInput + session.idleMs) idle.push(session)
      else if ('detachedAt' in session && now >= session.detachedAt + RESUME_MS) abandoned.push(session)
    }
    await this.endTerminals(max, TERMINAL_CLOSE.max, 'Batas lama sesi tercapai', 'max')
    await this.endTerminals(idle, TERMINAL_CLOSE.idle, 'Sesi tidak aktif terlalu lama', 'idle')
    await this.endTerminals(abandoned, 1000, 'Ditutup', 'closed')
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
    await this.socketGone(socket, code === 1000)
  }

  override async webSocketError(socket: WebSocket) {
    await this.socketGone(socket, false)
  }

  /** `left`: closed on purpose (1000, the user left the terminal), which ends the session; anything else detaches it. */
  private async socketGone(socket: WebSocket, left: boolean) {
    const attachment = attachmentOf(socket)
    if (attachment?.kind === 'agent') await this.agentGone(socket)
    else if (attachment?.kind === 'terminal' && !attachment.ended) {
      this.pages.set(attachment.sessionId, socket) // missing when this close woke the object
      if (left) await this.endTerminals([attachment], 1000, 'Ditutup', 'closed')
      else await this.detach(socket, attachment)
    }
  }
}
