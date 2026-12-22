// The tools of this build: every src/features/<name>/tools.ts, validated once at import, and the helper that runs one
// call (docs/mcp/SPEC.md 4). A bad file throws here, so the Worker does not start instead of exposing a wrong tool.
// Worker side only: it never touches `Db`; a tool calls the feature's RPC methods like a route does.
import { fromJsonSchema, type JsonSchemaType } from '@modelcontextprotocol/server'
import type { AuthUser } from '@/features/auth/contract'
import type { McpScope } from '@/features/mcp/contract'
import { BUSY_MESSAGE, isBusy } from './lock'
import { plugins, type ResolvedPlugins } from './plugins'
import type { ToolConsent, ToolDb, ToolDefinition, ToolSchema } from './tool'
import { t } from '@/locale'

export type RegisteredTool = ToolDefinition & {
  /** `<plugin>.<operation>`: also the MCP tool name. */
  id: string
  scope: McpScope
  /** The consent page's sentence for this tool's plugin and scope (`consent` in its `tools.ts`), or null for the generic one. */
  consent: string | null
  /** Checks `run`'s data against `outputSchema` (the SDK's validator, bundled for workerd). */
  checkOutput: (data: unknown) => boolean
}

/** Tools by ID, sorted by ID. Immutable, and holds no user, grant or request. */
export type ToolRegistry = ReadonlyMap<string, RegisteredTool>

const OPERATION = /^[A-Za-z0-9_-]+$/
// The MCP tool-name rule of the chosen revision (1 to 128 of letters, digits, `_`, `-`, `.`).
const MAX_NAME = 128

const MAX_CONSENT = 200

/** A tool module as `import.meta.glob` returns it. */
export type ToolModule = { default: Record<string, ToolDefinition>; consent?: ToolConsent }

const isSchema = (value: unknown): value is ToolSchema =>
  !!value && typeof value === 'object' && (value as ToolSchema).type === 'object' && (value as ToolSchema).additionalProperties === false

/** Validates and sorts tool modules, keyed by path as `import.meta.glob` returns them. Pure, for tests. */
export function resolveTools(modules: Record<string, ToolModule>, resolved: ResolvedPlugins): ToolRegistry {
  const known = new Set(resolved.all.map(plugin => plugin.name))
  const active = new Set(resolved.active.map(plugin => plugin.name))
  const found: RegisteredTool[] = []
  for (const [path, { default: map, consent = {} }] of Object.entries(modules)) {
    const owner = /\/features\/([^/]+)\/tools\.ts$/.exec(path)?.[1]
    if (!owner || !known.has(owner)) throw new Error(`${path}: tools belong to the plugin of the same folder, and "${owner}" is not one.`)
    if (!map || typeof map !== 'object') throw new Error(`${path}: the default export must be an object of tools keyed by ID.`)
    if (!consent || typeof consent !== 'object' || Object.entries(consent).some(([kind, text]) => (kind !== 'read' && kind !== 'write') || typeof text !== 'string' || !text.trim() || text.length > MAX_CONSENT)) {
      throw new Error(`${path}: consent must be an object of "read" and "write" sentences, each 1 to ${MAX_CONSENT} characters.`)
    }
    if (!active.has(owner)) continue
    for (const [id, tool] of Object.entries(map)) {
      const name = id.startsWith(`${owner}.`) ? id.slice(owner.length + 1) : null
      if (name === null || !OPERATION.test(name) || id.length > MAX_NAME) {
        throw new Error(`${path}: tool "${id}" must be named "${owner}.<operation>" (letters, digits, "_" and "-", at most ${MAX_NAME} characters).`)
      }
      if (typeof tool.description !== 'string' || !tool.description.trim()) throw new Error(`${path}: tool "${id}" needs a description.`)
      if (tool.kind !== 'read' && tool.kind !== 'write') throw new Error(`${path}: tool "${id}" needs kind "read" or "write".`)
      if (tool.access !== undefined && tool.access !== 'user' && tool.access !== 'admin') throw new Error(`${path}: tool "${id}" has an unknown access "${String(tool.access)}".`)
      if (!isSchema(tool.inputSchema) || !isSchema(tool.outputSchema)) {
        throw new Error(`${path}: tool "${id}" needs object schemas with additionalProperties: false (input and output).`)
      }
      if (typeof tool.parse !== 'function' || typeof tool.run !== 'function') throw new Error(`${path}: tool "${id}" needs parse and run.`)
      const output = fromJsonSchema(tool.outputSchema as JsonSchemaType)['~standard']
      found.push({ ...tool, id, scope: tool.kind === 'read' ? 'mcp:read' : 'mcp:write', consent: consent[tool.kind] ?? null, checkOutput: data => !('issues' in (output.validate(data) as object)) })
    }
  }
  return new Map(found.sort((a, b) => (a.id < b.id ? -1 : 1)).map(tool => [tool.id, tool]))
}

const modules = import.meta.glob<ToolModule>('/src/features/*/tools.ts', { eager: true })

/** The tools of this build: those of the active plugins. */
export const tools = resolveTools(modules, plugins)

