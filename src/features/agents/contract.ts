// Beszel WebSocket protocol types, constants, CBOR encoders, and decoders.
// Verified against github.com/henrygd/beszel v0.22.0:
//   internal/common/common-ws.go
//   internal/entities/system/system.go
//   internal/entities/container/container.go
//   internal/entities/systemd/systemd.go
//   agent/client.go, agent/handlers.go, agent/response.go

import { decodeCbor, encodeCbor } from './cbor'

export const ACTION = {
  GetData: 0,
  CheckFingerprint: 1,
} as const

export const HUB_NAME = 'main'
export const HUB_KEY_AAD = 'agents.hub_private_key'
export const HUB_KEY_MISSING_ERROR = 'SETTINGS_KEY belum diatur, jadi kunci hub tidak bisa disimpan.'
export const MAX_SYSTEMS = 100
export const BUCKET_SECONDS = 600
export const HISTORY_RETENTION_DAYS = 30
export const HISTORY_RETENTION_SECONDS = HISTORY_RETENTION_DAYS * 24 * 60 * 60
export const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000
export const DOWN_AFTER_MS = 3 * 60_000
export const CONTAINER_TIMEOUT_MS = 10_000
export const DEFAULT_AGENT_PORT = 45876

export const CONTAINER_ERRORS = {
  disconnected: 'Server sedang tidak tersambung.',
  timeout: 'Agent tidak menjawab. Coba lagi.',
} as const

export type ContainerView = {
  id: string
  name: string
  image: string
  status: string
  health: number
  cpu: number
  mem: number
}

export type ContainersResponse = {
  containers: ContainerView[]
}

export type FetchContainersResult =
  | { ok: true; containers: ContainerView[] }
  | { ok: false; error: 'disconnected' | 'timeout'; message: string }

export function containerHealthLabel(health: number): string {
  if (health === 2) return 'Sehat'
  if (health === 3) return 'Tidak sehat'
  if (health === 1) return 'Memulai'
  return '-'
}

export type HistoryRange = '24h' | '7d' | '30d'

export const HISTORY_RANGES: Record<HistoryRange, { label: string; spanSeconds: number; stepSeconds: number }> = {
  '24h': { label: '24 jam', spanSeconds: 24 * 3600, stepSeconds: 600 },
  '7d': { label: '7 hari', spanSeconds: 7 * 86_400, stepSeconds: 3600 },
  '30d': { label: '30 hari', spanSeconds: 30 * 86_400, stepSeconds: 14_400 },
}

export function parseHistoryRange(raw: string | undefined): HistoryRange {
  if (raw === '7d' || raw === '30d') return raw
  return '24h'
}

export type HistoryPoint = {
  bucket: number
  cpu: number
  mem: number
  dsk: number
  tx: number
  rx: number
  load1: number
  samples: number
}

export type HistoryFlushRow = {
  systemId: number
  bucket: number
  cpu: number
  mem: number
  dsk: number
  tx: number
  rx: number
  load1: number
  samples: number
}

export function bucketToFlushRow(systemId: number, bkt: BucketSums): HistoryFlushRow {
  const n = Math.max(1, bkt.n)
  return {
    systemId,
    bucket: bkt.b,
    cpu: round2(bkt.cpu / n),
    mem: round2(bkt.mem / n),
    dsk: round2(bkt.dsk / n),
    tx: Math.round(bkt.tx / n),
    rx: Math.round(bkt.rx / n),
    load1: round2(bkt.ld / n),
    samples: n,
  }
}

export function mergeBucketSums(a: BucketSums | null, b: BucketSums): BucketSums {
  if (!a || a.b !== b.b) return { ...b }
  return {
    b: b.b,
    n: a.n + b.n,
    cpu: round2(a.cpu + b.cpu),
    mem: round2(a.mem + b.mem),
    dsk: round2(a.dsk + b.dsk),
    tx: Math.round(a.tx + b.tx),
    rx: Math.round(a.rx + b.rx),
    ld: round2(a.ld + b.ld),
  }
}

