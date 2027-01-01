import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { notifyServer } from '@/features/alerts/telegram'
import { agentSupportsLinuxUser, agentSupportsSelfUninstall, agentSupportsSelfUpdate, DOWN_AFTER_MS, parseHello, parseHelloSessions, parseMetrics, parsePrivilegedGroups, parseSize, parseStoredLinuxUser, RECORDING_MAX_BYTES, recordingPrefix, RESUME_MS, TERMINAL_CLOSE, UNINSTALL_TIMEOUT_MS, type AgentHello, type Metrics, type ResumableSession, type SessionEnd, type TerminalEvent } from './contract'
import { decodeFrame, encodeFrame, FRAME, frameJson, PING, PONG, type Frame } from './frames'

// One relay per server (`RELAY.getByName(String(serverId))`): it holds the agent's socket and the terminals'
// sockets, and passes bytes between them. It cannot read Db's tables: the Worker checks
// credentials and claims the session before it forwards an upgrade here, and the relay reports to Db through write
// RPC methods (status, session ends). Sockets use the Hibernation API; what the relay must remember about a socket
// lives in its attachment, and the idle and maximum time of terminals in one alarm.
//
// A session lives in storage (`Session`, with the end of its output), not in a socket, so it outlives both of them and
// a restart of this object (a deploy drops every socket at once). A page that loses its connection may resume its
// session within RESUME_MS; only a page that closes with 1000 ends it. An agent that lost its connection keeps its
// shells (agent 0.2.0 and later: its hello lists them) and continues each from the last byte this relay has.
//
// A session also ends at once when whoever opened it loses the right to (signed out, account disabled, access taken
// away): Db notices after the write that did it and calls `closeSessions`.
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
  linuxUser: 'X-Linux-User',
  received: 'X-Received',
  promoted: 'X-Promoted',
} as const

/**
 * `ended`: no longer the server's agent (replaced, revoked, or already reported offline). `keeps`: its shells survive a
 * lost connection. `connId`: unique per WebSocket so a stale or replaced socket cannot answer a newer request.
 */
type AgentAttachment = { kind: 'agent'; serverId: number; connId?: string; hello: AgentHello | null; keeps?: true; metrics?: Metrics; ended?: true }
/** `ended`: this page no longer shows the session (it ended, or another page took it over). */
type TerminalAttachment = { kind: 'terminal'; sessionId: number; ended?: true }
/**
 * A running terminal session, stored as `session:<id>`. `login`: hash of the login session that opened it, the only one
 * that may resume it. `chunks` and `recorded`: the recording written so far. `detachedAt`: since when no page shows it.
 * `agentLostAt`: since when its shell is out of reach; both are null while connected, and end the session after RESUME_MS.
 */
type Session = {
  serverId: number; sessionId: number; login: string; linuxUser: string; startedAt: number; lastInput: number; idleMs: number; maxMs: number
  cols: number; rows: number; chunks: number; recorded: number; detachedAt: number | null; agentLostAt: number | null
}
type Attachment = AgentAttachment | TerminalAttachment

/**
 * The agent's state for alerts. `up`: said hello. `lost`: dropped at `since`. `down`: away for DOWN_AFTER_MS since
 * `since`, and the down alert went out (a recovery alert follows its return). No watch: never connected, or revoked.
 */
type Watch = { serverId: number; state: 'up' | 'lost' | 'down'; since: number }
const WATCH = 'watch'

/** Persisted state for an in-flight or recently settled remote uninstall request, so it survives hibernation. */
type PendingUninstall = {
  requestId: string
  serverId: number
  connId: string
  startedAt: number
  state: 'pending' | 'ok' | 'failed' | 'lost'
  reason?: string
}
const UNINSTALL = 'uninstall'

export type UninstallOutcome =
  | { status: 'ok' }
  | { status: 'failed'; reason: string }
  | { status: 'uncertain'; reason: string }
  | { status: 'offline' }
  | { status: 'unsupported' }
  | { status: 'busy' }
  | { status: 'wrong_server' }

const UNCERTAIN_UNINSTALL_REASON =
  'Konfirmasi dari agent tidak tiba tepat waktu. Belum bisa dipastikan apakah agent sudah tercopot dari server. Anda aman mencoba lagi atau memilih "Hapus dari aplikasi saja".'
const LOST_UNINSTALL_REASON =
  'Koneksi agent terputus sebelum konfirmasi diterima. Belum bisa dipastikan apakah agent sudah tercopot dari server. Anda aman mencoba lagi atau memilih "Hapus dari aplikasi saja".'
/** While the agent is up, the alarm checks this often that its socket is still there (each check is a billed request). */
export const CHECK_MS = 15 * 60 * 1000

