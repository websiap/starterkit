import { describe, expect, it } from 'vitest'
import { claudeCodeCommand, codexConfig, cursorInstallLink, jsonConfig, serverName } from './snippets'

const URL_ = 'https://app.example.com/mcp'

describe('what the connections page tells people to copy', () => {
  it('names the server safely for a shell, TOML and JSON, whatever the site is called', () => {
    for (const [title, name] of [['Toko Bu Sri', 'toko-bu-sri'], ['Café & Résto!', 'cafe-resto'], ['  --x-- ', 'x'], ['"; rm -rf ~ #', 'rm-rf'], ['日本', 'mcp-app'], ['', 'mcp-app'], ['Workspace', 'workspace-app']]) {
      expect(serverName(title!), title).toBe(name)
    }
    expect(serverName('Nama yang sangat panjang sekali untuk sebuah situs web')).toMatch(/^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/)
  })

  it('leaves the token out unless there is one', () => {
    expect(claudeCodeCommand('toko', URL_)).toBe(`claude mcp add --transport http toko --scope user ${URL_}`)
    expect(claudeCodeCommand('toko', URL_, 'mcp_at_x')).toBe(`claude mcp add --transport http toko --scope user ${URL_} --header "Authorization: Bearer mcp_at_x"`)
    expect(JSON.parse(jsonConfig('toko', URL_))).toEqual({ mcpServers: { toko: { url: URL_ } } })
    expect(JSON.parse(jsonConfig('toko', URL_, 'mcp_at_x'))).toEqual({ mcpServers: { toko: { url: URL_, headers: { Authorization: 'Bearer mcp_at_x' } } } })
    expect(codexConfig('toko', URL_, 'mcp_at_x')).toBe(`[mcp_servers.toko]\nurl = "${URL_}"\nhttp_headers = { Authorization = "Bearer mcp_at_x" }`)
  })

  it('packs the address into the Grok Build (formerly Cursor) install link', () => {
    const link = new URL(cursorInstallLink('toko', URL_))
    expect(link.protocol).toBe('cursor:')
    expect(link.searchParams.get('name')).toBe('toko')
    expect(JSON.parse(atob(link.searchParams.get('config')!))).toEqual({ url: URL_ })
  })
})
