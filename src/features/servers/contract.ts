// Shared by client and server: no React, Hono, or database imports.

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
}

/** What an agent says about itself right after it connects (frame `hello`). */
export type AgentHello = { version: string; os: string; arch: string; hostname: string }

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
  const { version, os, arch, hostname } = value as Record<string, unknown>
  if (!shortText(version, 40) || !shortText(os) || !shortText(arch, 20) || !shortText(hostname, 253)) return null
  return { version, os, arch, hostname } as AgentHello
}

/** The one-line install command an admin runs on the server. */
export const installCommand = (origin: string, token: string) => `curl -fsSL ${origin}/install.sh | sudo sh -s ${token}`

/** How a terminal session ended. */
export type SessionEnd = 'exit' | 'closed' | 'idle' | 'max' | 'forced' | 'agent_lost'

/** A terminal session as the server page lists it. */
export type TerminalSession = {
  id: number
  server_id: number | null
  server_name: string
  user_id: number | null
  user_name: string
  started_at: string
  ended_at: string | null
  end_reason: SessionEnd | null
}

/** A server's page: the server and its open sessions (an admin sees everyone's, a member their own). */
export type ServerDetail = { server: Server; sessions: TerminalSession[] }

/** Until when (epoch ms) the password confirmation of this login session lets it open terminals; null when it does not. */
export type Reauth = { until: number | null }

/** How long a password confirmation holds. */
export const REAUTH_MS = 10 * 60 * 1000
/** How long a session created by POST /api/servers/:id/sessions waits for its WebSocket. */
export const SESSION_CONNECT_MS = 60 * 1000

/** Limits a session runs with, from the settings at the time it starts. */
export type SessionLimits = { idleMs: number; maxMs: number }

/** Terminal size from untrusted input: whole numbers from 1 to 1000. */
export function parseSize(cols: unknown, rows: unknown): { cols: number; rows: number } | null {
  const c = Number(cols), r = Number(rows)
  return Number.isInteger(c) && Number.isInteger(r) && c >= 1 && c <= 1000 && r >= 1 && r <= 1000 ? { cols: c, rows: r } : null
}

/** Messages the relay sends a terminal page as text (bytes from the shell come as binary messages). */
export type TerminalEvent = { t: 'exit'; code: number }

/** Close codes a terminal page sees, with what to tell the user. */
export const TERMINAL_CLOSE = {
  forced: 4003,
  idle: 4004,
  max: 4005,
  agentLost: 4006,
} as const

/** A member's root access to a server. */
export type Grant = { user_id: number; user_name: string; granted_by: string | null; created_at: string }
/** One line of a server's access log. */
export type AccessLogEntry = { id: number; action: 'grant' | 'revoke'; user_name: string; actor_name: string; at: string }
/** The Akses tab: who besides admins may open terminals, and who changed it. */
export type ServerAccess = { grants: Grant[]; log: AccessLogEntry[] }

/** A session in the history, with whether its recording is still kept. */
export type SessionHistoryEntry = TerminalSession & { recording: boolean }

/** How long recordings are kept. */
export const RECORDING_DAYS = 90
/** Recording stops at this size; the session goes on. */
export const RECORDING_MAX_BYTES = 50 * 1024 * 1024
/** R2 key prefix of a session's recording: chunks `rec/<sessionId>/<seq, 6 digits>`, joined in key order. */
export const recordingPrefix = (sessionId: number) => `rec/${sessionId}/`

/** Why a session ended, for people. */
export const END_LABELS: Record<SessionEnd, string> = {
  exit: 'Shell selesai',
  closed: 'Ditutup pengguna',
  idle: 'Tidak aktif',
  max: 'Batas lama sesi',
  forced: 'Ditutup admin',
  agent_lost: 'Agent terputus',
}