/** Close codes the agent sees. 4000+: do not count as a network failure. */
export const CLOSE = { replaced: 4000, revoked: 4001, badFrame: 4002 } as const

/** Largest message a terminal page may send (a paste). */
const MAX_INPUT = 64 * 1024
/** A session (its recording and output since the last time) is saved this long after a change, or at this much recording. */
const SAVE_MS = 10_000
const FLUSH_BYTES = 64 * 1024

/** A session's recording (asciicast v2, output and resizes only, never input): the lines not written to R2 yet. */
type Recording = {
  lines: string[]; bytes: number; next: number; total: number; startedAt: number; stopped: boolean
  decoder: TextDecoder; writing: Promise<void>
}

/** The end of a session's output, for a page that comes back: `total` bytes so far, the last `size` of them in `chunks`. */
type Output = { chunks: Uint8Array[]; size: number; total: number; changed: boolean }
type SavedOutput = { total: number; bytes: Uint8Array }
const OUTPUT_BYTES = 256 * 1024
const SESSION = 'session:'
const OUTPUT = 'output:'

const joined = (output: Output): Uint8Array => {
  const bytes = new Uint8Array(output.size)
  let at = 0
  for (const chunk of output.chunks) { bytes.set(chunk, at); at += chunk.length }
  return bytes
}

const attachmentOf = <T extends Attachment>(socket: WebSocket) => socket.deserializeAttachment() as T | null

