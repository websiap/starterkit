// Shared by client and server: no React, Hono, or database imports.
import { AGENT_VERSION } from './agent-version'

/** The agent version this app ships in `public/agent/` (from `agent/VERSION`, through `agent/build.sh`). */
export { AGENT_VERSION }

/** Whether `version` is older than AGENT_VERSION (numeric `x.y.z`; anything unreadable counts as older). */
export function agentOutdated(version: string | null): boolean {
  if (!version) return false
  const parts = (text: string) => text.split('.').map(part => Number.parseInt(part, 10))
  const have = parts(version)
  const want = parts(AGENT_VERSION)
  for (let i = 0; i < want.length; i++) {
    const a = have[i] ?? 0
    if (!Number.isFinite(a)) return true
    if (a !== want[i]) return a < want[i]!
  }
  return false
}

/** A server as the app shows it. Its secret hash never leaves the database. */
export type Server = {
  id: number
  name: string
  /** Whether an agent has enrolled (traded a one-time token for its secret). */
  enrolled: boolean
  online: boolean
  last_seen: string | null
  hostname: string | null
  os: string | null
  arch: string | null
  agent_version: string | null
  created_at: string
  /** The Linux account the current viewer uses on this server (`root` for admins). */
  linux_user: string
}

/** What an agent says about itself right after it connects (frame `hello`). */
export type AgentHello = { version: string; os: string; arch: string; hostname: string; caps?: string[] }

/** Capability advertised in `hello.caps` by agents that enforce non-root Linux accounts in `open` frames. */
export const CAP_LINUX_USER = 'linux_user'
/** Capability advertised in `hello.caps` by agents that support per-server self-update via `FRAME.update`. */
export const CAP_SELF_UPDATE = 'self_update'
/** Capability advertised in `hello.caps` by agents that support remote removal via `FRAME.uninstall`. */
export const CAP_SELF_UNINSTALL = 'self_uninstall'

/** Whether the connected agent explicitly advertised support for non-root Linux accounts. */
export const agentSupportsLinuxUser = (hello: AgentHello | null | undefined): boolean =>
  !!hello?.caps?.includes(CAP_LINUX_USER)

/** Whether the connected agent explicitly advertised support for self-update. */
export const agentSupportsSelfUpdate = (hello: AgentHello | null | undefined): boolean =>
  !!hello?.caps?.includes(CAP_SELF_UPDATE)

/** Whether the connected agent explicitly advertised support for remote removal. */
export const agentSupportsSelfUninstall = (hello: AgentHello | null | undefined): boolean =>
  !!hello?.caps?.includes(CAP_SELF_UNINSTALL)

/** How long the relay waits for an agent's confirmation after sending `FRAME.uninstall`. */
export const UNINSTALL_TIMEOUT_MS = 15_000

/** Status of a per-server agent update attempt. */
export type AgentUpdateStatus = 'requested' | 'restarting' | 'succeeded' | 'failed'

/** One logged agent update request for a server. */
export type AgentUpdate = {
  id: number
  server_id: number | null
  server_name: string
  actor_name: string
  from_version: string
  to_version: string
  status: AgentUpdateStatus
  error: string | null
  started_at: string
  finished_at: string | null
}

/** How long an unfinished update holds the per-server lock before an admin may retry. */
export const AGENT_UPDATE_LOCK_MS = 5 * 60 * 1000

/** Strict POSIX/Linux login name pattern: starts with lowercase letter or underscore, max 32 chars. */
export const LINUX_USER_PATTERN = /^[a-z_][a-z0-9_-]{0,31}$/

/** Groups that commonly allow easy escalation to root on Linux servers. */
export const PRIVILEGED_GROUPS = [
  'sudo', 'wheel', 'admin', 'root', 'docker', 'lxd', 'incus', 'incus-admin', 'podman', 'libvirt', 'disk', 'shadow', 'google-sudoers',
] as const

/** Validates a stored Linux account name (`root` or a valid Linux login name). */
export function parseStoredLinuxUser(value: unknown): string | null {
  return typeof value === 'string' && LINUX_USER_PATTERN.test(value) ? value : null
}

