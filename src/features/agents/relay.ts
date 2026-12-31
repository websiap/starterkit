// One Durable Object per Beszel agent (keyed by token SHA-256 hash).
// Holds the agent WebSocket with the Hibernation API, sends CheckFingerprint
// immediately on connect, requests GetData every 60 s via alarm, decodes CBOR,
// and keeps the latest decoded report in memory + a compact summary in the
// socket attachment (guaranteed below the 2 KiB attachment limit).

import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { base64ToBytes } from './crypto'
import {
  AGENT_TAG,
  CLOSE,
  decodeAgentResponse,
  DEFAULT_DATA_CACHE_TIME_MS,
  encodeCheckFingerprintRequest,
  encodeGetDataRequest,
  HANDSHAKE_TIMEOUT_MS,
  MAX_ATTACHMENT_BYTES,
  POLL_INTERVAL_MS,
  RELAY_HEADERS,
  summarizeReport,
  type DecodedCombinedData,
  type DecodedFingerprint,
  type ReportSummary,
} from './contract'

type AgentAttachment = {
  tokenHash: string
  agentVersion: string
  verified: boolean
  connectedAt: string
  nextId: number
  pendingCheckId: number | null
  pendingDataId: number | null
  fingerprint: string | null
  hostInfo: { hostname?: string; port?: string; name?: string } | null
  connectCount: number
  pollCount: number
  reportCount: number
  alarmCount: number
  lastPayloadBytes: number | null
  lastReportAt: string | null
  lastAlarmAt: string | null
  lastError: string | null
  summary: ReportSummary | null
  ended?: true
}

export type RelayStatus = {
  connected: boolean
  verified: boolean
  agentVersion: string | null
  connectedAt: string | null
  fingerprint: string | null
  hostInfo: { hostname?: string; port?: string; name?: string } | null
  connectCount: number
  pollCount: number
  reportCount: number
  alarmCount: number
  lastPayloadBytes: number | null
  lastReportAt: string | null
  lastAlarmAt: string | null
  lastError: string | null
  attachmentBytes: number
  summary: ReportSummary | null
  latestReport: DecodedCombinedData | null
  nextAlarmAt: string | null
  lastClose: { code: number; reason: string; at: string } | null
}

const textEncoder = new TextEncoder()

function attachmentOf(socket: WebSocket): AgentAttachment | null {
  try {
    return (socket.deserializeAttachment() as AgentAttachment | null) ?? null
  } catch {
    return null
  }
}

function saveAttachment(socket: WebSocket, attachment: AgentAttachment): number {
  let candidate: AgentAttachment = attachment
  let bytes = textEncoder.encode(JSON.stringify(candidate)).byteLength
  if (bytes > MAX_ATTACHMENT_BYTES && candidate.summary) {
    // Never risk exceeding Cloudflare's 2 KiB WebSocket attachment limit.
    candidate = { ...candidate, summary: null }
    bytes = textEncoder.encode(JSON.stringify(candidate)).byteLength
  }
  socket.serializeAttachment(candidate)
  return bytes
}

export class AgentRelay extends DurableObject<Cloudflare.Env> {
  // Kept in memory only for the spike (survives while warm; compact summary in socket attachment survives hibernation).
  private latestReport: DecodedCombinedData | null = null
  private lastClose: { code: number; reason: string; at: string } | null = null
  private seenConnections = 0

  private activeSocket(): WebSocket | null {
    for (const socket of this.ctx.getWebSockets(AGENT_TAG)) {
      const att = attachmentOf(socket)
      if (att && !att.ended) return socket
    }
    return null
  }

  private closeExisting(code: number, reason: string) {
    for (const socket of this.ctx.getWebSockets(AGENT_TAG)) {
      const att = attachmentOf(socket)
      if (att) saveAttachment(socket, { ...att, ended: true })
      try { socket.close(code, reason) } catch { /* already closed */ }
    }
  }

  private sendBinary(socket: WebSocket, frame: Uint8Array): boolean {
    try {
      socket.send(frame)
      return true
    } catch {
      return false
    }
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }
    const tokenHash = request.headers.get(RELAY_HEADERS.tokenHash)
    const agentVersion = request.headers.get(RELAY_HEADERS.agentVersion)
    const signatureB64 = request.headers.get(RELAY_HEADERS.signature)
    if (!tokenHash || !agentVersion || !signatureB64) {
      return new Response('Missing relay handshake headers', { status: 400 })
    }

