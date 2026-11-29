import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { resolvePlugins } from '@/server/plugins'
import { defineTool } from '@/server/tool'
import { callTool, resolveTools, tools, type ToolCaller } from '@/server/tools'
import { definePlugin } from '@/server/plugin'
import { loginName } from '../../../tests/helpers'
import { authenticate, issue, mcpWorld } from './testing'

// What the MCP transport does for each call (Task 5): authenticate the token, then run the tool for that live user.

const schema = { type: 'object', properties: {}, additionalProperties: false } as const
const recorder = (kind: 'read' | 'write') => {
  const ran: number[] = []
  const tool = defineTool<Record<string, never>, { done: boolean }>({
    description: 'Records who ran it.', kind, inputSchema: schema, outputSchema: { type: 'object', properties: { done: { type: 'boolean' } }, required: ['done'], additionalProperties: false },
    parse: () => ({}), run: async (_db, user) => { ran.push(user.id); return { data: { done: true } } },
  })
  return { tool, ran }
}

/** What `mcpAuthenticate` answers, as the caller a tool call needs. */
async function callerOf(accessToken: string): Promise<ToolCaller> {
  const auth = await authenticate(accessToken)
  if (!auth.ok) throw new Error(`authenticate failed: ${auth.reason}`)
  return { user: auth.user, grantId: auth.grantId, scopes: auth.scopes }
}

describe('tools with a real MCP token', () => {
  it('run for the account behind the token, with the grant it was issued', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const { aliceId } = await mcpWorld()
    const issued = await issue(aliceId, ['mcp:read'])
    const outcome = await callTool(tools, database(env), await callerOf(issued.accessToken), 'auth.me', {})
    expect(outcome).toMatchObject({ ok: true, data: { id: aliceId, username: loginName('alice'), role: 'member' } })
    expect(JSON.parse(info.mock.calls[0]![0] as string)).toMatchObject({ tool: 'auth.me', user: aliceId, grant: issued.grantId, outcome: 'ok' })
    info.mockRestore()
  })

  it('stop at the grant’s scopes: a read-only grant cannot run a write tool, a read and write grant can', async () => {
    const { aliceId } = await mcpWorld()
    const { tool, ran } = recorder('write')
    const registry = resolveTools({ '/src/features/mcp/tools.ts': { default: { 'mcp.record': tool } } }, resolvePlugins({ '/src/features/mcp/plugin.ts': { default: definePlugin({ name: 'mcp' }) } }))
    const readOnly = await callerOf((await issue(aliceId, ['mcp:read'])).accessToken)
    const both = await callerOf((await issue(aliceId, ['mcp:read', 'mcp:write'])).accessToken)

    expect(await callTool(registry, database(env), readOnly, 'mcp.record', {})).toMatchObject({ ok: false, code: 'insufficient_scope' })
    expect(ran).toEqual([])
    expect(await callTool(registry, database(env), both, 'mcp.record', {})).toEqual({ ok: true, data: { done: true } })
    expect(ran).toEqual([aliceId])
  })
})