/** Validates the account choice sent when granting or changing access. Refuses typing `root` unless `mode` is `'root'`. */
export function parseGrantAccount(value: unknown): { ok: true; linuxUser: string } | { ok: false; error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Pilih jenis akun terlebih dahulu: akun Linux biasa atau root.' }
  }
  const { mode, linux_user } = value as Record<string, unknown>
  if (mode === 'root') return { ok: true, linuxUser: 'root' }
  if (mode !== 'account') return { ok: false, error: 'Pilih jenis akun terlebih dahulu: akun Linux biasa atau root.' }
  if (typeof linux_user !== 'string' || linux_user.length === 0) {
    return { ok: false, error: 'Isi nama akun Linux yang sudah ada di server.' }
  }
  if (linux_user === 'root') {
    return { ok: false, error: 'Untuk memberi akses root, pilih opsi Akses root secara langsung.' }
  }
  if (!LINUX_USER_PATTERN.test(linux_user)) {
    return { ok: false, error: 'Nama akun Linux harus diawali huruf kecil atau garis bawah, hanya boleh huruf kecil, angka, tanda hubung (-), atau garis bawah (_), maksimal 32 karakter.' }
  }
  return { ok: true, linuxUser: linux_user }
}

/** Parses `privileged_groups` from an agent's `info` frame. */
export function parsePrivilegedGroups(value: unknown): string[] | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { privileged_groups } = value as { privileged_groups?: unknown }
  if (!Array.isArray(privileged_groups) || privileged_groups.length > 32) return null
  const out: string[] = []
  for (const item of privileged_groups) {
    if (typeof item !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(item)) return null
    if (!out.includes(item)) out.push(item)
  }
  return out
}

/** Command to create an ordinary Linux account without password login (Debian/Ubuntu and RHEL-like systems). */
export const createUserCommand = (name?: string) =>
  `sudo useradd -m -s /bin/bash ${name && LINUX_USER_PATTERN.test(name) && name !== 'root' ? name : 'namaakun'}`

/** Answer to creating a server or asking for a new token: the one-time install command, shown once. */
export type EnrollTicket = { server: Server; command: string; expires_at: string }

export const SERVER_NAME_MAX = 100
/** How long an enrollment token works. */
export const ENROLL_TOKEN_MS = 15 * 60 * 1000

/** The server's name from untrusted input, trimmed; null when missing or too long. */
export function parseServerName(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { name } = value as Record<string, unknown>
  if (typeof name !== 'string') return null
  const trimmed = name.trim()
  return trimmed && trimmed.length <= SERVER_NAME_MAX ? trimmed : null
}

/** A positive integer id from a path parameter, or null. */
export function parseId(value: string | undefined): number | null {
  return value && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
}

const shortText = (value: unknown, max = 100) => typeof value === 'string' && value.length > 0 && value.length <= max

/** An agent's hello from untrusted JSON, or null. */
export function parseHello(value: unknown): AgentHello | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { version, os, arch, hostname, caps } = value as Record<string, unknown>
  if (!shortText(version, 40) || !shortText(os) || !shortText(arch, 20) || !shortText(hostname, 253)) return null
  const hello: AgentHello = { version, os, arch, hostname } as AgentHello
  if (Array.isArray(caps)) {
    const valid = caps.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 40).slice(0, 16)
    if (valid.length) hello.caps = valid
  }
  return hello
}

/** The sessions an agent still runs, from its hello; null from an agent (before 0.2.0) whose shells end with its connection. */
export function parseHelloSessions(value: unknown): number[] | null {
  const { sessions } = value as { sessions?: unknown }
  return Array.isArray(sessions) ? sessions.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(0, 100) : null
}

/** The one-line install command an admin runs on the server (first install or reinstall). */
export const installCommand = (origin: string, token: string) => `curl -fsSL ${origin}/install.sh | sudo sh -s ${token}`

/** The one-line update command without a token (replaces only the binary, keeps credential and config). */
export const updateCommand = (origin: string) => `curl -fsSL ${origin}/install.sh | sudo sh -s update`

