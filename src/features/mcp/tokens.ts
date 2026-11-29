// Opaque tokens and the fingerprints that bind a grant (docs/mcp/SPEC.md 7.3). Only SHA-256 hashes are stored.
const encoder = new TextEncoder()

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

export async function sha256Hex(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
}

/** Access token, refresh token, consent nonce, authorization code. */
export type TokenKind = 'at' | 'rt' | 'cn' | 'ac'

/** `mcp_<kind>_` and 256 random bits as 43 base64url characters. The prefix tells secret scanners what it is. */
export function newToken(kind: TokenKind): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return `mcp_${kind}_${btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`
}

/** The hash a token is stored under, or null when `token` is not shaped like one of ours (nothing else is ever hashed). */
export async function tokenHash(token: unknown, kind: TokenKind): Promise<string | null> {
  return typeof token === 'string' && new RegExp(`^mcp_${kind}_[A-Za-z0-9_-]{43}$`).test(token) ? sha256Hex(token) : null
}

/** Covers the canonical URL and the allowed clients: a change to either ends the grants made under the old values. */
export const configFingerprint = (binding: string) => sha256Hex(`mcp-config\n${binding}`)

/** Covers the account's password hash and role: a password change, a reset or a role change ends its grants. */
export const userFingerprint = (passwordHash: string, role: string) => sha256Hex(`mcp-user\n${role}\n${passwordHash}`)