export class ServerRelay extends DurableObject<Cloudflare.Env> {
  private sessions = new Map<number, Session>()
  private recordings = new Map<number, Recording>()
  private outputs = new Map<number, Output>()
  /** Pending saves. A timer also keeps the object from hibernating before what it holds in memory is saved. */
  private saves = new Map<number, ReturnType<typeof setTimeout>>()
  /**
   * The socket of each session that has a page. Not looked up with getWebSockets: the runtime drops a closed socket
   * from there before its close event arrives, and the session must not look gone in between.
   */
  private pages = new Map<number, WebSocket>()
  /** In-memory resolvers for pending remote uninstall RPC calls, keyed by `requestId`. */
  private uninstallWaiters = new Map<string, (outcome: UninstallOutcome) => void>()

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    // Keep-alive pings (agent and pages) are answered by the runtime and never wake the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
    for (const [, session] of ctx.storage.kv.list<Session>({ prefix: SESSION })) {
      this.sessions.set(session.sessionId, { ...session, linuxUser: session.linuxUser ?? 'root' })
    }
    for (const socket of ctx.getWebSockets(TERMINAL)) {
      const page = attachmentOf<TerminalAttachment>(socket)
      if (page && !page.ended && this.sessions.has(page.sessionId)) this.pages.set(page.sessionId, socket)
    }
    // After a restart the sockets are gone without a close event.
    const agent = this.agent()
    for (const session of this.sessions.values()) {
      if (!this.pages.has(session.sessionId) && session.detachedAt === null) this.store({ ...session, detachedAt: Date.now() })
      if (!agent && session.agentLostAt === null) this.store({ ...this.sessions.get(session.sessionId)!, agentLostAt: Date.now() })
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const header = (name: string) => request.headers.get(name)
    const serverId = Number(header(RELAY_HEADERS.serverId))
    if (header('Upgrade')?.toLowerCase() !== 'websocket' || !Number.isSafeInteger(serverId) || serverId < 1) return new Response(null, { status: 400 })
    if (header(RELAY_HEADERS.role) === AGENT) return this.acceptAgent(serverId, header(RELAY_HEADERS.promoted) === '1')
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
      const linuxUser = parseStoredLinuxUser(header(RELAY_HEADERS.linuxUser))
      if (!Number.isSafeInteger(sessionId) || sessionId < 1 || !(idleMs > 0) || !(maxMs > 0) || !size || !login || !linuxUser) return new Response(null, { status: 400 })
      const now = Date.now()
      return this.acceptTerminal({
        serverId, sessionId, login, linuxUser, startedAt: now, lastInput: now, idleMs, maxMs, ...size,
        chunks: 0, recorded: 0, detachedAt: null, agentLostAt: null,
      })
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

  /**
   * A new agent connection replaces the old one. On a normal reconnect (`promoted = false`) the old agent gets 4000
   * and keeps its shells if supported. When a pending credential was just promoted (`promoted = true`), the old agent
   * sockets are closed with 4001 (revoked) and their sessions end before the new socket is accepted, so the new socket
   * is never closed by the switch and `watch`/`alarm` state stays intact.
   */
  private async acceptAgent(serverId: number, promoted: boolean): Promise<Response> {
    const previousAgent = this.agent()
    const previousConnId = previousAgent ? attachmentOf<AgentAttachment>(previousAgent)?.connId : undefined
    if (promoted) {
      this.closeAgents(CLOSE.revoked, 'Akses agent dicabut')
      await this.markUninstallLost(previousConnId)
      await this.endAgentSessions()
    } else if (this.closeAgents(CLOSE.replaced, 'Diganti koneksi baru')) {
      await this.markUninstallLost(previousConnId)
      this.holdSessions()
    } else {
      await this.markUninstallLost(previousConnId)
      await this.endAgentSessions()
    }
    const pair = new WebSocketPair()
    pair[1].serializeAttachment({ kind: 'agent', serverId, connId: crypto.randomUUID(), hello: null } satisfies AgentAttachment)
    this.ctx.acceptWebSocket(pair[1], [AGENT])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /** Closes every agent socket without reporting it offline (it was replaced, or the server is gone). False when one of them does not keep its shells. */
  private closeAgents(code: number, reason: string): boolean {
    let keeps = true
    for (const socket of this.ctx.getWebSockets(AGENT)) {
      const attachment = attachmentOf<AgentAttachment>(socket)!
      if (attachment.hello && !attachment.ended && !attachment.keeps) keeps = false
      socket.serializeAttachment({ ...attachment, ended: true } satisfies AgentAttachment)
      try { socket.close(code, reason) } catch { /* already closed */ }
    }
    return keeps
  }

  /** The shells are out of reach but may still run: their sessions wait for the agent, and their pages are told. */
  private holdSessions() {
    for (const session of [...this.sessions.values()]) {
      if (session.agentLostAt !== null) continue
      this.store({ ...session, agentLostAt: Date.now() })
      this.tell(session.sessionId, { t: 'agent', connected: false })
    }
  }

  /** The agent's shells are gone with its connection. */
  private endAgentSessions(sessions = [...this.sessions.values()]) {
    return this.endSessions(sessions, TERMINAL_CLOSE.agentLost, 'Koneksi agent terputus', 'agent_lost')
  }

  /** Called by the Worker when the server is deleted or enrolled again: its agent may no longer stay connected. */
  async disconnect() {
    this.closeAgents(CLOSE.revoked, 'Akses agent dicabut')
    await this.markUninstallLost(undefined, 'Server dihapus atau koneksi agent dicabut sebelum konfirmasi diterima.')
    await this.ctx.storage.delete(UNINSTALL)
    await this.endAgentSessions()
    await this.ctx.storage.delete(WATCH)
    await this.scheduleAlarm()
  }

  private resolveUninstallWaiter(requestId: string, outcome: UninstallOutcome) {
    const resolve = this.uninstallWaiters.get(requestId)
    if (!resolve) return
    this.uninstallWaiters.delete(requestId)
    resolve(outcome)
  }

  private async markUninstallLost(connId?: string, reason = LOST_UNINSTALL_REASON) {
    const pending = await this.ctx.storage.get<PendingUninstall>(UNINSTALL)
    if (!pending || pending.state !== 'pending') return
    if (connId !== undefined && pending.connId !== connId) return
    await this.ctx.storage.put(UNINSTALL, { ...pending, state: 'lost', reason } satisfies PendingUninstall)
    this.resolveUninstallWaiter(pending.requestId, { status: 'uncertain', reason })
  }

  private async isUninstalling(): Promise<boolean> {
    const pending = await this.ctx.storage.get<PendingUninstall>(UNINSTALL)
    return !!pending && pending.state === 'pending' && Date.now() - pending.startedAt < UNINSTALL_TIMEOUT_MS
  }

  /**
   * Requests remote removal of the agent (`FRAME.uninstall`, no path/command/URL) and waits up to `timeoutMs` for its
   * confirmation. State is persisted in storage so a reply still lands cleanly if the object hibernates in between.
   */
  async uninstallAgent(serverId: number, timeoutMs = UNINSTALL_TIMEOUT_MS): Promise<UninstallOutcome> {
    const agentSocket = this.agent()
    if (!agentSocket) return { status: 'offline' }
    const attachment = attachmentOf<AgentAttachment>(agentSocket)
    if (!attachment || attachment.ended) return { status: 'offline' }
    if (attachment.serverId !== serverId) return { status: 'wrong_server' }
    if (!agentSupportsSelfUninstall(attachment.hello)) return { status: 'unsupported' }
    if (await this.isUninstalling()) return { status: 'busy' }

    const requestId = crypto.randomUUID()
    const connId = attachment.connId ?? ''
    const pending: PendingUninstall = { requestId, serverId, connId, startedAt: Date.now(), state: 'pending' }
    await this.ctx.storage.put(UNINSTALL, pending)

    const waitMs = Math.max(50, Math.min(timeoutMs, UNINSTALL_TIMEOUT_MS))
    let timer: ReturnType<typeof setTimeout> | undefined
    const resultPromise = new Promise<UninstallOutcome>(resolve => {
      this.uninstallWaiters.set(requestId, resolve)
    })
    const timeoutPromise = new Promise<UninstallOutcome>(resolve => {
      timer = setTimeout(() => resolve({ status: 'uncertain', reason: UNCERTAIN_UNINSTALL_REASON }), waitMs)
    })

    try {
      agentSocket.send(encodeFrame(FRAME.uninstall, 0, JSON.stringify({ id: requestId })))
    } catch {
      clearTimeout(timer)
      this.uninstallWaiters.delete(requestId)
      await this.ctx.storage.delete(UNINSTALL)
      return { status: 'offline' }
    }

    try {
      const outcome = await Promise.race([resultPromise, timeoutPromise])
      if (outcome.status === 'uncertain') {
        const current = await this.ctx.storage.get<PendingUninstall>(UNINSTALL)
        if (current?.requestId === requestId && current.serverId === serverId) {
          if (current.state === 'ok') return { status: 'ok' }
          if (current.state === 'failed') return { status: 'failed', reason: current.reason ?? 'Agent gagal mencopot dirinya sendiri.' }
          if (current.state === 'pending') {
            await this.ctx.storage.put(UNINSTALL, { ...current, state: 'lost', reason: outcome.reason } satisfies PendingUninstall)
          }
        }
      }
      return outcome
    } finally {
      clearTimeout(timer)
      this.uninstallWaiters.delete(requestId)
    }
  }

  /** One-shot lookup of a persisted uninstall result (used if the relay restarted while waiting). */
  async uninstallStatus(serverId: number, requestId: string): Promise<UninstallOutcome> {
    const pending = await this.ctx.storage.get<PendingUninstall>(UNINSTALL)
    if (!pending || pending.serverId !== serverId || pending.requestId !== requestId) {
      return { status: 'uncertain', reason: UNCERTAIN_UNINSTALL_REASON }
    }
    if (pending.state === 'ok') return { status: 'ok' }
    if (pending.state === 'failed') return { status: 'failed', reason: pending.reason ?? 'Agent gagal mencopot dirinya sendiri.' }
    return { status: 'uncertain', reason: pending.reason ?? UNCERTAIN_UNINSTALL_REASON }
  }

  private async handleUninstallReply(attachment: AgentAttachment, raw: unknown) {
    const pending = await this.ctx.storage.get<PendingUninstall>(UNINSTALL)
    if (!pending || pending.state !== 'pending') return
    if (pending.serverId !== attachment.serverId) return
    if (pending.connId !== (attachment.connId ?? '')) return
    const body = raw && typeof raw === 'object' ? raw as { id?: unknown; state?: unknown; reason?: unknown } : null
    if (!body || body.id !== pending.requestId) return
    if (body.state === 'ok') {
      await this.ctx.storage.put(UNINSTALL, { ...pending, state: 'ok' } satisfies PendingUninstall)
      this.resolveUninstallWaiter(pending.requestId, { status: 'ok' })
    } else if (body.state === 'failed') {
      const reason = typeof body.reason === 'string' && body.reason.length > 0 && body.reason.length <= 300
        ? body.reason
        : 'Agent gagal mencopot dirinya sendiri.'
      await this.ctx.storage.put(UNINSTALL, { ...pending, state: 'failed', reason } satisfies PendingUninstall)
      this.resolveUninstallWaiter(pending.requestId, { status: 'failed', reason })
    }
  }

  private watch() {
    return this.ctx.storage.get<Watch>(WATCH)
  }

  /** Sends a self-update request (`FRAME.update`, no URL) if the connected agent advertised `self_update`. */
  async requestUpdate(toVersion: string): Promise<boolean> {
    if (await this.isUninstalling()) return false
    const agentSocket = this.agent()
    if (!agentSocket) return false
    const attachment = attachmentOf<AgentAttachment>(agentSocket)
    if (!agentSupportsSelfUpdate(attachment?.hello)) return false
    try {
      agentSocket.send(encodeFrame(FRAME.update, 0, JSON.stringify({ to: toVersion })))
      return true
    } catch {
      return false
    }
  }

  /** Whether an agent is connected, what it said in its hello, its latest metrics, and whether uninstall is in flight. */
  async status(): Promise<{ connected: boolean; hello: AgentHello | null; metrics: Metrics | null; uninstalling: boolean }> {
    const agentSocket = this.agent()
    const attachment = agentSocket ? attachmentOf<AgentAttachment>(agentSocket)! : null
    return {
      connected: !!attachment,
      hello: attachment?.hello ?? null,
      metrics: attachment?.metrics ?? null,
      uninstalling: await this.isUninstalling(),
    }
  }

  private async agentMessage(socket: WebSocket, attachment: AgentAttachment, message: ArrayBuffer) {
    const frame = decodeFrame(message)
    if (!frame) return socket.close(CLOSE.badFrame, 'Frame tidak dikenal')
    if (frame.type === FRAME.hello) {
      const body = frameJson(frame)
      const hello = parseHello(body)
      if (!hello) return socket.close(CLOSE.badFrame, 'Hello tidak valid')
      const kept = parseHelloSessions(body)
      socket.serializeAttachment({ ...attachment, hello, ...(kept ? { keeps: true as const } : {}) } satisfies AgentAttachment)
      for (const id of kept ?? []) {
        const session = this.sessions.get(id)
        // One that ended while the agent was away (closed by an admin, idle) is hung up now.
        if (session) this.toAgent(FRAME.resume, id, JSON.stringify({ from: this.output(id).total, cols: session.cols, rows: session.rows }))
        else this.toAgent(FRAME.close, id)
      }
      await this.endAgentSessions([...this.sessions.values()].filter(session => !kept?.includes(session.sessionId)))
      await database(this.env).serversAgentSeen(attachment.serverId, hello, [...this.sessions.keys()])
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
      const session = this.sessions.get(frame.session)
      if (!session) return this.toAgent(FRAME.close, frame.session) // a session this relay no longer has
      this.keepOutput(frame.session, frame.payload)
      try { this.pages.get(frame.session)?.send(frame.payload) } catch { /* the page is closing */ }
      const recording = this.recording(session)
      this.record(recording, frame.session, 'o', recording.decoder.decode(frame.payload, { stream: true }))
    } else if (frame.type === FRAME.resume) {
      const session = this.sessions.get(frame.session)
      const at = (frameJson(frame) as { at?: unknown } | null)?.at
      if (session && typeof at === 'number' && Number.isSafeInteger(at) && at >= 0) this.agentResumed(session, at)
    } else if (frame.type === FRAME.info) {
      const session = this.sessions.get(frame.session)
      if (!session || session.linuxUser === 'root') return
      const groups = parsePrivilegedGroups(frameJson(frame))
      if (groups !== null) await database(this.env).serversSessionGroups(frame.session, groups)
    } else if (frame.type === FRAME.update) {
      const body = frameJson(frame) as { state?: unknown; to?: unknown; reason?: unknown } | null
      const state = body?.state
      const to = typeof body?.to === 'string' && body.to.length > 0 && body.to.length <= 40 ? body.to : undefined
      const reason = typeof body?.reason === 'string' && body.reason.length > 0 && body.reason.length <= 300 ? body.reason : null
      if (state === 'restarting') await database(this.env).serversReportUpdate(attachment.serverId, 'restarting', null, to)
      else if (state === 'ok') await database(this.env).serversReportUpdate(attachment.serverId, 'succeeded', null, to)
      else if (state === 'failed') await database(this.env).serversReportUpdate(attachment.serverId, 'failed', reason ?? 'Pembaruan agent gagal.', to)
    } else if (frame.type === FRAME.uninstall) {
      await this.handleUninstallReply(attachment, frameJson(frame))
    } else if (frame.type === FRAME.exit) {
      const session = this.sessions.get(frame.session)
      if (!session) return
      const body = frameJson(frame) as { code?: unknown; reason?: unknown } | null
      const code = Number(body?.code ?? -1)
      const reason = typeof body?.reason === 'string' && body.reason.length > 0 && body.reason.length <= 200 ? body.reason : undefined
      this.tell(frame.session, { t: 'exit', code, ...(reason ? { reason } : {}) })
      await this.endSessions([session], 1000, 'Sesi selesai', 'exit', false)
    }
  }

  /** The agent continues a session: its output goes on at byte `at`, later than what this relay has when some is lost. */
  private agentResumed(session: Session, at: number) {
    const { sessionId } = session
    if (at !== this.output(sessionId).total) {
      this.outputs.set(sessionId, { chunks: [], size: 0, total: at, changed: true })
      this.tell(sessionId, { t: 'resumed', at, replay: 0, reset: true })
      this.record(this.recording(session), sessionId, 'o', '\r\n[Sebagian output hilang saat koneksi terputus]\r\n')
    }
    this.store({ ...this.sessions.get(sessionId)!, agentLostAt: null })
    this.tell(sessionId, { t: 'agent', connected: true })
  }

  /** An agent that had said hello and was not replaced is now offline. */
  private async agentGone(socket: WebSocket) {
    const attachment = attachmentOf<AgentAttachment>(socket)
    if (!attachment || attachment.ended || !attachment.hello) return
    socket.serializeAttachment({ ...attachment, ended: true } satisfies AgentAttachment)
    await this.markUninstallLost(attachment.connId)
    if (!attachment.keeps) await this.endAgentSessions()
    await this.agentLost(attachment.serverId)
  }

  /** The agent is gone; sessions left wait for it. The server is offline, and down if it stays away for DOWN_AFTER_MS. */
  private async agentLost(serverId: number) {
    this.holdSessions()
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

  private async acceptTerminal(session: Session): Promise<Response> {
    const { sessionId, cols, rows, linuxUser } = session
    const agentSocket = this.agent()
    if (!agentSocket) {
      await database(this.env).serversEndSessions([sessionId], 'agent_lost')
      return new Response(null, { status: 409 })
    }
    // Never send a non-root open frame to an agent that did not advertise support in hello:
    // older agents ignore unknown fields and open a root shell.
    if (linuxUser !== 'root' && !agentSupportsLinuxUser(attachmentOf<AgentAttachment>(agentSocket)?.hello)) {
      await database(this.env).serversEndSessions([sessionId], 'closed')
      return new Response('Agent di server ini belum mendukung akun Linux non-root. Minta admin memperbarui agent di server ini terlebih dahulu.', { status: 409 })
    }
    this.store(session)
    const { client } = this.openPage(sessionId)
    const openPayload = linuxUser === 'root' ? { cols, rows } : { cols, rows, user: linuxUser }
    this.toAgent(FRAME.open, sessionId, JSON.stringify(openPayload))
    const header = { version: 2, width: cols, height: rows, timestamp: Math.floor(session.startedAt / 1000), env: { TERM: 'xterm-256color' } }
    this.recording(session).lines.push(JSON.stringify(header))
    await this.scheduleAlarm()
    // The right to this session may have gone between the Worker's claim and now, when nothing here could be closed yet.
    await this.endRevoked()
    return new Response(null, { status: 101, webSocket: client })
  }

  private openPage(sessionId: number) {
    const pair = new WebSocketPair()
    pair[1].serializeAttachment({ kind: 'terminal', sessionId } satisfies TerminalAttachment)
    this.ctx.acceptWebSocket(pair[1], [TERMINAL])
    this.pages.set(sessionId, pair[1])
    return { client: pair[0], page: pair[1] }
  }

  /** The session's page, if it has one, no longer shows it. */
  private closePage(sessionId: number, code: number, reason: string) {
    const page = this.pages.get(sessionId)
    if (!page) return
    this.pages.delete(sessionId)
    page.serializeAttachment({ kind: 'terminal', sessionId, ended: true } satisfies TerminalAttachment)
    try { page.close(code, reason) } catch { /* already closed */ }
  }

  private tell(sessionId: number, event: TerminalEvent) {
    try { this.pages.get(sessionId)?.send(JSON.stringify(event)) } catch { /* closing */ }
  }

  /**
   * A page comes back to its session, detached or still held by a socket that died unnoticed (which it replaces). It
   * gets the output after its first `received` bytes, or all that is kept when it has none or too little is kept.
   */
  private async resumeTerminal(sessionId: number, login: string, size: { cols: number; rows: number }, received: number | null): Promise<Response> {
    const session = this.sessions.get(sessionId)
    if (!session || session.login !== login) return new Response(null, { status: 404 })
    this.closePage(sessionId, TERMINAL_CLOSE.takenOver, 'Sesi dilanjutkan di koneksi lain')
    this.store({ ...session, detachedAt: null })
    const { client, page } = this.openPage(sessionId)

    const output = this.output(sessionId)
    const first = output.total - output.size
    const reset = received === null || !(received >= first && received <= output.total)
    let replay = joined(output)
    if (!reset) replay = replay.subarray(received - first)
    // Older output is gone: start at a line, not inside a character or an escape sequence.
    else if (first > 0) replay = replay.subarray(replay.indexOf(10) + 1)
    this.tell(sessionId, { t: 'resumed', at: output.total - replay.length, replay: replay.length, reset })
    if (replay.length) page.send(replay)
    if (session.agentLostAt !== null) this.tell(sessionId, { t: 'agent', connected: false })
    this.resize(sessionId, size)
    await this.scheduleAlarm()
    return new Response(null, { status: 101, webSocket: client })
  }

  /** The running sessions that login session (its hash) may resume, newest first. */
  resumable(login: string): ResumableSession[] {
    return [...this.sessions.values()].filter(session => session.login === login)
      .map(({ sessionId, startedAt, lastInput, linuxUser }) => ({ id: sessionId, startedAt, lastInput, connected: this.pages.has(sessionId), linux_user: linuxUser }))
      .sort((a, b) => b.id - a.id)
  }

  private terminalMessage(sessionId: number, message: string | ArrayBuffer) {
    const session = this.sessions.get(sessionId)
    if (!session) return
    if (typeof message !== 'string') {
      // Input for a shell out of reach is dropped, never sent later: the page says so.
      if (message.byteLength > MAX_INPUT || session.agentLostAt !== null) return
      this.sessions.set(sessionId, { ...session, lastInput: Date.now() })
      this.saveSoon(sessionId)
      this.toAgent(FRAME.data, sessionId, new Uint8Array(message))
      return
    }
    let control: { t?: unknown; cols?: unknown; rows?: unknown } | null = null
    try { control = JSON.parse(message) } catch { return }
    const size = control?.t === 'resize' ? parseSize(control.cols, control.rows) : null
    if (size) this.resize(sessionId, size)
  }

  /** Sets the terminal's size; an agent that is away gets it when it resumes the session. */
  private resize(sessionId: number, size: { cols: number; rows: number }) {
    const session = { ...this.sessions.get(sessionId)!, ...size }
    this.sessions.set(sessionId, session)
    this.saveSoon(sessionId)
    this.toAgent(FRAME.resize, sessionId, JSON.stringify(size))
    this.record(this.recording(session), sessionId, 'r', `${size.cols}x${size.rows}`)
  }

  // ---- What is kept of a session

  private store(session: Session) {
    this.sessions.set(session.sessionId, session)
    this.ctx.storage.kv.put(SESSION + session.sessionId, session)
  }

  private saveSoon(sessionId: number) {
    if (!this.saves.has(sessionId)) this.saves.set(sessionId, setTimeout(() => this.save(sessionId), SAVE_MS))
  }

  private cancelSave(sessionId: number) {
    clearTimeout(this.saves.get(sessionId))
    this.saves.delete(sessionId)
  }

  /**
   * Saves the session, its output, and its recording together: after a restart the agent sends the output again from
   * the saved byte on, and it must be neither missing from the recording nor in it twice.
   */
  private save(sessionId: number) {
    this.cancelSave(sessionId)
    const session = this.sessions.get(sessionId)
    if (!session) return
    const recording = this.recording(session)
    void this.writeChunk(sessionId, recording)
    this.store({ ...session, chunks: recording.next, recorded: recording.total })
    const output = this.output(sessionId)
    if (!output.changed) return
    const bytes = joined(output)
    Object.assign(output, { chunks: [bytes], size: bytes.length, changed: false })
    this.ctx.storage.kv.put(OUTPUT + sessionId, { total: output.total, bytes } satisfies SavedOutput)
  }

  private output(sessionId: number): Output {
    let output = this.outputs.get(sessionId)
    if (!output) {
      const saved = this.ctx.storage.kv.get<SavedOutput>(OUTPUT + sessionId)
      output = { chunks: saved ? [saved.bytes] : [], size: saved?.bytes.length ?? 0, total: saved?.total ?? 0, changed: false }
      this.outputs.set(sessionId, output)
    }
    return output
  }

  private keepOutput(sessionId: number, payload: Uint8Array) {
    const output = this.output(sessionId)
    output.chunks.push(payload)
    output.size += payload.length
    output.total += payload.length
    output.changed = true
    while (output.size > OUTPUT_BYTES) {
      const first = output.chunks[0]
      const drop = Math.min(first.length, output.size - OUTPUT_BYTES)
      if (drop === first.length) output.chunks.shift()
      else output.chunks[0] = first.subarray(drop)
      output.size -= drop
    }
    this.saveSoon(sessionId)
  }

  // ---- Recordings

  /** The session's recording buffer; after a restart it continues from the chunk count kept with the session. */
  private recording(session: Session): Recording {
    let recording = this.recordings.get(session.sessionId)
    if (!recording) {
      recording = {
        lines: [], bytes: 0, next: session.chunks, total: session.recorded, startedAt: session.startedAt,
        stopped: session.recorded >= RECORDING_MAX_BYTES, decoder: new TextDecoder(), writing: Promise.resolve(),
      }
      this.recordings.set(session.sessionId, recording)
    }
    return recording
  }

  private record(recording: Recording, sessionId: number, type: 'o' | 'r', data: string) {
    this.addLine(recording, type, data)
    if (recording.bytes >= FLUSH_BYTES) this.save(sessionId)
    else if (recording.lines.length) this.saveSoon(sessionId)
  }

  private addLine(recording: Recording, type: 'o' | 'r', data: string) {
    if (recording.stopped || !data) return
    let line = JSON.stringify([Math.round(Date.now() - recording.startedAt) / 1000, type, data])
    if (recording.total + line.length > RECORDING_MAX_BYTES) {
      recording.stopped = true
      line = JSON.stringify([Math.round(Date.now() - recording.startedAt) / 1000, 'o', '\r\n[Rekaman berhenti: batas 50 MB tercapai]\r\n'])
    }
    recording.lines.push(line)
    recording.bytes += line.length + 1
    recording.total += line.length + 1
  }

  /** Writes the buffered lines as the next chunk; chunks of one session are written one after another. */
  private writeChunk(sessionId: number, recording: Recording): Promise<void> {
    if (recording.lines.length) {
      const key = recordingPrefix(sessionId) + String(recording.next++).padStart(6, '0')
      const body = recording.lines.join('\n') + '\n'
      recording.lines = []
      recording.bytes = 0
      recording.writing = recording.writing
        .then(() => this.env.RECORDINGS.put(key, body, { httpMetadata: { contentType: 'application/x-asciicast' } }))
        .then(() => undefined, error => console.error('servers: recording chunk not written', key, error))
    }
    return recording.writing
  }

  // ---- The end of a session

  /**
   * Ends sessions: closes their pages, writes what is left of their recordings, records how they ended, and (unless the
   * agent is gone or the shell already exited) tells the agent to hang up their shells.
   */
  private async endSessions(sessions: Session[], code: number, reason: string, end: SessionEnd, hangUp = end !== 'agent_lost') {
    const ids: number[] = []
    const written: Promise<void>[] = []
    for (const { sessionId } of sessions) {
      const session = this.sessions.get(sessionId)
      if (!session) continue // already ended
      const recording = this.recording(session)
      this.addLine(recording, 'o', recording.decoder.decode())
      written.push(this.writeChunk(sessionId, recording))
      this.closePage(sessionId, code, reason)
      this.cancelSave(sessionId)
      this.sessions.delete(sessionId)
      this.outputs.delete(sessionId)
      this.recordings.delete(sessionId)
      this.ctx.storage.kv.delete(SESSION + sessionId)
      this.ctx.storage.kv.delete(OUTPUT + sessionId)
      ids.push(sessionId)
      if (hangUp) this.toAgent(FRAME.close, sessionId)
    }
    await Promise.all(written)
    if (ids.length) await database(this.env).serversEndSessions(ids, end)
  }

  /**
   * Closes running sessions: an admin asked, or (`revoked`) whoever opened them lost the right to. Ones this relay does
   * not hold are only recorded as ended.
   */
  async closeSessions(ids: number[], revoked = false) {
    const held = ids.flatMap(id => this.sessions.get(id) ?? [])
    const others = ids.filter(id => !this.sessions.has(id))
    await this.endSessions(held, revoked ? TERMINAL_CLOSE.revoked : TERMINAL_CLOSE.forced, revoked ? 'Akses berakhir' : 'Ditutup oleh admin', 'forced')
    if (others.length) await database(this.env).serversEndSessions(others, 'forced')
  }

  /**
   * Closes the sessions held here that may no longer run. Db closes them itself as soon as a right is lost (`afterWrite`
   * in plugin.ts); this finds what it could not: a session that just started, a failed call, a login that expired.
   */
  private async endRevoked() {
    if (!this.sessions.size) return
    const ids = await database(this.env).serversWithoutRights([...this.sessions.keys()])
    if (ids.length) await this.closeSessions(ids, true)
  }

  /** The alarm rings at the earliest deadline of the running sessions (`alarm` below), or of the agent's watch. */
  private async scheduleAlarm() {
    const deadlines = [...this.sessions.values()].map(session => Math.min(
      session.startedAt + session.maxMs, session.lastInput + session.idleMs,
      (session.detachedAt ?? Infinity) + RESUME_MS, (session.agentLostAt ?? Infinity) + RESUME_MS))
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
    const due = (deadline: (session: Session) => number) => [...this.sessions.values()].filter(session => now >= deadline(session))
    await this.endSessions(due(session => session.startedAt + session.maxMs), TERMINAL_CLOSE.max, 'Batas lama sesi tercapai', 'max')
    await this.endSessions(due(session => session.lastInput + session.idleMs), TERMINAL_CLOSE.idle, 'Sesi tidak aktif terlalu lama', 'idle')
    await this.endSessions(due(session => (session.detachedAt ?? Infinity) + RESUME_MS), 1000, 'Ditutup', 'closed')
    await this.endAgentSessions(due(session => (session.agentLostAt ?? Infinity) + RESUME_MS))
    await this.endRevoked()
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
      this.terminalMessage(attachment.sessionId, message)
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
    if (attachment?.kind === 'agent') return this.agentGone(socket)
    if (attachment?.kind !== 'terminal' || attachment.ended) return
    const session = this.sessions.get(attachment.sessionId)
    if (!session) return
    if (left) return this.endSessions([session], 1000, 'Ditutup', 'closed')
    socket.serializeAttachment({ ...attachment, ended: true } satisfies TerminalAttachment)
    this.pages.delete(session.sessionId)
    this.store({ ...session, detachedAt: Date.now() })
    await this.scheduleAlarm()
  }
}
