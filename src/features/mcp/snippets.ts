// Commands and configuration that connect an AI app, with the address (and a manual token) filled in. Pure: the
// connections page shows them. Each form comes from the app's own documentation:
// - Claude Code (2026-12-30): https://code.claude.com/docs/en/mcp ("Add a remote HTTP server", "User scope")
// - Codex (2026-12-30): https://learn.chatgpt.com/docs/extend/mcp ("Streamable HTTP servers"), and `codex mcp add --help` for --url
// - Grok Build, formerly Cursor (2027-01-01): https://docs.grok.com/build/agents-window/mcp (Agents Window; still uses
//   `~/.cursor/mcp.json`, `Customize`, and `https://www.cursor.com/agents/mcp/oauth/callback` + `http://localhost:8787/callback`)
//   and https://docs.grok.com/build/agents-window/mcp/install-links (still `cursor://anysphere.cursor-deeplink/mcp/install`).
//   Terminal UI (`grok mcp add`, `~/.grok/config.toml`) is a separate surface: https://docs.grok.com/build/features/mcp-servers

/** Names Claude Code keeps for its own servers. */
const RESERVED = ['workspace', 'claude-in-chrome', 'computer-use', 'claude-preview', 'claude-browser']

/** The server's name in an app's configuration, from the site's title: letters, digits and hyphens, which every app takes. */
export function serverName(title: string): string {
  const name = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '')
  return !name ? 'mcp-app' : RESERVED.includes(name) ? `${name}-app` : name
}

const bearer = (token: string) => `Bearer ${token}`

/** `--scope user`: for every folder, not only the one the command runs in. */
export const claudeCodeCommand = (name: string, url: string, token?: string) =>
  `claude mcp add --transport http ${name} --scope user ${url}${token ? ` --header "Authorization: ${bearer(token)}"` : ''}`

export const codexCommand = (name: string, url: string) => `codex mcp add ${name} --url ${url}`
export const codexLogin = (name: string) => `codex mcp login ${name}`

/** For `~/.codex/config.toml`. */
export const codexConfig = (name: string, url: string, token: string) =>
  `[mcp_servers.${name}]\nurl = ${JSON.stringify(url)}\nhttp_headers = { Authorization = ${JSON.stringify(bearer(token))} }`

/** The `mcpServers` form that Grok Build (formerly Cursor, `~/.cursor/mcp.json`) and many other apps read. */
export const jsonConfig = (name: string, url: string, token?: string) =>
  JSON.stringify({ mcpServers: { [name]: { url, ...(token && { headers: { Authorization: bearer(token) } }) } } }, null, 2)

/** Opens Grok Build (formerly Cursor), which asks before it installs the server. */
export const cursorInstallLink = (name: string, url: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`