    const signature = base64ToBytes(signatureB64)
    this.closeExisting(CLOSE.replaced, 'Replaced by new connection')
    this.seenConnections += 1

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    const checkId = 1
    const attachment: AgentAttachment = {
      tokenHash,
      agentVersion,
      verified: false,
      connectedAt: new Date().toISOString(),
      nextId: 2,
      pendingCheckId: checkId,
      pendingDataId: null,
      fingerprint: null,
      hostInfo: null,
      connectCount: this.seenConnections,
      pollCount: 0,
      reportCount: 0,
      alarmCount: 0,
      lastPayloadBytes: null,
      lastReportAt: null,
      lastAlarmAt: null,
      lastError: null,
      summary: null,
    }
    saveAttachment(server, attachment)
    this.ctx.acceptWebSocket(server, [AGENT_TAG])

    // Send CheckFingerprint challenge immediately (signed with hub Ed25519 key in Worker).
    const frame = encodeCheckFingerprintRequest(signature, true, checkId)
    this.sendBinary(server, frame)
    await this.ctx.storage.setAlarm(Date.now() + HANDSHAKE_TIMEOUT_MS)

    return new Response(null, { status: 101, webSocket: client })
  }

  async status(): Promise<RelayStatus> {
    const socket = this.activeSocket()
    const att = socket ? attachmentOf(socket) : null
    const nextAlarm = await this.ctx.storage.getAlarm()
    const attachmentBytes = att ? textEncoder.encode(JSON.stringify(att)).byteLength : 0
    return {
      connected: !!socket,
      verified: att?.verified ?? false,
      agentVersion: att?.agentVersion ?? null,
      connectedAt: att?.connectedAt ?? null,
      fingerprint: att?.fingerprint ?? null,
      hostInfo: att?.hostInfo ?? null,
      connectCount: att?.connectCount ?? this.seenConnections,
      pollCount: att?.pollCount ?? 0,
      reportCount: att?.reportCount ?? 0,
      alarmCount: att?.alarmCount ?? 0,
      lastPayloadBytes: att?.lastPayloadBytes ?? null,
      lastReportAt: att?.lastReportAt ?? null,
      lastAlarmAt: att?.lastAlarmAt ?? null,
      lastError: att?.lastError ?? null,
      attachmentBytes,
      summary: att?.summary ?? null,
      latestReport: this.latestReport,
      nextAlarmAt: nextAlarm !== null ? new Date(nextAlarm).toISOString() : null,
      lastClose: this.lastClose,
    }
  }

  async pollNow(): Promise<{ sent: boolean; id?: number }> {
    const socket = this.activeSocket()
    const att = socket ? attachmentOf(socket) : null
    if (!socket || !att || !att.verified) return { sent: false }
    const id = att.nextId
    const sent = this.sendBinary(socket, encodeGetDataRequest({ cacheTimeMs: DEFAULT_DATA_CACHE_TIME_MS, includeDetails: true }, id))
    if (sent) {
      saveAttachment(socket, { ...att, nextId: id + 1, pendingDataId: id, pollCount: att.pollCount + 1 })
    }
    return sent ? { sent: true, id } : { sent: false }
  }

  async disconnect(reason = 'Disconnected by admin'): Promise<void> {
    this.closeExisting(CLOSE.disconnected, reason)
    await this.ctx.storage.deleteAlarm()
  }

  override async alarm(): Promise<void> {
    const socket = this.activeSocket()
    const att = socket ? attachmentOf(socket) : null
    if (!socket || !att) {
      await this.ctx.storage.deleteAlarm()
      return
    }
    const now = Date.now()
    if (!att.verified) {
      saveAttachment(socket, { ...att, ended: true, lastError: 'CheckFingerprint handshake timeout' })
      try { socket.close(CLOSE.handshakeTimeout, 'Handshake timeout') } catch { /* already closed */ }
      await this.ctx.storage.deleteAlarm()
      return
    }

    const id = att.nextId
    const sent = this.sendBinary(socket, encodeGetDataRequest({ cacheTimeMs: DEFAULT_DATA_CACHE_TIME_MS, includeDetails: true }, id))
    saveAttachment(socket, {
      ...att,
      nextId: id + 1,
      pendingDataId: sent ? id : att.pendingDataId,
      pollCount: sent ? att.pollCount + 1 : att.pollCount,
      alarmCount: att.alarmCount + 1,
      lastAlarmAt: new Date(now).toISOString(),
      lastError: sent ? att.lastError : 'Failed to send GetData on alarm',
    })
    if (sent) {
      await this.ctx.storage.setAlarm(now + POLL_INTERVAL_MS)
    } else {
      await this.ctx.storage.deleteAlarm()
    }
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const att = attachmentOf(socket)
    if (!att || att.ended) return
    if (typeof message === 'string') return

    let decoded
    try {
      decoded = decodeAgentResponse(message)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      saveAttachment(socket, { ...att, lastError: `CBOR decode error: ${msg}` })
      return
    }

    if (decoded.error) {
      saveAttachment(socket, { ...att, lastError: `Agent error: ${decoded.error}` })
      return
    }

    const payloadBytes = message.byteLength
    const now = Date.now()
    const nowIso = new Date(now).toISOString()

    // CheckFingerprint response
    if (!att.verified && (decoded.id === att.pendingCheckId || decoded.fingerprint)) {
      if (!decoded.fingerprint) {
        saveAttachment(socket, { ...att, lastError: 'Missing fingerprint in CheckFingerprint response' })
        return
      }
      await this.handleFingerprint(socket, att, decoded.fingerprint, now, nowIso)
      return
    }

    // GetData response
    if (decoded.systemData) {
      this.latestReport = decoded.systemData
      const summary = summarizeReport(decoded.systemData, payloadBytes, nowIso)
      saveAttachment(socket, {
        ...att,
        reportCount: att.reportCount + 1,
        lastPayloadBytes: payloadBytes,
        lastReportAt: nowIso,
        pendingDataId: decoded.id === att.pendingDataId ? null : att.pendingDataId,
        lastError: null,
        summary,
      })
    }
  }

  private async handleFingerprint(
    socket: WebSocket,
    att: AgentAttachment,
    fp: DecodedFingerprint,
    now: number,
    nowIso: string,
  ): Promise<void> {
    const recorded = await database(this.env).agentsRecordFingerprint(att.tokenHash, {
      fingerprint: fp.fingerprint,
      hostname: fp.hostname,
      port: fp.port,
      name: fp.name,
      agentVersion: att.agentVersion,
    })
    if (!recorded.ok) {
      saveAttachment(socket, { ...att, ended: true, lastError: recorded.error })
      try { socket.close(CLOSE.fingerprintMismatch, recorded.error) } catch { /* already closed */ }
      await this.ctx.storage.deleteAlarm()
      return
    }

    const dataId = att.nextId
    const sent = this.sendBinary(socket, encodeGetDataRequest({ cacheTimeMs: DEFAULT_DATA_CACHE_TIME_MS, includeDetails: true }, dataId))
    saveAttachment(socket, {
      ...att,
      verified: true,
      pendingCheckId: null,
      pendingDataId: sent ? dataId : null,
      nextId: dataId + 1,
      pollCount: sent ? att.pollCount + 1 : att.pollCount,
      fingerprint: fp.fingerprint,
      hostInfo: {
        ...(fp.hostname ? { hostname: fp.hostname } : {}),
        ...(fp.port ? { port: fp.port } : {}),
        ...(fp.name ? { name: fp.name } : {}),
      },
      lastReportAt: att.lastReportAt ?? null,
      lastError: sent ? null : `Failed to send initial GetData at ${nowIso}`,
    })
    await this.ctx.storage.setAlarm(now + POLL_INTERVAL_MS)
  }

  override async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    const att = attachmentOf(socket)
    this.lastClose = { code, reason, at: new Date().toISOString() }
    if (att && !att.ended) {
      saveAttachment(socket, { ...att, ended: true })
    }
    try { socket.close(code === 1005 || code === 1006 ? 1000 : code, reason) } catch { /* already closed */ }
    if (!this.activeSocket()) {
      await this.ctx.storage.deleteAlarm()
    }
  }

  override async webSocketError(socket: WebSocket, error: unknown): Promise<void> {
    const att = attachmentOf(socket)
    const msg = error instanceof Error ? error.message : String(error)
    if (att) {
      saveAttachment(socket, { ...att, ended: true, lastError: msg })
    }
    if (!this.activeSocket()) {
      await this.ctx.storage.deleteAlarm()
    }
  }
}