export const SERVER_ERRORS = {
  emptyName: 'Nama server wajib diisi.',
  nameTooLong: 'Nama server maksimal 100 karakter.',
  nameTaken: 'Nama server sudah dipakai.',
  limitReached: 'Batas 100 server sudah tercapai.',
  notFound: 'Server tidak ditemukan.',
  keyMissing: HUB_KEY_MISSING_ERROR,
  invalidId: 'Server tidak ditemukan.',
} as const

export type SystemStatus = 'pending' | 'up' | 'down'

export type ServerLiveSummary = {
  connected: boolean
  lastReportAt: string | null
  cpu: number | null
  mem: number | null
  swapGb: number | null
  swapUsedGb: number | null
  dsk: number | null
  bwTx: number | null
  bwRx: number | null
  uptime: JsonNumber | null
  loadAvg: number[]
  containers: number
  agentVersion: string | null
}

export type ServerDetailResponse = {
  server: ServerView
  range: HistoryRange
  stepSeconds: number
  fromBucket: number
  toBucket: number
  history: HistoryPoint[]
}

export type ServerView = {
  id: number
  name: string
  status: SystemStatus
  hostname: string | null
  os_name: string | null
  arch: string | null
  cores: number | null
  threads: number | null
  memory_total: number | null
  agent_version: string | null
  has_fingerprint: boolean
  last_seen_at: string | null
  down_since: string | null
  created_at: string
  live: ServerLiveSummary | null
}

export type ServerListResponse = {
  publicKeySsh: string | null
  hubUrl: string
  servers: ServerView[]
}

export type ServerCredentialsResponse = {
  server: ServerView
  token: string
  publicKeySsh: string
  hubUrl: string
}

export type SystemRowShape = {
  id: number
  name: string
  status: SystemStatus
  fingerprint: string | null
  hostname: string | null
  os_name: string | null
  arch: string | null
  cores: number | null
  threads: number | null
  memory_total: number | null
  agent_version: string | null
  last_seen_at: string | null
  down_since: string | null
  created_at: string
}

export function toServerView(row: SystemRowShape, live: ServerLiveSummary | null = null): ServerView {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    hostname: row.hostname,
    os_name: row.os_name,
    arch: row.arch,
    cores: row.cores,
    threads: row.threads,
    memory_total: row.memory_total,
    agent_version: row.agent_version,
    has_fingerprint: row.fingerprint !== null,
    last_seen_at: row.last_seen_at,
    down_since: row.down_since,
    created_at: row.created_at,
    live,
  }
}

export function parseSystemName(raw: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: SERVER_ERRORS.emptyName }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, error: SERVER_ERRORS.emptyName }
  if (trimmed.length > 100) return { ok: false, error: SERVER_ERRORS.nameTooLong }
  return { ok: true, name: trimmed }
}

export function parseServerId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function generateAgentToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
}

function escapeDoubleQuoted(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('$', '\\$').replaceAll('`', '\\`')
}

function escapeSingleQuotedYaml(value: string): string {
  return value.replaceAll("'", "''")
}

/** Matches Beszel supplemental/scripts/install-agent.sh flags (-p, -k, -t, -url). */
export function installScriptCommand({ hubUrl, publicKeySsh, token, port = DEFAULT_AGENT_PORT }: {
  hubUrl: string
  publicKeySsh: string
  token: string
  port?: number
}): string {
  return `curl -sL https://get.beszel.dev -o /tmp/install-agent.sh && chmod +x /tmp/install-agent.sh && /tmp/install-agent.sh -p ${port} -k "${escapeDoubleQuoted(publicKeySsh)}" -t "${escapeDoubleQuoted(token)}" -url "${escapeDoubleQuoted(hubUrl)}"`
}

/** `-u` of the same script removes the service, the agent and data folders, and the `beszel` user. */
export const UNINSTALL_SCRIPT_COMMAND = 'curl -sL https://get.beszel.dev -o /tmp/install-agent.sh && chmod +x /tmp/install-agent.sh && /tmp/install-agent.sh -u'