/** How a terminal session ended. */
export type SessionEnd = 'exit' | 'closed' | 'idle' | 'max' | 'forced' | 'agent_lost'

/** A terminal session as the server page lists it. */
export type TerminalSession = {
  id: number
  server_id: number | null
  server_name: string
  user_id: number | null
  user_name: string
  linux_user: string
  started_at: string
  ended_at: string | null
  end_reason: SessionEnd | null
}

/** A server's page: the server and its open sessions (an admin sees everyone's, a member their own). */
/** Latest metrics an agent sent (every 30 s), kept by the relay in memory only. `at`: when the relay received them. */
export type Metrics = {
  cpu: number
  mem_used: number
  mem_total: number
  disks: { mount: string; used: number; total: number }[]
  load: number[]
  uptime: number
  at: number
}

/** A server with its latest metrics (null while offline or before the first report). */
export type ServerView = Server & {
  metrics: Metrics | null
  linux_user_supported: boolean
  self_update_supported: boolean
  self_uninstall_supported: boolean
}

export type ServerDetail = { server: ServerView; sessions: TerminalSession[]; updates?: AgentUpdate[] }

/** How long an agent may stay away before the server counts as down and an alert goes out. */
export const DOWN_AFTER_MS = 2 * 60 * 1000

const count = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
const MAX_DISKS = 8

/** An agent's metrics frame from untrusted JSON, or null. Bounded so it fits a socket attachment (2 KB). */
export function parseMetrics(value: unknown, at: number): Metrics | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { cpu, mem_used, mem_total, disks, load, uptime } = value as Record<string, unknown>
  if (!count(cpu, 100) || !count(mem_used) || !count(mem_total) || !count(uptime)) return null
  if (!Array.isArray(load) || load.length > 3 || !load.every(item => count(item))) return null
  if (!Array.isArray(disks) || disks.length > MAX_DISKS) return null
  const parsed: Metrics['disks'] = []
  for (const disk of disks) {
    if (!disk || typeof disk !== 'object') return null
    const { mount, used, total } = disk as Record<string, unknown>
    if (!shortText(mount, 64) || !count(used) || !count(total)) return null
    parsed.push({ mount: mount as string, used, total })
  }
  return { cpu, mem_used, mem_total, disks: parsed, load: load as number[], uptime, at }
}

/** Until when (epoch ms) the password confirmation of this login session lets it open terminals; null when it does not. */
export type Reauth = { until: number | null }

/** How long a password confirmation holds. */
export const REAUTH_MS = 10 * 60 * 1000
/** How long a session created by POST /api/servers/:id/sessions waits for its WebSocket. */
export const SESSION_CONNECT_MS = 60 * 1000

/**
 * How long a session keeps running while its page, or its server's agent, has lost its connection. The agent hangs up a
 * shell nobody resumed after the same time (`keepFor`, agent/session.go).
 */
export const RESUME_MS = 10 * 60 * 1000

/** Limits a session runs with, from the settings at the time it starts; `login`: hash of the login session it belongs to. */
export type SessionLimits = { idleMs: number; maxMs: number; login: string; linuxUser: string }

/** Terminal size from untrusted input: whole numbers from 1 to 1000. */
export function parseSize(cols: unknown, rows: unknown): { cols: number; rows: number } | null {
  const c = Number(cols), r = Number(rows)
  return Number.isInteger(c) && Number.isInteger(r) && c >= 1 && c <= 1000 && r >= 1 && r <= 1000 ? { cols: c, rows: r } : null
}

/**
 * Messages the relay sends a terminal page as text (bytes from the shell come as binary messages). `resumed` answers a
 * page that came back: the next binary message holds the `replay` bytes it missed (none when 0), which start at byte
 * `at` of the session's output; `reset`: they are not a continuation of what the page shows, so clear it first. `agent`:
 * the server lost its connection to the app, or is back; input is dropped in between.
 */
export type TerminalEvent = { t: 'exit'; code: number; reason?: string } | { t: 'resumed'; at: number; replay: number; reset: boolean } | { t: 'agent'; connected: boolean }

/**
 * A running session this login session may come back to (times in epoch ms). `connected`: a page still shows it, and
 * loses it to the one that resumes.
 */
