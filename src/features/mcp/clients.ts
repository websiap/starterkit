// Reviewed OAuth client presets (docs/mcp/SPEC.md 7.2). Pure: the settings declaration and the admin bundle read it.
// No client is trusted unless an admin selects its preset. Each URL and redirect comes from the client's own
// documentation or published metadata document (docs/mcp/PLAN.md, Task 1 log), never from a guess.

import { t } from '@/locale'
export type ClientPreset = {
  /** What the admin selects (`mcp.allowedClients`) and what is stored. */
  id: string
  /** The admin's checkbox text: the client and where it runs. */
  label: string
  /** What users see on the consent page and in their connections: the client's own name. */
  name: string
  /** The OAuth `client_id`: the client's metadata document URL (CIMD), or a fixed name for a development preset. */
  clientId: string
  /** Exact redirect URIs. */
  redirectUris: string[]
  /**
   * For a client that registers itself (`POST /oauth/register`, SPEC 7.2) and whose redirect URI changes per user:
   * a URI is also allowed when it matches one of these. The registration is stateless: it only checks the URIs.
   */
  redirectPatterns?: RegExp[]
  /** Offers `POST /oauth/register`. Needs `redirectPatterns`. */
  dynamic?: boolean
  /** Usable only while the canonical URL is a loopback HTTP origin. */
  development?: boolean
}

export const CODING_AGENT_ID = 'coding-agent'
export const CLAUDE_CODE_CLIENT_ID = 'https://claude.ai/oauth/claude-code-client-metadata'
export const CODEX_CLIENT_ID = 'https://chatgpt.com/oauth/codex/client.json'

export const NATIVE_CLIENT_IDS = [CLAUDE_CODE_CLIENT_ID, CODEX_CLIENT_ID] as const
export const NATIVE_RELAY_URIS = [
  'https://vscode.dev/redirect',
  'https://insiders.vscode.dev/redirect',
  'https://www.cursor.com/agents/mcp/oauth/callback',
  'https://cursor.com/agents/mcp/oauth/callback',
]

const validLoopbackUri = (uri: string, callbackOnly: boolean) => {
  if (uri.length > 512 || /[\\\s?#]/.test(uri) || /\/\/[^/]*@/.test(uri)) return null
  const match = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?(\/[^?#]*)?$/.exec(uri)
  if (!match || (match[2] !== undefined && (Number(match[2]) < 1 || Number(match[2]) > 65535))) return null
  const path = match[3] ?? '/'
  if (callbackOnly && (match[1] === '[::1]' || path !== '/callback')) return null
  try {
    const url = new URL(uri)
    return url.pathname === path ? url : null
  } catch { return null }
}

/** Normalize loopback ports while retaining only exact approved relay URIs. */
export function normalizeNativeRedirect(uri: string): string | null {
  const url = validLoopbackUri(uri, false)
  if (url) return `http://${url.hostname}${url.pathname}`
  return NATIVE_RELAY_URIS.includes(uri) ? uri : null
}

export const isNativeClientId = (clientId: string) => NATIVE_CLIENT_IDS.includes(clientId as typeof NATIVE_CLIENT_IDS[number])
/** A client that registered itself: the name it sends proves nothing, so people see this one. */
export const nativeClientName = t('Coding agent')
const PINNED_NAMES: Record<string, string> = { [CLAUDE_CODE_CLIENT_ID]: 'Claude Code', [CODEX_CLIENT_ID]: 'Codex' }

export function nativeRedirectAllowed(clientId: string, uri: string): boolean {
  if (isNativeClientId(clientId)) return !!validLoopbackUri(uri, true)
  return /^mcp_native_[A-Za-z0-9_-]{43}$/.test(clientId) && normalizeNativeRedirect(uri) !== null
}

/** What people see for an OAuth client, on the consent page and in their connections. */
export const clientName = (clientId: string) => CLIENT_PRESETS.find(preset => preset.id !== CODING_AGENT_ID && preset.clientId === clientId)?.name
  ?? PINNED_NAMES[clientId] ?? (/^mcp_native_[A-Za-z0-9_-]{43}$/.test(clientId) ? nativeClientName : clientId)

export const CLIENT_PRESETS: ClientPreset[] = [
  { id: 'claude', name: 'Claude', label: t('Claude (claude.ai, aplikasi desktop dan seluler)'), clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata', redirectUris: ['https://claude.ai/api/mcp/auth_callback'] },
  { id: 'chatgpt', name: 'ChatGPT', label: 'ChatGPT', clientId: 'https://chatgpt.com/oauth/client.json', redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'] },
  {
    id: 'gemini', name: 'Gemini', label: 'Gemini (Google)', clientId: 'gemini', redirectUris: [], dynamic: true,
    redirectPatterns: [/^https:\/\/oauth-redirect(?:-sandbox|-test)?\.googleusercontent\.com\/[ra]\/[A-Za-z0-9_.~-]+(?:\/[A-Za-z0-9_.~-]+)*$/],
  },
  { id: 'inspector', name: 'MCP Inspector', label: t('MCP Inspector (khusus pengembangan lokal)'), clientId: 'mcp-inspector-dev', redirectUris: ['http://127.0.0.1:6274/oauth/callback', 'http://127.0.0.1:6276/oauth/callback'], development: true },
  { id: CODING_AGENT_ID, name: t('Coding agent'), label: t('Coding agent'), clientId: CODING_AGENT_ID, redirectUris: [...NATIVE_RELAY_URIS] },
]

/** Whether `uri` is one of the preset's exact redirect URIs or matches its patterns. */
export const allowsRedirect = (preset: ClientPreset, uri: string) => preset.redirectUris.includes(uri) || (preset.redirectPatterns?.some(pattern => pattern.test(uri)) ?? false)