/** For the compose file below; only touches the agent's service, in case it was added to a larger file. */
export const UNINSTALL_COMPOSE_COMMAND = 'docker compose rm -sf beszel-agent && rm -rf ./beszel_agent_data'

/** Matches Beszel official docker-compose.yml agent configuration (WebSocket HUB_URL mode). */
export function dockerComposeYaml({ hubUrl, publicKeySsh, token, port = DEFAULT_AGENT_PORT }: {
  hubUrl: string
  publicKeySsh: string
  token: string
  port?: number
}): string {
  return `services:
  beszel-agent:
    image: henrygd/beszel-agent
    container_name: beszel-agent
    restart: unless-stopped
    network_mode: host
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - ./beszel_agent_data:/var/lib/beszel-agent
    environment:
      LISTEN: ${port}
      KEY: '${escapeSingleQuotedYaml(publicKeySsh)}'
      TOKEN: ${token}
      HUB_URL: ${hubUrl}`
}

export const POLL_INTERVAL_MS = 60_000
/** Matches Beszel's `defaultDataCacheTimeMs` (agent/agent.go): required to receive Details, systemd services, and bandwidth deltas. */
export const DEFAULT_DATA_CACHE_TIME_MS = 60_000
export const HANDSHAKE_TIMEOUT_MS = 30_000
export const AGENT_TAG = 'beszel-agent'
export const MAX_ATTACHMENT_BYTES = 1800

export function serverTag(systemId: number): string {
  return `sys:${systemId}`
}

export const HUB_HEADERS = {
  systemId: 'X-Pantaw-System-Id',
  tokenHash: 'X-Pantaw-Token-Hash',
  agentVersion: 'X-Pantaw-Agent-Version',
  signature: 'X-Pantaw-Signature',
} as const

export const CLOSE = {
  replaced: 4000,
  handshakeTimeout: 4001,
  disconnected: 4002,
  fingerprintMismatch: 4003,
} as const

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

export function isValidToken(token: string | undefined): token is string {
  return typeof token === 'string' && token.length > 0 && token.length <= 64
}

export function isValidSemver(version: string | undefined): version is string {
  return typeof version === 'string' && SEMVER_RE.test(version)
}

export function encodeCheckFingerprintRequest(signature: Uint8Array, needSysInfo: boolean, id: number): Uint8Array {
  const payload = new Map<number, unknown>([
    [0, signature],
    [1, needSysInfo],
  ])
  const req = new Map<number, unknown>([
    [0, ACTION.CheckFingerprint],
    [1, payload],
    [2, id],
  ])
  return encodeCbor(req)
}

export function encodeGetDataRequest(options: { cacheTimeMs?: number; includeDetails?: boolean }, id: number): Uint8Array {
  const payload = new Map<number, unknown>([
    [0, options.cacheTimeMs ?? DEFAULT_DATA_CACHE_TIME_MS],
    [1, options.includeDetails ?? true],
  ])
  const req = new Map<number, unknown>([
    [0, ACTION.GetData],
    [1, payload],
    [2, id],
  ])
  return encodeCbor(req)
}

export type DecodedFingerprint = {
  fingerprint: string
  hostname?: string
  port?: string
  name?: string
}

export type JsonNumber = number | string

export type DecodedDetails = {
  hostname: string
  kernel?: string
  cores: number
  threads: number
  cpuModel: string
  os: number
  osName: string
  arch: string
  podman?: boolean
  memoryTotal: JsonNumber
  sockets?: number
}

export type DecodedInfo = {
  hostname?: string
  threads?: number
  uptime: JsonNumber
  cpu: number
  memPct: number
  diskPct: number
  agentVersion: string
  gpuPct?: number
  dashboardTemp?: number
  bandwidthBytes: JsonNumber
  loadAvg: number[]
  connectionType?: number
  services?: number[]
  systemdLogs?: boolean
  inodesPct?: number
}

