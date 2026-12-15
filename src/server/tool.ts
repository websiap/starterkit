// The shape of a tool a plugin exposes (docs/mcp/SPEC.md 4.2). Types and one identity helper only: no SDK, Hono, or
// database values, so a feature's `tools.ts` imports this without pulling in the registry (src/server/tools.ts).
import type { AuthUser } from '@/features/auth/contract'
import type { database } from './db'

/** The Durable Object handle a tool calls: the same one a route gets from `database(c.env)`. */
export type ToolDb = ReturnType<typeof database>

/** A JSON Schema object that forbids unknown properties, so a forged `user_id` is refused before any parser sees it. */
export type ToolSchema = {
  type: 'object'
  properties: Record<string, unknown>
  required?: readonly string[]
  additionalProperties: false
}

export type ToolFailure = { error: { code: string; message: string } }
export type ToolResult<Out> = { data: Out } | ToolFailure

/** A failure the tool reports on purpose: a stable code and an Indonesian message the caller may show. */
export const toolError = (code: string, message: string): ToolFailure => ({ error: { code, message } })

export type ToolDefinition<Args = unknown, Out = unknown> = {
  /** What it does, whose data it touches, and its side effects (publishing is outward-facing, delete is permanent). */
  description: string
  /**
   * `read` needs the `mcp:read` scope, `write` needs `mcp:write`. Match the RPC methods `run` calls: backup-lock
   * behavior comes from those methods, not from this field.
   */
  kind: 'read' | 'write'
  /** Who may call it. Default `user`: any active account. */
  access?: 'user' | 'admin'
  /**
   * Behavior hints for the client. They describe, they never authorize. A write tool is not destructive unless it
   * says so (the protocol would otherwise assume it is).
   */
  hints?: { destructive?: boolean; idempotent?: boolean }
  /** Built from the feature's `contract.ts` constants, never hand-copied numbers. */
  inputSchema: ToolSchema
  /** What `run` returns as `data`. Anything outside it (a hash, an internal column) is an internal error, not a result. */
  outputSchema: ToolSchema
  /**
   * The feature's own parser (for example `parseNote`): returns the typed arguments, or null when they are invalid.
   * The registry has already refused unknown fields, so a parser that ignores extra keys is safe here.
   */
  parse(args: unknown): Args | null
  /**
   * Runs in the Worker after authentication, like a route handler. `user` is the live account behind the token, never
   * an argument. Call the feature's existing RPC methods with `user.id`; ownership is checked there. `env` carries the
   * Worker's bindings (R2, secrets, etc.) when called from the Worker or passed to `callTool`.
   */
  run(db: ToolDb, user: AuthUser, args: Args, env?: Cloudflare.Env): Promise<ToolResult<Out>>
}

/**
 * What the consent page says a connection may do with this plugin's tools, one sentence per scope, in Indonesian
 * (for example `{ read: 'Membaca catatan Anda.' }`). A `tools.ts` exports it as `consent`. The page shows a sentence
 * only when the signing-in account can call one of the plugin's tools of that kind; without one it shows a generic line.
 */
export type ToolConsent = { read?: string; write?: string }

/** Identity function: lets TypeScript infer `Args` and `Out` from `parse` and `run`, and checks the rest. */
export const defineTool = <Args, Out>(tool: ToolDefinition<Args, Out>) => tool
