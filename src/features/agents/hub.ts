// Single Durable Object holding ALL Beszel agent WebSockets (Hibernation API) with ONE alarm.
// No mutable instance state: every piece of routing, summary, and running 10-minute bucket state
// lives in each socket's attachment (kept under 2 KiB) and tags (`beszel-agent`, `sys:<id>`).

import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { notifyEvents, type AlertEvent } from '@/features/alerts/telegram'
import { base64ToBytes } from './crypto'
import {
  addSampleToBucket,
  AGENT_TAG,
  bucketStart,
  bucketToFlushRow,
  CLOSE,
  CONTAINER_ERRORS,
  CONTAINER_TIMEOUT_MS,
  decodeAgentResponse,
  DEFAULT_DATA_CACHE_TIME_MS,
  DOWN_AFTER_MS,
  encodeCheckFingerprintRequest,
  encodeGetDataRequest,
  HANDSHAKE_TIMEOUT_MS,
  HISTORY_RETENTION_SECONDS,
  HUB_HEADERS,
  MAX_ATTACHMENT_BYTES,
  mergeBucketSums,
  POLL_INTERVAL_MS,
  PURGE_INTERVAL_MS,
  serverTag,
  summarizeReport,
  type BucketSums,
  type ContainerView,
  type DecodedFingerprint,
  type FetchContainersResult,
  type HistoryFlushRow,
  type HubSummary,
} from './contract'

type AgentAttachment = {
  /** System id in agents_systems. */
  s: number
  /** Token SHA-256 hex digest. */
  t: string
  /** Agent semver from X-Beszel. */
  v: string
  /** True after CheckFingerprint succeeded and Db matched/pinned the fingerprint. */
  ok: boolean
  /** True after initial Details system facts have been synced to Db on this socket. */
  fs: boolean
  /** Connected timestamp in epoch ms. */
  ca: number
  /** Next CBOR request id. */
  nid: number
  /** Pending CheckFingerprint request id. */
  cid: number | null
  /** Pending GetData request id. */
  did: number | null
  /** Pinned fingerprint once verified. */
  fp: string | null
  /** GetData polls sent on this socket. */
  pc: number
  /** GetData reports received on this socket. */
  rc: number
  /** Last report received timestamp in epoch ms. */
  lr: number | null
  /** Short last error message. */
  err?: string
  /** Compact summary of the newest report. */
  sum: HubSummary | null
  /** Running sums for the current 10-minute bucket. */
  bkt: BucketSums | null
  /** True once this socket's server has been marked down due to 3 min without a report. */
  dn?: true
  /** True once this socket is replaced, closed, or rejected. */
  end?: true
}

export type HubSystemStatus = {
  systemId: number
  connected: boolean
  verified: boolean
  factsSynced: boolean
  agentVersion: string | null
  connectedAt: string | null
  fingerprint: string | null
  pollCount: number
  reportCount: number
  lastReportAt: string | null
  lastError: string | null
  attachmentBytes: number
  summary: HubSummary | null
  bucket: BucketSums | null
  nextAlarmAt: string | null
}

const NEXT_POLL_KEY = 'nextPollAt'
const PENDING_DOWN_KEY = 'pendingDown'
const PENDING_BUCKETS_KEY = 'pendingBuckets'
const LAST_PURGE_KEY = 'lastPurgeAt'
const textEncoder = new TextEncoder()

type PendingBucketEntry = {
  s: number
  bkt: BucketSums
  lr?: number
}

function pendingBucketKey(systemId: number, bucket: number): string {
  return `${systemId}:${bucket}`
}

type PendingDownEntry = {
  /** Last known report or seen timestamp (epoch ms). */
  ls: number
  /** Epoch ms when the server should be marked down if still unreported. */
  due: number
}

function normalizePendingEntry(value: unknown): PendingDownEntry | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { ls: value, due: value + DOWN_AFTER_MS }
  }
  if (
    value
    && typeof value === 'object'
    && typeof (value as PendingDownEntry).ls === 'number'
    && Number.isFinite((value as PendingDownEntry).ls)
    && typeof (value as PendingDownEntry).due === 'number'
    && Number.isFinite((value as PendingDownEntry).due)
  ) {
    return { ls: (value as PendingDownEntry).ls, due: (value as PendingDownEntry).due }
  }
  return null
}

function nextTickAt(now: number): number {
  return (Math.floor(now / POLL_INTERVAL_MS) + 1) * POLL_INTERVAL_MS
}