export type DecodedStats = {
  cpu: number
  memGb: number
  memUsedGb: number
  memPct: number
  memBuffCacheGb: number
  swapGb?: number
  swapUsedGb?: number
  diskTotalGb: number
  diskUsedGb: number
  diskPct: number
  bandwidth?: JsonNumber[]
  loadAvg: number[]
  diskIo?: JsonNumber[]
  diskIoTotal?: JsonNumber[]
  cpuBreakdown?: number[]
  cpuCoresUsage?: number[]
  memBytes?: JsonNumber[]
  swapBytes?: JsonNumber[]
  tcpConnections?: number[]
  temperatures?: Record<string, number>
  extraFsCount: number
  gpuCount: number
  networkInterfacesCount: number
  inodesTotal?: number
  inodesUsed?: number
}

export type DecodedContainer = {
  name: string
  cpu: number
  mem: number
  health: number
  status: string
  id: string
  image: string
  ports?: string
  bandwidth?: JsonNumber[]
  stack?: string
  updateAvailable?: boolean
}

export type DecodedService = {
  name: string
  state: number
  cpu: number
  mem: JsonNumber
  memPeak: JsonNumber
  sub: number
  cpuPeak: number
}

export type DecodedCombinedData = {
  stats: DecodedStats
  info: DecodedInfo
  details?: DecodedDetails
  containers: DecodedContainer[]
  systemdServices: DecodedService[]
  systemdServicesUpdated?: boolean
  monitorsCount: number
  proxmoxCount: number
}

export type DecodedAgentResponse = {
  id?: number
  error?: string
  fingerprint?: DecodedFingerprint
  systemData?: DecodedCombinedData
  hasGenericData: boolean
}

export type BucketSums = {
  /** Epoch seconds, start of the 10-minute bucket. */
  b: number
  /** Sample count in this bucket. */
  n: number
  /** Sum of CPU %. */
  cpu: number
  /** Sum of memory %. */
  mem: number
  /** Sum of disk %. */
  dsk: number
  /** Sum of bytes sent per second. */
  tx: number
  /** Sum of bytes received per second. */
  rx: number
  /** Sum of 1-minute load average. */
  ld: number
}

export type HubSummary = {
  at: string
  bytes: number
  hostname: string
  os?: string
  arch?: string
  ver: string
  cores?: number
  threads?: number
  memTotal?: JsonNumber
  uptime: JsonNumber
  cpu: number
  mem: number
  swapGb?: number
  swapUsedGb?: number
  dsk: number
  bw?: [number, number]
  ld: number[]
  c?: number
}

function asMap(value: unknown): Map<unknown, unknown> | null {
  return value instanceof Map ? value : null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') {
    const n = Number(value)
    return Number.isSafeInteger(n) ? n : undefined
  }
  return undefined
}

function asJsonNumber(value: unknown): JsonNumber {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value.toString()
  return 0
}

function asNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.map(v => asNumber(v) ?? 0)
}

