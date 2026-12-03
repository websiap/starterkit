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