function byteLength(att: AgentAttachment): number {
  return textEncoder.encode(JSON.stringify(att)).byteLength
}

function attachmentOf(socket: WebSocket): AgentAttachment | null {
  try {
    return (socket.deserializeAttachment() as AgentAttachment | null) ?? null
  } catch {
    return null
  }
}

function shortError(message: string): string {
  return message.slice(0, 120)
}

function round2Num(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

function saveAttachment(socket: WebSocket, attachment: AgentAttachment): number {
  let candidate: AgentAttachment = attachment.err
    ? { ...attachment, err: shortError(attachment.err) }
    : attachment
  let bytes = byteLength(candidate)
  if (bytes > MAX_ATTACHMENT_BYTES && candidate.err) {
    const { err: _dropped, ...rest } = candidate
    candidate = rest
    bytes = byteLength(candidate)
  }
  if (bytes > MAX_ATTACHMENT_BYTES && candidate.sum) {
    candidate = {
      ...candidate,
      sum: {
        ...candidate.sum,
        hostname: candidate.sum.hostname.slice(0, 24),
        ...(candidate.sum.os ? { os: candidate.sum.os.slice(0, 20) } : {}),
      },
    }
    bytes = byteLength(candidate)
  }
  if (bytes > MAX_ATTACHMENT_BYTES && candidate.sum) {
    // Keep routing fields and running bucket sums even under extreme payload pressure.
    candidate = { ...candidate, sum: null }
    bytes = byteLength(candidate)
  }
  socket.serializeAttachment(candidate)
  return bytes
}

function toStatus(att: AgentAttachment | null, systemId: number, nextAlarm: number | null): HubSystemStatus {
  return {
    systemId,
    connected: att !== null && !att.end,
    verified: att?.ok ?? false,
    factsSynced: att?.fs ?? false,
    agentVersion: att?.v ?? null,
    connectedAt: att ? new Date(att.ca).toISOString() : null,
    fingerprint: att?.fp ?? null,
    pollCount: att?.pc ?? 0,
    reportCount: att?.rc ?? 0,
    lastReportAt: att?.lr !== null && att?.lr !== undefined ? new Date(att.lr).toISOString() : null,
    lastError: att?.err ?? null,
    attachmentBytes: att ? byteLength(att) : 0,
    summary: att?.sum ?? null,
    bucket: att?.bkt ?? null,
    nextAlarmAt: nextAlarm !== null ? new Date(nextAlarm).toISOString() : null,
  }
}

export class AgentHub extends DurableObject<Cloudflare.Env> {
  // Cold-start flag only: resets to false on every deploy/restart/eviction so the next alarm
  // or status read reconciles any `up` server in Db whose socket vanished without a close event.
  private reconciled = false
  // Transient per-request waiters for on-demand container fetches (scoped to one active RPC call;
  // nothing relies on this surviving hibernation between requests).
  private containerWaiters = new Map<string, {
    systemId: number
    resolve: (result: FetchContainersResult) => void
    timer: ReturnType<typeof setTimeout>
  }>()

  private rejectContainerWaiters(systemId: number, result: FetchContainersResult): void {
    for (const [key, waiter] of this.containerWaiters.entries()) {
      if (waiter.systemId !== systemId) continue
      clearTimeout(waiter.timer)
      this.containerWaiters.delete(key)
      waiter.resolve(result)
    }
  }

  private activeSockets(tag = AGENT_TAG): Array<{ socket: WebSocket; att: AgentAttachment }> {
    const out: Array<{ socket: WebSocket; att: AgentAttachment }> = []
    for (const socket of this.ctx.getWebSockets(tag)) {
      const att = attachmentOf(socket)
      if (att && !att.end) out.push({ socket, att })
    }
    return out
  }

  private activeSocketFor(systemId: number): { socket: WebSocket; att: AgentAttachment } | null {
    return this.activeSockets(serverTag(systemId))[0] ?? null
  }

  private closeSocketsFor(systemId: number, code: number, reason: string): void {
    this.rejectContainerWaiters(systemId, {
      ok: false,
      error: 'disconnected',
      message: CONTAINER_ERRORS.disconnected,
    })
    for (const socket of this.ctx.getWebSockets(serverTag(systemId))) {
      const att = attachmentOf(socket)
      if (att && !att.end) saveAttachment(socket, { ...att, end: true })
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

  private async readPendingDown(): Promise<Record<string, PendingDownEntry>> {
    const raw = (await this.ctx.storage.get<Record<string, unknown>>(PENDING_DOWN_KEY)) ?? {}
    const out: Record<string, PendingDownEntry> = {}
    for (const [key, value] of Object.entries(raw)) {
      const normalized = normalizePendingEntry(value)
      if (normalized) out[key] = normalized
    }
    return out
  }

  private async savePendingDown(map: Record<string, PendingDownEntry>): Promise<void> {
    if (Object.keys(map).length === 0) {
      await this.ctx.storage.delete(PENDING_DOWN_KEY)
    } else {
      await this.ctx.storage.put(PENDING_DOWN_KEY, map)
    }
  }

  private async trackPendingDown(systemId: number, lastSeenMs: number): Promise<void> {
    if (this.activeSocketFor(systemId)) return
    const map = await this.readPendingDown()
    map[String(systemId)] = { ls: lastSeenMs, due: lastSeenMs + DOWN_AFTER_MS }
    await this.savePendingDown(map)
  }

  private async clearPendingDown(systemId: number): Promise<void> {
    const map = await this.readPendingDown()
    const key = String(systemId)
    if (!(key in map)) return
    delete map[key]
    await this.savePendingDown(map)
  }

  /**
   * Finds any server still marked `up` in Db with no active verified socket and no pendingDown entry
   * (e.g. its socket vanished during a deploy, restart, or DO eviction without firing close/error).
   * Runs once per DO wake-up (read-only RPC to Db, zero Db writes).
   */
  private async reconcileUpSystems(now: number): Promise<Record<string, PendingDownEntry>> {
    const pendingDown = await this.readPendingDown()
    if (this.reconciled) return pendingDown

    const verifiedIds = new Set<number>()
    for (const { att } of this.activeSockets()) {
      if (att.ok) verifiedIds.add(att.s)
    }

    const upSystems = await database(this.env).agentsListUpSystems()
    let changed = false
    for (const row of upSystems) {
      const key = String(row.id)
      if (verifiedIds.has(row.id) || key in pendingDown) continue
      const parsedLastSeen = row.last_seen_at ? Date.parse(row.last_seen_at) : NaN
      const ls = Number.isFinite(parsedLastSeen) ? parsedLastSeen : now
      // Give a 3-minute grace window from discovery so normal deploys (10 s agent reconnect)
      // never cause false downs while truly vanished agents still transition to down.
      pendingDown[key] = { ls, due: now + DOWN_AFTER_MS }
      changed = true
    }

    if (changed) {
      await this.savePendingDown(pendingDown)
    }
    this.reconciled = true
    return pendingDown
  }

  private dispatchAlerts(events: AlertEvent[]): void {
    if (events.length === 0) return
    // Fire outside the Db write lock via waitUntil so Telegram latency/failure never blocks polling.
    this.ctx.waitUntil(notifyEvents(this.env, events))
  }

  private async readPendingBuckets(): Promise<Record<string, PendingBucketEntry>> {
    return (await this.ctx.storage.get<Record<string, PendingBucketEntry>>(PENDING_BUCKETS_KEY)) ?? {}
  }

  private async savePendingBuckets(map: Record<string, PendingBucketEntry>): Promise<void> {
    if (Object.keys(map).length === 0) {
      await this.ctx.storage.delete(PENDING_BUCKETS_KEY)
    } else {
      await this.ctx.storage.put(PENDING_BUCKETS_KEY, map)
    }
  }

  /** Moves a bucket out of a closing/replaced/rolled socket attachment into durable staging. */
  private async stageBucket(systemId: number, bkt: BucketSums | null, lastReportMs: number | null): Promise<void> {
    if (!bkt || bkt.n <= 0) return
    const map = await this.readPendingBuckets()
    const key = pendingBucketKey(systemId, bkt.b)
    const existing = map[key]
    map[key] = {
      s: systemId,
      bkt: mergeBucketSums(existing?.bkt ?? null, bkt),
      ...(lastReportMs !== null ? { lr: Math.max(existing?.lr ?? 0, lastReportMs) } : existing?.lr ? { lr: existing.lr } : {}),
    }
    await this.savePendingBuckets(map)
  }

  private async dropBucketsFor(systemId: number): Promise<void> {
    const map = await this.readPendingBuckets()
    let changed = false
    for (const [key, entry] of Object.entries(map)) {
      if (entry.s === systemId) {
        delete map[key]
        changed = true
      }
    }
    if (changed) await this.savePendingBuckets(map)
  }

  /**
   * Flushes all finished buckets (`bucket < currentBucket`) from both `pendingBuckets` and
   * active socket attachments in ONE RPC call to Db. Stages socket buckets first so a failed
   * RPC never drops data and is retried on the next alarm tick.
   */
  private async flushFinishedBuckets(now: number): Promise<void> {
    const currentBucket = bucketStart(now)
    const pending = await this.readPendingBuckets()
    let stagedChanged = false

    // First stage any finished bucket sitting in an active socket attachment, and remember
    // which sockets had a bucket moved out so we only clear matching old buckets.
    const movedSockets: Array<{ socket: WebSocket; bucket: number }> = []
    for (const { socket, att } of this.activeSockets()) {
      if (!att.bkt || att.bkt.n <= 0 || att.bkt.b >= currentBucket) continue
      const key = pendingBucketKey(att.s, att.bkt.b)
      const existing = pending[key]
      pending[key] = {
        s: att.s,
        bkt: mergeBucketSums(existing?.bkt ?? null, att.bkt),
        ...(att.lr !== null ? { lr: Math.max(existing?.lr ?? 0, att.lr) } : existing?.lr ? { lr: existing.lr } : {}),
      }
      stagedChanged = true
      movedSockets.push({ socket, bucket: att.bkt.b })
    }

    if (stagedChanged) {
      await this.savePendingBuckets(pending)
      for (const { socket, bucket } of movedSockets) {
        const latest = attachmentOf(socket)
        if (latest && !latest.end && latest.bkt?.b === bucket) {
          saveAttachment(socket, { ...latest, bkt: null })
        }
      }
    }

    const finishedKeys: string[] = []
    const rows: HistoryFlushRow[] = []
    const lastSeenMap = new Map<number, number>()

    for (const [key, entry] of Object.entries(pending)) {
      if (entry.bkt.b >= currentBucket || entry.bkt.n <= 0) continue
      finishedKeys.push(key)
      rows.push(bucketToFlushRow(entry.s, entry.bkt))
      if (entry.lr !== undefined) {
        lastSeenMap.set(entry.s, Math.max(lastSeenMap.get(entry.s) ?? 0, entry.lr))
      }
    }

    if (rows.length === 0) return

    // Also include the latest report time of any active verified socket at this boundary.
    for (const { att } of this.activeSockets()) {
      if (att.ok && att.lr !== null) {
        lastSeenMap.set(att.s, Math.max(lastSeenMap.get(att.s) ?? 0, att.lr))
      }
    }

    const lastSeenEntries = [...lastSeenMap.entries()].map(([id, ms]) => ({
      id,
      lastSeenAt: new Date(ms).toISOString(),
    }))

    const lastPurgeAt = await this.ctx.storage.get<number>(LAST_PURGE_KEY)
    const shouldPurge = lastPurgeAt === undefined || now - lastPurgeAt >= PURGE_INTERVAL_MS
    const purgeBefore = shouldPurge ? currentBucket - HISTORY_RETENTION_SECONDS : null

    try {
      const result = await database(this.env).agentsFlushHistory(rows, lastSeenEntries, purgeBefore)
      this.dispatchAlerts(result.alerts)
    } catch (err) {
      console.error('Failed to flush agents history; keeping buckets for retry:', err)
      return
    }

    // Delete only the exact flushed keys (keeping any newer bucket staged during the await).
    const afterPending = await this.readPendingBuckets()
    let deleted = false
    for (const key of finishedKeys) {
      const current = afterPending[key]
      const flushed = pending[key]
      if (current && flushed && current.bkt.n === flushed.bkt.n && current.bkt.b === flushed.bkt.b) {
        delete afterPending[key]
        deleted = true
      }
    }
    if (deleted) await this.savePendingBuckets(afterPending)
    if (shouldPurge) await this.ctx.storage.put(LAST_PURGE_KEY, now)
  }

  private async scheduleNextAlarm(now = Date.now()): Promise<void> {
    const active = this.activeSockets()
    const pendingDown = await this.readPendingDown()
    const pendingEntries = Object.entries(pendingDown)
    const pendingBuckets = await this.readPendingBuckets()
    const hasPendingBuckets = Object.keys(pendingBuckets).length > 0
    if (active.length === 0 && pendingEntries.length === 0 && !hasPendingBuckets) {
      await this.ctx.storage.delete(NEXT_POLL_KEY)
      await this.ctx.storage.deleteAlarm()
      return
    }

    let hasVerified = false
    let earliest = Infinity
    for (const { att } of active) {
      if (att.ok) {
        hasVerified = true
      } else {
        earliest = Math.min(earliest, att.ca + HANDSHAKE_TIMEOUT_MS)
      }
    }

    if (hasVerified) {
      const stored = await this.ctx.storage.get<number>(NEXT_POLL_KEY)
      const nextPoll = stored !== undefined && stored > now ? stored : nextTickAt(now)
      if (stored !== nextPoll) await this.ctx.storage.put(NEXT_POLL_KEY, nextPoll)
      earliest = Math.min(earliest, nextPoll)
    } else {
      await this.ctx.storage.delete(NEXT_POLL_KEY)
    }

    for (const [, entry] of pendingEntries) {
      earliest = Math.min(earliest, entry.due)
    }

    if (hasPendingBuckets) {
      const nextBoundaryMs = (bucketStart(now) + 600) * 1000
      earliest = Math.min(earliest, nextBoundaryMs)
    }

    await this.ctx.storage.setAlarm(Math.max(now + 100, earliest))
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }
    const systemIdRaw = request.headers.get(HUB_HEADERS.systemId)
    const tokenHash = request.headers.get(HUB_HEADERS.tokenHash)
    const agentVersion = request.headers.get(HUB_HEADERS.agentVersion)
    const signatureB64 = request.headers.get(HUB_HEADERS.signature)
    const systemId = systemIdRaw ? Number(systemIdRaw) : NaN
    if (!Number.isSafeInteger(systemId) || systemId <= 0 || !tokenHash || !agentVersion || !signatureB64) {
      return new Response('Missing hub handshake headers', { status: 400 })
    }

    const signature = base64ToBytes(signatureB64)
    // Preserve any unfinished bucket from the socket being replaced before closing it.
    for (const existing of this.ctx.getWebSockets(serverTag(systemId))) {
      const att = attachmentOf(existing)
      if (att && !att.end && att.bkt && att.bkt.n > 0) {
        await this.stageBucket(att.s, att.bkt, att.lr)
      }
    }
    this.closeSocketsFor(systemId, CLOSE.replaced, 'Replaced by new connection')

    const now = Date.now()
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    const checkId = 1
    const attachment: AgentAttachment = {
      s: systemId,
      t: tokenHash,
      v: agentVersion,
      ok: false,
      fs: false,
      ca: now,
      nid: 2,
      cid: checkId,
      did: null,
      fp: null,
      pc: 0,
      rc: 0,
      lr: null,
      sum: null,
      bkt: null,
    }
    saveAttachment(server, attachment)
    this.ctx.acceptWebSocket(server, [AGENT_TAG, serverTag(systemId)])

    this.sendBinary(server, encodeCheckFingerprintRequest(signature, true, checkId))
    await this.scheduleNextAlarm(now)

    return new Response(null, { status: 101, webSocket: client })
  }

  async systemStatus(systemId: number): Promise<HubSystemStatus> {
    const nextAlarm = await this.ctx.storage.getAlarm()
    const active = this.activeSocketFor(systemId)
    return toStatus(active?.att ?? null, systemId, nextAlarm)
  }

  async listStatuses(): Promise<HubSystemStatus[]> {
    if (!this.reconciled) {
      const now = Date.now()
      const pendingBefore = Object.keys(await this.readPendingDown()).length
      const pendingAfter = await this.reconcileUpSystems(now)
      if (Object.keys(pendingAfter).length > pendingBefore) {
        await this.scheduleNextAlarm(now)
      }
    }
    const nextAlarm = await this.ctx.storage.getAlarm()
    return this.activeSockets().map(({ att }) => toStatus(att, att.s, nextAlarm))
  }

  async pollSystem(systemId: number): Promise<{ sent: boolean; id?: number }> {
    const active = this.activeSocketFor(systemId)
    if (!active || !active.att.ok) return { sent: false }
    const { socket, att } = active
    const id = att.nid
    const sent = this.sendBinary(socket, encodeGetDataRequest({ cacheTimeMs: DEFAULT_DATA_CACHE_TIME_MS, includeDetails: true }, id))
    if (sent) {
      saveAttachment(socket, { ...att, nid: id + 1, did: id, pc: att.pc + 1 })
    }
    return sent ? { sent: true, id } : { sent: false }
  }

  /**
   * Fetches the server's current Docker containers directly from its connected agent on demand.
   * Waits up to 10 seconds; containers are never stored in Db or socket attachments.
   */
  async fetchContainers(systemId: number, timeoutMs = CONTAINER_TIMEOUT_MS): Promise<FetchContainersResult> {
    const active = this.activeSocketFor(systemId)
    if (!active || !active.att.ok) {
      return { ok: false, error: 'disconnected', message: CONTAINER_ERRORS.disconnected }
    }
    const { socket, att } = active
    const id = att.nid
    const key = `${systemId}:${id}`
    const waitMs = Math.max(50, Math.min(timeoutMs, CONTAINER_TIMEOUT_MS))

    saveAttachment(socket, { ...att, nid: id + 1 })

    return new Promise<FetchContainersResult>(resolve => {
      const timer = setTimeout(() => {
        this.containerWaiters.delete(key)
        resolve({ ok: false, error: 'timeout', message: CONTAINER_ERRORS.timeout })
      }, waitMs)

      this.containerWaiters.set(key, { systemId, resolve, timer })

      const sent = this.sendBinary(socket, encodeGetDataRequest({ cacheTimeMs: DEFAULT_DATA_CACHE_TIME_MS, includeDetails: false }, id))
      if (!sent) {
        clearTimeout(timer)
        this.containerWaiters.delete(key)
        resolve({ ok: false, error: 'disconnected', message: CONTAINER_ERRORS.disconnected })
      }
    })
  }

  async disconnectSystem(systemId: number, reason = 'Disconnected by admin', options?: { dropBuckets?: boolean }): Promise<void> {
    if (options?.dropBuckets) {
      await this.dropBucketsFor(systemId)
    } else {
      for (const socket of this.ctx.getWebSockets(serverTag(systemId))) {
        const att = attachmentOf(socket)
        if (att && !att.end && att.bkt && att.bkt.n > 0) {
          await this.stageBucket(att.s, att.bkt, att.lr)
        }
      }
    }
    this.closeSocketsFor(systemId, CLOSE.disconnected, reason)
    await this.clearPendingDown(systemId)
    await this.scheduleNextAlarm(Date.now())
  }

  override async alarm(): Promise<void> {
    const now = Date.now()
    const nowIso = new Date(now).toISOString()
    const active = this.activeSockets()
    const pendingDown = await this.reconcileUpSystems(now)
    const pendingKeys = Object.keys(pendingDown)
    const hasPendingBuckets = Object.keys(await this.readPendingBuckets()).length > 0
    if (active.length === 0 && pendingKeys.length === 0 && !hasPendingBuckets) {
      await this.ctx.storage.delete(NEXT_POLL_KEY)
      await this.ctx.storage.deleteAlarm()
      return
    }

    // Flush any finished 10-minute buckets (bucket < currentBucket) in one RPC to Db.
    await this.flushFinishedBuckets(now)

    const verified: Array<{ socket: WebSocket; att: AgentAttachment }> = []
    const verifiedIds = new Set<number>()
    const expiredUnverified: Array<{ socket: WebSocket; att: AgentAttachment }> = []
    let futureUnverifiedCount = 0

    for (const entry of active) {
      if (entry.att.ok) {
        verified.push(entry)
        verifiedIds.add(entry.att.s)
      } else if (now >= entry.att.ca + HANDSHAKE_TIMEOUT_MS) {
        expiredUnverified.push(entry)
      } else {
        futureUnverifiedCount += 1
      }
    }

    for (const { socket, att } of expiredUnverified) {
      saveAttachment(socket, { ...att, end: true, err: 'CheckFingerprint handshake timeout' })
      try { socket.close(CLOSE.handshakeTimeout, 'Handshake timeout') } catch { /* already closed */ }
    }

    // Check disconnected and connected-but-silent servers against the 3-minute down window.
    const toMarkDown: Array<{ id: number; lastSeenAt: string }> = []
    const staleOpenSockets: Array<{ socket: WebSocket; att: AgentAttachment }> = []
    let pendingChanged = false

    for (const [idStr, entry] of Object.entries(pendingDown)) {
      const id = Number(idStr)
      if (verifiedIds.has(id)) {
        delete pendingDown[idStr]
        pendingChanged = true
      } else if (now >= entry.due) {
        toMarkDown.push({ id, lastSeenAt: new Date(entry.ls).toISOString() })
        delete pendingDown[idStr]
        pendingChanged = true
      }
    }

    for (const entry of verified) {
      const lastSeenMs = entry.att.lr ?? entry.att.ca
      if (!entry.att.dn && now - lastSeenMs >= DOWN_AFTER_MS) {
        toMarkDown.push({ id: entry.att.s, lastSeenAt: new Date(lastSeenMs).toISOString() })
        staleOpenSockets.push(entry)
      }
    }

    if (toMarkDown.length > 0) {
      const result = await database(this.env).agentsMarkSystemsDown(toMarkDown, nowIso)
      this.dispatchAlerts(result.alerts)
      for (const { socket } of staleOpenSockets) {
        const latest = attachmentOf(socket)
        if (latest && !latest.end) saveAttachment(socket, { ...latest, dn: true })
      }
    }
    if (pendingChanged) {
      await this.savePendingDown(pendingDown)
    }

    const storedNextPoll = await this.ctx.storage.get<number>(NEXT_POLL_KEY)
    const pollDue = verified.length > 0 && (
      storedNextPoll === undefined
      || now >= storedNextPoll
      || (expiredUnverified.length === 0 && futureUnverifiedCount === 0)
    )

    if (pollDue) {
      for (const { socket } of verified) {
        const att = attachmentOf(socket)
        if (!att || att.end) continue
        const id = att.nid
        const sent = this.sendBinary(socket, encodeGetDataRequest({ cacheTimeMs: DEFAULT_DATA_CACHE_TIME_MS, includeDetails: true }, id))
        saveAttachment(socket, {
          ...att,
          nid: id + 1,
          did: sent ? id : att.did,
          pc: sent ? att.pc + 1 : att.pc,
          err: sent ? att.err : 'Failed to send GetData on alarm',
        })
      }
      await this.ctx.storage.put(NEXT_POLL_KEY, nextTickAt(now))
    }

    await this.scheduleNextAlarm(now)
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const att = attachmentOf(socket)
    if (!att || att.end) return
    if (typeof message === 'string') return

    let decoded
    try {
      decoded = decodeAgentResponse(message)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      saveAttachment(socket, { ...att, err: `CBOR decode error: ${msg}` })
      return
    }

    if (decoded.error) {
      saveAttachment(socket, { ...att, err: `Agent error: ${decoded.error}` })
      return
    }

    const payloadBytes = message.byteLength
    const now = Date.now()
    const nowIso = new Date(now).toISOString()

    // CheckFingerprint response
    if (!att.ok && (decoded.id === att.cid || decoded.fingerprint)) {
      if (!decoded.fingerprint) {
        saveAttachment(socket, { ...att, err: 'Missing fingerprint in CheckFingerprint response' })
        return
      }
      await this.handleFingerprint(socket, att, decoded.fingerprint, now)
      return
    }

    // GetData response: update attachment only (zero Db writes per steady-state poll).
    if (att.ok && decoded.systemData) {
      const waiterKey = decoded.id !== undefined ? `${att.s}:${decoded.id}` : null
      const waiter = waiterKey ? this.containerWaiters.get(waiterKey) : undefined
      if (waiter && waiterKey) {
        clearTimeout(waiter.timer)
        this.containerWaiters.delete(waiterKey)
        const containers: ContainerView[] = decoded.systemData.containers.map(c => ({
          id: c.id,
          name: c.name,
          image: c.image,
          status: c.status,
          health: c.health,
          cpu: round2Num(c.cpu),
          mem: round2Num(c.mem),
        }))
        waiter.resolve({ ok: true, containers })
      }

      const summary = summarizeReport(decoded.systemData, payloadBytes, nowIso)
      const currentBucket = bucketStart(now)
      // Do not skew the 10-minute bucket average on ad-hoc container refreshes.
      const rolledOverBucket = !waiter && att.bkt && att.bkt.n > 0 && att.bkt.b < currentBucket ? att.bkt : null
      const bkt = waiter ? att.bkt : addSampleToBucket(rolledOverBucket ? null : att.bkt, decoded.systemData, now)
      const wasMarkedDown = Boolean(att.dn)
      const { err: _cleared, ...withoutErr } = att
      saveAttachment(socket, {
        ...withoutErr,
        rc: att.rc + 1,
        lr: now,
        did: decoded.id === att.did ? null : att.did,
        sum: summary,
        bkt,
      })

      // Never lose a previous bucket if a sample arrives after crossing a 10-minute boundary.
      if (rolledOverBucket) {
        await this.stageBucket(att.s, rolledOverBucket, att.lr)
      }

      if (wasMarkedDown) {
        const recovered = await database(this.env).agentsMarkSystemUp(att.s, nowIso)
        if (recovered.ok) {
          this.dispatchAlerts(recovered.alerts)
          const latest = attachmentOf(socket)
          if (latest && !latest.end) {
            const { dn: _up, ...rest } = latest
            saveAttachment(socket, rest)
          }
        }
      }

      // Sync Details system facts once per connection (server.ts skips UPDATE when unchanged).
      if (!att.fs && decoded.systemData.details) {
        const details = decoded.systemData.details
        const synced = await database(this.env).agentsUpdateSystemFacts(att.s, {
          hostname: details.hostname || decoded.systemData.info.hostname,
          osName: details.osName,
          arch: details.arch,
          cores: details.cores,
          threads: details.threads,
          memoryTotal: details.memoryTotal,
          agentVersion: decoded.systemData.info.agentVersion || att.v,
        })
        if (synced.ok) {
          const latest = attachmentOf(socket)
          if (latest && !latest.end) {
            saveAttachment(socket, { ...latest, fs: true })
          }
        }
      }
    }
  }

  private async handleFingerprint(
    socket: WebSocket,
    att: AgentAttachment,
    fp: DecodedFingerprint,
    now: number,
  ): Promise<void> {
    const recorded = await database(this.env).agentsRecordHandshake(att.t, {
      fingerprint: fp.fingerprint,
      hostname: fp.hostname,
      agentVersion: att.v,
    })
    if (!recorded.ok) {
      const closeCode = recorded.error === 'fingerprint_mismatch' ? CLOSE.fingerprintMismatch : CLOSE.disconnected
      saveAttachment(socket, { ...att, end: true, err: recorded.error })
      try { socket.close(closeCode, recorded.error) } catch { /* already closed */ }
      await this.scheduleNextAlarm(now)
      return
    }
    this.dispatchAlerts(recorded.alerts)

    const latest = attachmentOf(socket)
    if (!latest || latest.end) return

    const dataId = latest.nid
    const sent = this.sendBinary(socket, encodeGetDataRequest({ cacheTimeMs: DEFAULT_DATA_CACHE_TIME_MS, includeDetails: true }, dataId))
    const { err: _cleared, dn: _up, ...withoutErr } = latest
    saveAttachment(socket, {
      ...withoutErr,
      ok: true,
      cid: null,
      did: sent ? dataId : null,
      nid: dataId + 1,
      pc: sent ? latest.pc + 1 : latest.pc,
      fp: fp.fingerprint,
      ...(sent ? {} : { err: 'Failed to send initial GetData' }),
    })
    await this.clearPendingDown(recorded.systemId)
    await this.scheduleNextAlarm(now)
  }

  override async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    const att = attachmentOf(socket)
    if (att && !att.end) {
      this.rejectContainerWaiters(att.s, { ok: false, error: 'disconnected', message: CONTAINER_ERRORS.disconnected })
      saveAttachment(socket, { ...att, end: true })
      if (att.bkt && att.bkt.n > 0) {
        await this.stageBucket(att.s, att.bkt, att.lr)
      }
      if (att.ok && !att.dn) {
        await this.trackPendingDown(att.s, att.lr ?? att.ca)
      }
    }
    try { socket.close(code === 1005 || code === 1006 ? 1000 : code, reason) } catch { /* already closed */ }
    await this.scheduleNextAlarm(Date.now())
  }

  override async webSocketError(socket: WebSocket, error: unknown): Promise<void> {
    const att = attachmentOf(socket)
    const msg = error instanceof Error ? error.message : String(error)
    if (att && !att.end) {
      this.rejectContainerWaiters(att.s, { ok: false, error: 'disconnected', message: CONTAINER_ERRORS.disconnected })
      saveAttachment(socket, { ...att, end: true, err: msg })
      if (att.bkt && att.bkt.n > 0) {
        await this.stageBucket(att.s, att.bkt, att.lr)
      }
      if (att.ok && !att.dn) {
        await this.trackPendingDown(att.s, att.lr ?? att.ca)
      }
    }
    await this.scheduleNextAlarm(Date.now())
  }
}
