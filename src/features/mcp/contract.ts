// Shared by client and server: no React, Hono, or database imports.
import type { AuthUser } from '@/features/auth/contract'

export const MCP_SCOPES = ['mcp:read', 'mcp:write'] as const
export type McpScope = (typeof MCP_SCOPES)[number]

const isScope = (value: string): value is McpScope => (MCP_SCOPES as readonly string[]).includes(value)

/** Scopes as stored and as OAuth sends them: space-separated, known, no repeats, at least one. */
export function parseScopes(value: unknown): McpScope[] | null {
  if (typeof value !== 'string') return null
  const items = value.split(' ')
  return items.every(isScope) && new Set(items).size === items.length ? items : null
}

/** Manual credentials always include read access, with write access only by explicit choice. */
export function parseManualScopes(value: unknown): McpScope[] | null {
  return value === 'mcp:read' || value === 'mcp:read mcp:write' ? parseScopes(value) : null
}

/** How many days a manual token may live. A fixed list: every token ends. */
export const MANUAL_TOKEN_DAYS = [7, 30, 90, 365] as const
export type ManualTokenDays = (typeof MANUAL_TOKEN_DAYS)[number]
export const DEFAULT_TOKEN_DAYS: ManualTokenDays = 30
/** A token that may write ends sooner. */
const MAX_WRITE_DAYS = 90
export const MAX_TOKEN_NAME = 60

/** The lifetimes a manual token with `scopes` may have. */
export const tokenDaysFor = (scopes: readonly McpScope[]) => MANUAL_TOKEN_DAYS.filter(days => days <= MAX_WRITE_DAYS || !scopes.includes('mcp:write'))

/** The lifetime asked for, `DEFAULT_TOKEN_DAYS` when none was, or null when `scopes` do not allow it. */
export function parseTokenDays(value: unknown, scopes: readonly McpScope[]): ManualTokenDays | null {
  return value === undefined ? DEFAULT_TOKEN_DAYS : tokenDaysFor(scopes).find(days => days === value) ?? null
}

/** A manual token's name: trimmed, '' when left empty, or null when it cannot be one. */
export function parseTokenName(value: unknown): string | null {
  if (value === undefined) return ''
  if (typeof value !== 'string') return null
  const name = value.trim()
  return name.length <= MAX_TOKEN_NAME && !/[\u0000-\u001f\u007f-\u009f]/.test(name) ? name : null
}

/**
 * What `mcpAuthenticate` answers. `disabled` (MCP off or misconfigured) is a 404, `invalid_token` a 401 whatever the
 * cause (the caller never learns which check failed), `rate_limited` a 429 after `retryAfter` seconds.
 */
export type McpAuthResult =
  | { ok: true; user: AuthUser; grantId: number; scopes: McpScope[] }
  | { ok: false; reason: 'disabled' | 'invalid_token' | 'rate_limited'; retryAfter?: number }

/** One delegated connection of the signed-in user, for the connections page. `client` is the app, or a manual token's name. Times are ISO strings. */
export type McpConnection = { id: number; client: string; manual: boolean; scopes: McpScope[]; created_at: string; last_refreshed_at: string; expires_at: string }

/**
 * What GET /api/mcp/connections answers. `endpoint` is null while MCP is off. `clients`: the IDs of the presets
 * (clients.ts) this account may connect now, none when MCP is not open to its role; left out while MCP is off.
 */
export type McpListing = { connections: McpConnection[]; endpoint: string | null; canCreateToken: boolean; clients?: string[] }