export type ResumableSession = { id: number; startedAt: number; lastInput: number; connected: boolean; linux_user: string }

/** Close codes a terminal page sees, with what to tell the user. */
export const TERMINAL_CLOSE = {
  forced: 4003,
  idle: 4004,
  max: 4005,
  agentLost: 4006,
  /** The session was resumed by another connection (a duplicated tab). */
  takenOver: 4007,
  /** Nothing to resume: the session ended, or is not this login session's. */
  gone: 4008,
  /** Whoever opened it lost the right to: signed out, account disabled or deleted, new password or role, access taken away. */
  revoked: 4009,
} as const

/** A member's access to a server (`root` or an existing ordinary Linux account). */
export type Grant = {
  user_id: number
  user_name: string
  linux_user: string
  /** Privileged groups found when a non-root session opened (`null`: not checked yet, `[]`: none found). */
  privileged_groups: string[] | null
  granted_by: string | null
  created_at: string
}
/** One line of a server's access log. */
export type AccessLogEntry = { id: number; action: 'grant' | 'revoke' | 'change'; user_name: string; actor_name: string; linux_user: string; at: string }
/** The Akses tab: who besides admins may open terminals, and who changed it. */
export type ServerAccess = { grants: Grant[]; log: AccessLogEntry[] }

/** A session in the history, with whether its recording is still kept. */
export type SessionHistoryEntry = TerminalSession & { recording: boolean }

/** Choices when deleting session history in bulk: all finished sessions, or older than 7, 30, or 90 days (from end). */
export const HISTORY_DELETE_RANGES = ['all', 7, 30, 90] as const
export type HistoryDeleteRange = (typeof HISTORY_DELETE_RANGES)[number]

/** Parses a bulk history delete range from untrusted query/body input. */
export function parseHistoryDeleteRange(value: unknown): HistoryDeleteRange | null {
  if (value === 'all') return 'all'
  if (value === 7 || value === '7') return 7
  if (value === 30 || value === '30') return 30
  if (value === 90 || value === '90') return 90
  return null
}

/** Label for a bulk delete range, for logs and dialogs. */
export const historyDeleteRangeLabel = (range: HistoryDeleteRange | null): string =>
  range === null || range === 'all' ? 'semua sesi selesai' : `lebih dari ${range} hari`

/** Exact server-side preview count before bulk deletion. */
export type HistoryDeletePreview = {
  range: HistoryDeleteRange
  /** Finished sessions that will be deleted. */
  count: number
  /** Active sessions (running, resumable, or unexpired pending) that will not be deleted. */
  skipped: number
}

/** Result of deleting one or many history entries. */
export type HistoryDeleteResult = {
  deleted: number
  skipped: number
  range?: HistoryDeleteRange
}

/** One immutable audit entry of a session history deletion (shown to admins below the history list). */
export type HistoryDeletionEntry = {
  id: number
  server_id: number | null
  server_name: string
  actor_name: string
  at: string
  kind: 'single' | 'bulk'
  range_days: 7 | 30 | 90 | null
  deleted_count: number
  target_user_name: string | null
  target_started_at: string | null
}

/** Takes the place of a server's id where an admin asks for the sessions of deleted servers. */
export const DELETED_SERVERS = 'deleted'
/** The most sessions of deleted servers an admin sees, newest first. */
export const DELETED_HISTORY_MAX = 1000

/** How long recordings are kept. */
export const RECORDING_DAYS = 90
/** Recording stops at this size; the session goes on. */
export const RECORDING_MAX_BYTES = 50 * 1024 * 1024
/** R2 key prefix of a session's recording: chunks `rec/<sessionId>/<seq, 6 digits>`, joined in key order. */
export const recordingPrefix = (sessionId: number) => `rec/${sessionId}/`

/** Why a session ended, for people. */
export const END_LABELS: Record<SessionEnd, string> = {
  exit: 'Shell selesai',
  closed: 'Ditutup atau terputus',
  idle: 'Tidak aktif',
  max: 'Batas lama sesi',
  forced: 'Ditutup admin atau akses berakhir',
  agent_lost: 'Agent terputus',
}
