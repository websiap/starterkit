// Enrollment tokens and agent secrets: made and hashed in the Worker, so the database only ever sees SHA-256 hashes.

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

/** 32 random bytes as 64 hex characters. */
export const randomSecret = () => hex(crypto.getRandomValues(new Uint8Array(32)))

export const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))

/** An agent's credential is `<serverId>.<secret>`. */
export const agentCredential = (serverId: number, secret: string) => `${serverId}.${secret}`

/** The server id and secret of an `Authorization: Bearer <serverId>.<secret>` header, or null. */
export function parseAgentCredential(header: string | undefined): { serverId: number; secret: string } | null {
  const match = header?.match(/^Bearer ([1-9]\d{0,15})\.([a-f0-9]{64})$/)
  return match ? { serverId: Number(match[1]), secret: match[2] } : null
}

/** A one-time enrollment token as the install command carries it. */
export const isTokenShape = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
