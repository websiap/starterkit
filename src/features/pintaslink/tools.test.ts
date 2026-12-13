import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { McpScope } from '@/features/mcp/contract'
import { database } from '@/server/db'
import { callTool, tools, type ToolCaller } from '@/server/tools'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

async function callerOf(cookie: string, scopes: McpScope[] = ['mcp:read', 'mcp:write']): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes }
}
const run = (who: ToolCaller, name: string, args: unknown = {}) => callTool(tools, database(env), who, name, args)

it('creates, lists, edits and measures links', async () => {
  const { cookie } = await bootstrapAdmin()
  const me = await callerOf(cookie)
  // MCP cannot be on without its own address, which short links fall back to until a short domain is set.
  const saved = await call('/api/admin/settings/mcp', { method: 'PUT', cookie, body: { changes: { 'mcp.baseUrl': 'https://app.contoh.id' } } })
  expect(saved.status).toBe(200)
  const created = await run(me, 'pintaslink.create', { destination: 'example.org/a', code: 'Promo', tags: ['ig'] })
  expect(created).toMatchObject({ ok: true, data: { code: 'promo', short_url: 'https://app.contoh.id/promo', destination: 'https://example.org/a', tags: ['ig'] } })
  const { id } = (created as unknown as { data: { id: number } }).data

  await call('/api/admin/settings/pintaslink', { method: 'PUT', cookie, body: { changes: { 'pintaslink.baseUrl': 'https://go.contoh.id' } } })
  expect(await run(me, 'pintaslink.update', { id, destination: 'https://example.org/b' })).toMatchObject({ ok: true, data: { destination: 'https://example.org/b', tags: ['ig'], short_url: 'https://go.contoh.id/promo' } })
  expect((await call('/promo')).headers.get('Location')).toBe('https://example.org/b')
  expect(await run(me, 'pintaslink.list', { tag: 'ig' })).toMatchObject({ ok: true, data: { total: 1, items: [{ code: 'promo' }] } })
  expect(await run(me, 'pintaslink.stats', { id })).toMatchObject({ ok: true, data: { totals: { clicks: 0, scans: 0, visitors: 0 }, top: [] } })
  expect(await run(me, 'pintaslink.stats')).toMatchObject({ ok: true, data: { breakdown: { country: [] } } })

  const code = async (name: string, args: unknown) => { const outcome = await run(me, name, args); return outcome.ok ? null : outcome.code }
  expect(await code('pintaslink.create', { destination: 'example.org', code: 'promo' })).toBe('conflict')
  expect(await code('pintaslink.create', { destination: 'https://go.contoh.id/promo' })).toBe('invalid_input')
  expect(await code('pintaslink.update', { id: 99, title: 'x' })).toBe('not_found')
  expect(await code('pintaslink.stats', { id: 99 })).toBe('not_found')
  for (const [name, args] of [['pintaslink.create', { destination: 'javascript:alert(1)' }], ['pintaslink.update', { id }], ['pintaslink.stats', { from: 'kemarin' }], ['pintaslink.list', { size: 1000 }]] as const) expect(await code(name, args), name).not.toBeNull()
})

it('keeps writes to the write scope and everything to the admin', async () => {
  const { cookie } = await bootstrapAdmin()
  expect((await run(await callerOf(cookie, ['mcp:read']), 'pintaslink.create', { destination: 'example.org' })).ok).toBe(false)
  expect((await run(await callerOf(await accountSession(cookie)), 'pintaslink.list')).ok).toBe(false)
})
