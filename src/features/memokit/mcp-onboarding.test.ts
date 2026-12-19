import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// The onboarding card (app/McpOnboarding.tsx) only uses the starter's routes. These checks pin the contract it relies on.
const connections = (cookie: string) => call('/api/mcp/connections', { cookie }).then(response => response.json()) as Promise<{ endpoint: string | null; connections: unknown[] }>
const save = (cookie: string, changes: Record<string, unknown>) => call('/api/admin/settings/mcp', { method: 'PUT', cookie, body: { changes } })

describe('memokit MCP onboarding', () => {
  it('starts with MCP off and has the address ready after one save of enabled, baseUrl and clients', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await connections(cookie)).toEqual({ connections: [], endpoint: null, canCreateToken: false })

    const current = await (await call('/api/admin/settings', { cookie })).json() as { settings: Record<string, { value: unknown }> }
    expect(current.settings['mcp.baseUrl'].value).toBe('')
    expect(current.settings['mcp.allowedClients'].value).toEqual([])

    const saved = await save(cookie, { 'mcp.enabled': true, 'mcp.baseUrl': 'https://app.example.com', 'mcp.allowedClients': ['claude', 'chatgpt'] })
    expect(saved.status).toBe(200)
    expect(await connections(cookie)).toMatchObject({ endpoint: 'https://app.example.com/mcp', connections: [] })
  })

  it('refuses an address that is not HTTPS, so the card can show why', async () => {
    const { cookie } = await bootstrapAdmin()
    const refused = await save(cookie, { 'mcp.enabled': true, 'mcp.baseUrl': 'http://app.example.com', 'mcp.allowedClients': ['claude'] })
    expect(refused.status).toBe(422)
    expect(Object.keys((await refused.json() as { errors: object }).errors)).toContain('mcp.baseUrl')
    expect((await connections(cookie)).endpoint).toBeNull()
  })

  it('does not let a member turn MCP on', async () => {
    const admin = await bootstrapAdmin()
    const member = await accountSession(admin.cookie, 'alice')
    const refused = await save(member, { 'mcp.enabled': true })
    expect([401, 403]).toContain(refused.status)
  })
})
