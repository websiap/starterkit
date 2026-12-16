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

export const CLIENT_PRESETS: ClientPreset[] = [
  { id: 'claude', name: 'Claude', label: t('Claude (claude.ai, aplikasi desktop dan seluler)'), clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata', redirectUris: ['https://claude.ai/api/mcp/auth_callback'] },
  { id: 'chatgpt', name: 'ChatGPT', label: 'ChatGPT', clientId: 'https://chatgpt.com/oauth/client.json', redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'] },
  // Gemini registers itself (DCR) and then uses a per-user path on Google's OAuth relay. The six patterns are the ones
  // Google documents (the production, sandbox and test relay hosts, `/r/` and `/a/` paths); no query string.
  {
    id: 'gemini', name: 'Gemini', label: 'Gemini (Google)', clientId: 'gemini', redirectUris: [], dynamic: true,
    redirectPatterns: [/^https:\/\/oauth-redirect(?:-sandbox|-test)?\.googleusercontent\.com\/[ra]\/[A-Za-z0-9_.~-]+(?:\/[A-Za-z0-9_.~-]+)*$/],
  },
  // The Inspector has no hosted metadata document: it runs with `--client-id mcp-inspector-dev`, never fetched.
  { id: 'inspector', name: 'MCP Inspector', label: t('MCP Inspector (khusus pengembangan lokal)'), clientId: 'mcp-inspector-dev', redirectUris: ['http://127.0.0.1:6274/oauth/callback', 'http://127.0.0.1:6276/oauth/callback'], development: true },
]

/** Whether `uri` is one of the preset's exact redirect URIs or matches its patterns. */
export const allowsRedirect = (preset: ClientPreset, uri: string) => preset.redirectUris.includes(uri) || (preset.redirectPatterns?.some(pattern => pattern.test(uri)) ?? false)

export const presetByClientId = (clientId: string) => CLIENT_PRESETS.find(preset => preset.clientId === clientId)
