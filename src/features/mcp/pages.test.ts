import { afterEach, describe, expect, it } from 'vitest'
import { accountSession, call } from '../../../tests/helpers'
import type { McpConnection, McpListing } from './contract'
import { PROJECT, you } from '@/app.config'
import { mcpWriteNotice } from './admin/McpGuide'
import { BASE_URL, CLAUDE, issue, latestUserId, mcpWorld, saveMcp } from './testing'

// What the browser pages of Task 6 are built from: the consent page's markup and the connections API. How they look
// and behave is checked in the browser (docs/mcp/PLAN.md Task 6).

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const CHALLENGE = 'x'.repeat(43)

const consent = (cookie: string, scope: string, ip: string) => call(`/oauth/authorize?${new URLSearchParams({
  response_type: 'code', client_id: CLAUDE, redirect_uri: REDIRECT, code_challenge: CHALLENGE, code_challenge_method: 'S256',
  scope, resource: `${BASE_URL}/mcp`, state: 's',
})}`, { cookie, ip })

describe('the consent page', () => {
  it('names the app, where it returns to and the account, and marks the write permission', async () => {
    const { alice } = await mcpWorld()
    const read = await (await consent(alice, 'mcp:read', '198.51.100.201')).text()
    expect(read).toContain(`Izinkan Claude memakai ${you('akun Anda', 'akunmu')}?`)
    expect(read).toContain('https://claude.ai')
    expect(read).toContain('alice')
    expect(read).not.toContain('class="write"')

    const write = await (await consent(alice, 'mcp:read mcp:write', '198.51.100.202')).text()
    expect(write).toContain('class="write"')
  })

  it('loads nothing from another site, carries only its one-time nonce, and is never cached', async () => {
    const { alice } = await mcpWorld()
    const response = await consent(alice, 'mcp:read', '198.51.100.203')
    const html = await response.text()
    expect(response.headers.get('cache-control')).toBe('no-store')
    // Found in a real browser: `no-referrer` makes the consent form's POST carry `Origin: null`, which the decision refuses.
    expect(response.headers.get('referrer-policy')).toBe('same-origin')
    expect(html).not.toMatch(/(?:src|href)="https?:/)
    expect(html).not.toContain('@import')
    expect(html.match(/<input[^>]*>/g)).toHaveLength(1)
    expect(html).toMatch(/<input type="hidden" name="nonce" value="[^"]{20,}"/)
    expect(html).not.toMatch(/access_token|refresh_token|code_challenge|code_verifier/)
  })

  const ownNav = PROJECT.nav
  afterEach(() => { if (ownNav === undefined) delete PROJECT.nav; else PROJECT.nav = ownNav })

  it('uses the renamed Koneksi MCP sidebar label in its link', async () => {
    PROJECT.nav = { rename: { '/app/mcp': 'Asisten AI' } }
    const { alice } = await mcpWorld()
    const html = await (await consent(alice, 'mcp:read', '198.51.100.204')).text()
    expect(html).toContain('<a href="/app/mcp">Asisten AI</a>')
  })
})

describe('MCP guide write notice', () => {
  it('names notes only when the notes plugin is enabled', () => {
    expect(mcpWriteNotice(true)).toContain('catatan pengguna')
    expect(mcpWriteNotice(false)).not.toMatch(/catatan/i)
    expect(mcpWriteNotice(false)).toContain('hanya dapat mengubah data pada fitur yang menyediakannya')
  })
})

describe('GET /api/mcp/connections', () => {
  it('lists only the signed-in user’s connections and the address to connect to', async () => {
    const { admin, alice, aliceId } = await mcpWorld()
    const bob = await accountSession(admin, 'bob')
    const bobId = await latestUserId()
    await issue(aliceId, ['mcp:read', 'mcp:write'])
    await issue(bobId)

    const mine = await (await call('/api/mcp/connections', { cookie: alice })).json<{ connections: McpConnection[]; endpoint: string | null }>()
    expect(mine.endpoint).toBe(`${BASE_URL}/mcp`)
    expect(mine.connections).toHaveLength(1)
    expect(mine.connections[0]).toMatchObject({ client: 'Claude', scopes: ['mcp:read', 'mcp:write'] })
    expect((await (await call('/api/mcp/connections', { cookie: bob })).json<{ connections: unknown[] }>()).connections).toHaveLength(1)
  })

  it('names the apps this account may connect now', async () => {
    const { admin, alice } = await mcpWorld()
    const clients = async (cookie: string) => (await (await call('/api/mcp/connections', { cookie })).json<McpListing>()).clients
    expect(await clients(alice)).toEqual(['claude'])
    await saveMcp(admin, { 'mcp.allowedClients': ['coding-agent', 'chatgpt', 'inspector'] })
    expect(await clients(alice)).toEqual(['chatgpt', 'coding-agent']) // the Inspector only runs against localhost
    await saveMcp(admin, { 'mcp.access': 'admin' })
    expect(await clients(alice)).toEqual([])
    expect(await clients(admin)).toEqual(['chatgpt', 'coding-agent'])
    await saveMcp(admin, { 'mcp.enabled': false })
    expect(await clients(admin)).toBeUndefined()
  })

  it('lets an admin make a manual token whenever MCP runs and Coding agent is allowed, so the page can name the reason', async () => {
    const { admin } = await mcpWorld()
    const listing = async () => (await call('/api/mcp/connections', { cookie: admin })).json<McpListing>()
    await saveMcp(admin, { 'mcp.access': 'admin' })
    expect(await listing()).toMatchObject({ endpoint: `${BASE_URL}/mcp`, canCreateToken: false })
    await saveMcp(admin, { 'mcp.allowedClients': ['claude', 'coding-agent'] })
    expect(await listing()).toMatchObject({ endpoint: `${BASE_URL}/mcp`, canCreateToken: true })
  })

  it('still lists connections while MCP is off, with no address, so they can be revoked', async () => {
    const { admin, alice, aliceId } = await mcpWorld()
    await issue(aliceId)
    await saveMcp(admin, { 'mcp.enabled': false })
    const off = await (await call('/api/mcp/connections', { cookie: alice })).json<{ connections: McpConnection[]; endpoint: string | null }>()
    expect(off.endpoint).toBeNull()
    expect(off.connections).toHaveLength(1)
    const revoked = await call(`/api/mcp/connections/${off.connections[0]!.id}`, { method: 'DELETE', cookie: alice })
    expect(revoked.status).toBe(200)
  })
})
