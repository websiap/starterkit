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

/**
 * What `mcpAuthenticate` answers. `disabled` (MCP off or misconfigured) is a 404, `invalid_token` a 401 whatever the
 * cause (the caller never learns which check failed), `rate_limited` a 429 after `retryAfter` seconds.
 */
export type McpAuthResult =
  | { ok: true; user: AuthUser; grantId: number; scopes: McpScope[] }
  | { ok: false; reason: 'disabled' | 'invalid_token' | 'rate_limited'; retryAfter?: number }

/** One delegated connection of the signed-in user, for the connections page. Times are ISO strings. */
export type McpConnection = { id: number; client: string; manual: boolean; scopes: McpScope[]; created_at: string; last_refreshed_at: string; expires_at: string }