export type ConsentLine = { scope: McpScope; text: string }

const GENERIC: Record<McpScope, (plugin: string) => string> = {
  'mcp:read': plugin => t('Membaca data fitur {plugin} yang bisa dibuka akun Anda.', { plugin }),
  'mcp:write': plugin => t('Mengubah data fitur {plugin} atas nama Anda.', { plugin }),
}
const NOTHING: Record<McpScope, string> = {
  'mcp:read': t('Membaca data yang bisa dibuka akun Anda.'),
  'mcp:write': t('Mengubah data atas nama Anda.'),
}

/**
 * What the consent page lists for `scopes`: one line per plugin with a tool of that scope the account's role may call,
 * in its `consent` words, or a generic line naming the plugin. A scope with no such tool keeps one generic line.
 */
export function consentLines(registry: ToolRegistry, scopes: readonly McpScope[], role: AuthUser['role']): ConsentLine[] {
  return scopes.flatMap(scope => {
    const lines = new Map<string, string>()
    for (const tool of registry.values()) {
      const plugin = tool.id.slice(0, tool.id.indexOf('.'))
      if (tool.scope !== scope || (tool.access === 'admin' && role !== 'admin') || lines.has(plugin)) continue
      lines.set(plugin, tool.consent ?? GENERIC[scope](plugin))
    }
    return lines.size ? [...lines.values()].map(text => ({ scope, text })) : [{ scope, text: NOTHING[scope] }]
  })
}

/** Who is calling: what `mcpAuthenticate` answered for this request. `adminTools` is false for an admin a plugin's `adminAccess` refused. */
export type ToolCaller = { user: AuthUser; grantId: number; scopes: readonly McpScope[]; adminTools?: boolean }

/** Why the caller may not use `tool`, or null when it may. `insufficient_scope` is an OAuth challenge, `forbidden` is not. */
export function denial(tool: RegisteredTool, caller: ToolCaller): 'insufficient_scope' | 'forbidden' | null {
  if (!caller.scopes.includes(tool.scope)) return 'insufficient_scope'
  return tool.access === 'admin' && (caller.user.role !== 'admin' || caller.adminTools === false) ? 'forbidden' : null
}

export type ToolOutcome = { ok: true; data: unknown } | { ok: false; code: string; message: string }

const failure = (code: string, message: string): ToolOutcome => ({ ok: false, code, message })

async function execute(tool: RegisteredTool, db: ToolDb, caller: ToolCaller, args: unknown, env?: Cloudflare.Env): Promise<ToolOutcome> {
  const input = args === undefined ? {} : args
  if (!input || typeof input !== 'object' || Array.isArray(input)) return failure('invalid_input', t('Masukan {id} harus berupa objek.', { id: tool.id }))
  const unknown = Object.keys(input).find(key => !Object.hasOwn(tool.inputSchema.properties, key))
  if (unknown !== undefined) return failure('invalid_input', t('Masukan {id} memuat field yang tidak dikenal: {field}.', { id: tool.id, field: unknown.slice(0, 40) }))
  const parsed = tool.parse(input)
  if (parsed === null) return failure('invalid_input', t('Masukan {id} tidak valid. Periksa skema masukan tool ini.', { id: tool.id }))
  const result = await tool.run(db, caller.user, parsed, env)
  if ('error' in result) return failure(result.error.code, result.error.message)
  if (!tool.checkOutput(result.data)) throw new Error(`${tool.id} returned data outside its output schema.`)
  return { ok: true, data: result.data }
}

/**
 * Runs one call: tool exists, caller's scope and access allow it, arguments are known and valid, the tool runs, and its
 * data fits its output schema. Never throws: an unexpected error becomes a sanitized `internal` failure. Writes one
 * Worker log line (tool, user, grant, outcome, duration), never arguments, results or tokens.
 */
export async function callTool(registry: ToolRegistry, db: ToolDb, caller: ToolCaller, name: string, args: unknown, env?: Cloudflare.Env): Promise<ToolOutcome> {
  const started = Date.now()
  const tool = registry.get(name)
  let outcome: ToolOutcome
  if (!tool) outcome = failure('unknown_tool', t('Tool tidak ditemukan.'))
  else {
    const refused = denial(tool, caller)
    if (refused) outcome = failure(refused, refused === 'insufficient_scope' ? t('Izin koneksi ini tidak mencakup tool tersebut.') : t('Tool ini hanya untuk administrator.'))
    else {
      outcome = await execute(tool, db, caller, args, env).catch((error: unknown) => {
        if (isBusy(error)) return failure('busy', BUSY_MESSAGE)
        console.error(`mcp tool ${tool.id} failed: ${error instanceof Error ? error.name : 'unknown error'}`)
        return failure('internal', t('Terjadi kesalahan server. Coba lagi; perubahan belum dikonfirmasi tersimpan.'))
      })
    }
  }
  console.info(JSON.stringify({ event: 'mcp.tool', tool: tool?.id ?? 'unknown', user: caller.user.id, grant: caller.grantId, outcome: outcome.ok ? 'ok' : outcome.code, ms: Date.now() - started }))
  return outcome
}
