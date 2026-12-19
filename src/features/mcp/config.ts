// What the MCP settings mean at runtime. Pure: the settings validation and the Durable Object both use it.
import { CLIENT_PRESETS, CODING_AGENT_ID, NATIVE_CLIENT_IDS, type ClientPreset } from './clients'

export type McpSettings = { enabled: boolean; baseUrl: string; allowedClients: string[]; access: McpAccess }

/** Who may connect: every active account (`user`), or admins only. Not in the fingerprint: a change pauses, never revokes. */
export type McpAccess = 'user' | 'admin'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** The origin of a typed base URL, or null: HTTPS (HTTP only for a loopback host), no path, query, fragment or userinfo. */
export function canonicalBaseUrl(value: string): string | null {
  const typed = value.trim()
  if (typed.includes('?') || typed.includes('#')) return null
  let url: URL
  try { url = new URL(typed) } catch { return null }
  if (url.username || url.password || url.pathname !== '/') return null
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  return secure ? url.origin : null
}

export type McpRuntime = {
  origin: string
  /** The protected resource: `<origin>/mcp`. */
  resource: string
  /** Selected presets that may be used with this origin. */
  clients: ClientPreset[]
  /** What the configuration fingerprint covers: the origin and the sorted client IDs. */
  binding: string
  access: McpAccess
}

export function codingAgentsAllowed(config: McpRuntime): boolean {
  return config.clients.some(client => client.id === CODING_AGENT_ID)
}

const NATIVE_CLIENT_ID = /^mcp_native_[A-Za-z0-9_-]{43}$/

export function oauthClientAllowed(config: McpRuntime, clientId: unknown): clientId is string {
  return typeof clientId === 'string' && clientId !== 'mcp-manual' && clientId !== CODING_AGENT_ID
    && (config.clients.some(preset => preset.id !== CODING_AGENT_ID && preset.clientId === clientId)
      || (codingAgentsAllowed(config) && (NATIVE_CLIENT_IDS.includes(clientId as typeof NATIVE_CLIENT_IDS[number]) || NATIVE_CLIENT_ID.test(clientId))))
}

/** Whether an account of `role` may authorize, call and refresh under `config`. */
export const mcpAllows = (config: McpRuntime, role: 'admin' | 'member') => config.access === 'user' || role === 'admin'

/** Origins of the allowed clients' redirect URIs: the only browser origins that get CORS headers (a browser-based client such as the Inspector). */
export const browserOrigins = (config: McpRuntime) => [...new Set(config.clients.flatMap(client => client.redirectUris.map(uri => new URL(uri).origin)))]

/**
 * The live configuration, or null when MCP is off or not usable: disabled, no valid canonical URL, or no allowed
 * client. A development preset counts only while the origin is loopback HTTP.
 */
export function runtimeOf(settings: McpSettings): McpRuntime | null {
  if (!settings.enabled) return null
  const origin = canonicalBaseUrl(settings.baseUrl)
  if (!origin) return null
  const loopback = origin.startsWith('http:')
  const clients = CLIENT_PRESETS.filter(preset => settings.allowedClients.includes(preset.id) && (!preset.development || loopback))
  if (clients.length === 0) return null
  return { origin, resource: `${origin}/mcp`, clients, binding: JSON.stringify([origin, clients.map(preset => preset.id).sort()]), access: settings.access }
}