function asJsonNumberArray(value: unknown): JsonNumber[] {
  if (!Array.isArray(value)) return []
  return value.map(asJsonNumber)
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function decodeFingerprint(raw: unknown): DecodedFingerprint | undefined {
  const m = asMap(raw)
  if (!m) return undefined
  const fingerprint = asString(m.get(0))
  if (!fingerprint) return undefined
  return {
    fingerprint,
    ...(asString(m.get(1)) ? { hostname: asString(m.get(1)) } : {}),
    ...(asString(m.get(2)) ? { port: asString(m.get(2)) } : {}),
    ...(asString(m.get(3)) ? { name: asString(m.get(3)) } : {}),
  }
}

function decodeDetails(raw: unknown): DecodedDetails | undefined {
  const m = asMap(raw)
  if (!m) return undefined
  return {
    hostname: asString(m.get(0)) ?? '',
    ...(asString(m.get(1)) ? { kernel: asString(m.get(1)) } : {}),
    cores: asNumber(m.get(2)) ?? 0,
    threads: asNumber(m.get(3)) ?? 0,
    cpuModel: asString(m.get(4)) ?? '',
    os: asNumber(m.get(5)) ?? 0,
    osName: asString(m.get(6)) ?? '',
    arch: asString(m.get(7)) ?? '',
    ...(asBoolean(m.get(8)) ? { podman: true } : {}),
    memoryTotal: asJsonNumber(m.get(9)),
    ...(asNumber(m.get(12)) ? { sockets: asNumber(m.get(12)) } : {}),
  }
}

function decodeInfo(raw: unknown): DecodedInfo {
  const m = asMap(raw)
  if (!m) {
    return { uptime: 0, cpu: 0, memPct: 0, diskPct: 0, agentVersion: '', bandwidthBytes: 0, loadAvg: [] }
  }
  const hostname = asString(m.get(0))
  const threads = asNumber(m.get(3))
  const gpuPct = asNumber(m.get(12))
  const dashboardTemp = asNumber(m.get(13))
  const connectionType = asNumber(m.get(20))
  const services = m.get(22) ? asNumberArray(m.get(22)) : undefined
  const systemdLogs = asBoolean(m.get(27))
  const inodesPct = asNumber(m.get(31))
  return {
    ...(hostname ? { hostname } : {}),
    ...(threads !== undefined ? { threads } : {}),
    uptime: asJsonNumber(m.get(5)),
    cpu: asNumber(m.get(6)) ?? 0,
    memPct: asNumber(m.get(7)) ?? 0,
    diskPct: asNumber(m.get(8)) ?? 0,
    agentVersion: asString(m.get(10)) ?? '',
    ...(gpuPct !== undefined ? { gpuPct } : {}),
    ...(dashboardTemp !== undefined ? { dashboardTemp } : {}),
    bandwidthBytes: asJsonNumber(m.get(18)),
    loadAvg: asNumberArray(m.get(19)),
    ...(connectionType !== undefined ? { connectionType } : {}),
    ...(services ? { services } : {}),
    ...(systemdLogs !== undefined ? { systemdLogs } : {}),
    ...(inodesPct !== undefined ? { inodesPct } : {}),
  }
}

function decodeStats(raw: unknown): DecodedStats {
  const m = asMap(raw)
  if (!m) {
    return {
      cpu: 0, memGb: 0, memUsedGb: 0, memPct: 0, memBuffCacheGb: 0,
      diskTotalGb: 0, diskUsedGb: 0, diskPct: 0, loadAvg: [],
      extraFsCount: 0, gpuCount: 0, networkInterfacesCount: 0,
    }
  }
  const tempsRaw = asMap(m.get(20))
  let temperatures: Record<string, number> | undefined
  if (tempsRaw && tempsRaw.size > 0) {
    temperatures = {}
    for (const [k, v] of tempsRaw.entries()) {
      const n = asNumber(v)
      if (typeof k === 'string' && n !== undefined) temperatures[k] = n
    }
  }
  // Uint8Slice is CBOR-encoded as a byte string (major type 2) by Go's fxamacker/cbor.
  const coresRaw = m.get(34)
  const cpuCoresUsage = coresRaw instanceof Uint8Array
    ? Array.from(coresRaw)
    : Array.isArray(coresRaw)
      ? asNumberArray(coresRaw)
      : undefined
  const extraFs = asMap(m.get(21))
  const gpus = asMap(m.get(22))
  const netIf = asMap(m.get(31))

  return {
    cpu: asNumber(m.get(0)) ?? 0,
    memGb: asNumber(m.get(2)) ?? 0,
    memUsedGb: asNumber(m.get(3)) ?? 0,
    memPct: asNumber(m.get(4)) ?? 0,
    memBuffCacheGb: asNumber(m.get(5)) ?? 0,
    ...(m.has(7) ? { swapGb: asNumber(m.get(7)) ?? 0 } : {}),
    ...(m.has(8) ? { swapUsedGb: asNumber(m.get(8)) ?? 0 } : {}),
    diskTotalGb: asNumber(m.get(9)) ?? 0,
    diskUsedGb: asNumber(m.get(10)) ?? 0,
    diskPct: asNumber(m.get(11)) ?? 0,
    ...(m.has(26) ? { bandwidth: asJsonNumberArray(m.get(26)) } : {}),
    loadAvg: asNumberArray(m.get(28)),
    ...(m.has(32) ? { diskIo: asJsonNumberArray(m.get(32)) } : {}),
    ...(m.has(38) ? { diskIoTotal: asJsonNumberArray(m.get(38)) } : {}),
    ...(m.has(33) ? { cpuBreakdown: asNumberArray(m.get(33)) } : {}),
    ...(cpuCoresUsage ? { cpuCoresUsage } : {}),
    ...(m.has(41) ? { memBytes: asJsonNumberArray(m.get(41)) } : {}),
    ...(m.has(42) ? { swapBytes: asJsonNumberArray(m.get(42)) } : {}),
    ...(m.has(43) ? { tcpConnections: asNumberArray(m.get(43)) } : {}),
    ...(temperatures ? { temperatures } : {}),
    extraFsCount: extraFs?.size ?? 0,
    gpuCount: gpus?.size ?? 0,
    networkInterfacesCount: netIf?.size ?? 0,
    ...(m.has(45) ? { inodesTotal: asNumber(m.get(45)) ?? 0 } : {}),
    ...(m.has(46) ? { inodesUsed: asNumber(m.get(46)) ?? 0 } : {}),
  }
}

function decodeContainers(raw: unknown): DecodedContainer[] {
  if (!Array.isArray(raw)) return []
  const out: DecodedContainer[] = []
  for (const item of raw) {
    const m = asMap(item)
    if (!m) continue
    out.push({
      name: asString(m.get(0)) ?? '',
      cpu: asNumber(m.get(1)) ?? 0,
      mem: asNumber(m.get(2)) ?? 0,
      health: asNumber(m.get(5)) ?? 0,
      status: asString(m.get(6)) ?? '',
      id: asString(m.get(7)) ?? '',
      image: asString(m.get(8)) ?? '',
      ...(asString(m.get(10)) ? { ports: asString(m.get(10)) } : {}),
      ...(m.has(9) ? { bandwidth: asJsonNumberArray(m.get(9)) } : {}),
      ...(asString(m.get(12)) ? { stack: asString(m.get(12)) } : {}),
      ...(asBoolean(m.get(11)) ? { updateAvailable: true } : {}),
    })
  }
  return out
}

function decodeServices(raw: unknown): DecodedService[] {
  if (!Array.isArray(raw)) return []
  const out: DecodedService[] = []
  for (const item of raw) {
    const m = asMap(item)
    if (!m) continue
    out.push({
      name: asString(m.get(0)) ?? '',
      state: asNumber(m.get(1)) ?? 0,
      cpu: asNumber(m.get(2)) ?? 0,
      mem: asJsonNumber(m.get(3)),
      memPeak: asJsonNumber(m.get(4)),
      sub: asNumber(m.get(5)) ?? 0,
      cpuPeak: asNumber(m.get(6)) ?? 0,
    })
  }
  return out
}

function decodeCombinedData(raw: unknown): DecodedCombinedData | undefined {
  const m = asMap(raw)
  if (!m) return undefined
  const monitors = asMap(m.get(6))
  const proxmox = m.get(7)
  const details = decodeDetails(m.get(4))
  const systemdServicesUpdated = asBoolean(m.get(5))
  return {
    stats: decodeStats(m.get(0)),
    info: decodeInfo(m.get(1)),
    ...(details ? { details } : {}),
    containers: decodeContainers(m.get(2)),
    systemdServices: decodeServices(m.get(3)),
    ...(systemdServicesUpdated !== undefined ? { systemdServicesUpdated } : {}),
    monitorsCount: monitors?.size ?? 0,
    proxmoxCount: Array.isArray(proxmox) ? proxmox.length : 0,
  }
}

export function decodeAgentResponse(buf: ArrayBuffer | Uint8Array): DecodedAgentResponse {
  const root = asMap(decodeCbor(buf))
  if (!root) throw new Error('AgentResponse must be a CBOR map')
  const id = asNumber(root.get(0))
  const systemData = decodeCombinedData(root.get(1))
  const fingerprint = decodeFingerprint(root.get(2))
  const error = asString(root.get(3))
  const genericData = root.get(7)
  return {
    ...(id !== undefined ? { id } : {}),
    ...(error ? { error } : {}),
    ...(fingerprint ? { fingerprint } : {}),
    ...(systemData ? { systemData } : {}),
    hasGenericData: genericData instanceof Uint8Array && genericData.byteLength > 0,
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function toFiniteNumber(value: JsonNumber | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const n = Number(value)
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

export function bucketStart(epochMs: number): number {
  return Math.floor(epochMs / (BUCKET_SECONDS * 1000)) * BUCKET_SECONDS
}

export function addSampleToBucket(current: BucketSums | null, data: DecodedCombinedData, epochMs: number): BucketSums {
  const b = bucketStart(epochMs)
  const tx = toFiniteNumber(data.stats.bandwidth?.[0])
  const rx = toFiniteNumber(data.stats.bandwidth?.[1])
  const ld = Number.isFinite(data.info.loadAvg[0]) ? data.info.loadAvg[0]! : 0
  const cpu = Number.isFinite(data.info.cpu) ? data.info.cpu : 0
  const mem = Number.isFinite(data.info.memPct) ? data.info.memPct : 0
  const dsk = Number.isFinite(data.info.diskPct) ? data.info.diskPct : 0
  if (!current || current.b !== b) {
    return {
      b,
      n: 1,
      cpu: round2(cpu),
      mem: round2(mem),
      dsk: round2(dsk),
      tx: Math.round(tx),
      rx: Math.round(rx),
      ld: round2(ld),
    }
  }
  return {
    b,
    n: current.n + 1,
    cpu: round2(current.cpu + cpu),
    mem: round2(current.mem + mem),
    dsk: round2(current.dsk + dsk),
    tx: Math.round(current.tx + tx),
    rx: Math.round(current.rx + rx),
    ld: round2(current.ld + ld),
  }
}

export function summarizeReport(data: DecodedCombinedData, payloadBytes: number, receivedAt: string): HubSummary {
  const bw = data.stats.bandwidth && data.stats.bandwidth.length >= 2
    ? [Math.round(toFiniteNumber(data.stats.bandwidth[0])), Math.round(toFiniteNumber(data.stats.bandwidth[1]))] as [number, number]
    : undefined
  return {
    at: receivedAt,
    bytes: payloadBytes,
    hostname: (data.details?.hostname || data.info.hostname || '').slice(0, 60),
    ...(data.details?.osName ? { os: data.details.osName.slice(0, 40) } : {}),
    ...(data.details?.arch ? { arch: data.details.arch.slice(0, 16) } : {}),
    ver: data.info.agentVersion.slice(0, 20),
    ...(data.details ? { cores: data.details.cores, threads: data.details.threads, memTotal: data.details.memoryTotal } : {}),
    uptime: data.info.uptime,
    cpu: round2(data.info.cpu),
    mem: round2(data.info.memPct),
    ...(data.stats.swapGb !== undefined ? { swapGb: round2(data.stats.swapGb) } : {}),
    ...(data.stats.swapUsedGb !== undefined ? { swapUsedGb: round2(data.stats.swapUsedGb) } : {}),
    dsk: round2(data.info.diskPct),
    ...(bw ? { bw } : {}),
    ld: data.info.loadAvg.slice(0, 3).map(round2),
    ...(data.containers.length > 0 ? { c: data.containers.length } : {}),
  }
}
