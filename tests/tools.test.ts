import { afterEach, describe, expect, it, vi } from 'vitest'
import { DbBusy } from '@/server/lock'
import { definePlugin, type Plugin } from '@/server/plugin'
import { resolvePlugins } from '@/server/plugins'
import { defineTool, toolError, type ToolDb, type ToolDefinition } from '@/server/tool'
import { callTool, consentLines, denial, resolveTools, tools, type ToolCaller } from '@/server/tools'
import type { AuthUser } from '@/features/auth/contract'

const userAs = (role: 'admin' | 'member', id = 7): AuthUser => ({ id, username: 'u', role, must_change_password: false, active: true, created_at: '' })
const caller = (role: 'admin' | 'member' = 'member', scopes: ToolCaller['scopes'] = ['mcp:read', 'mcp:write']): ToolCaller => ({ user: userAs(role), grantId: 3, scopes })

const plugins = (...list: Plugin[]) => resolvePlugins(Object.fromEntries(list.map(plugin => [`/src/features/${plugin.name}/plugin.ts`, { default: plugin }])), { disabled: ['blog'] })
const files = (map: Record<string, Record<string, ToolDefinition>>) => Object.fromEntries(Object.entries(map).map(([plugin, list]) => [`/src/features/${plugin}/tools.ts`, { default: list }]))
const resolved = plugins(definePlugin({ name: 'shop' }), definePlugin({ name: 'blog' }))

const textSchema = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false } as const
const noSchema = { type: 'object', properties: {}, additionalProperties: false } as const
const noDb = {} as ToolDb

/** Counts how often `run` happens, so a test can prove a refused call never reached it. */
function echo(overrides: Partial<ToolDefinition<{ text: string }, unknown>> = {}) {
  const runs: unknown[] = []
  const tool = defineTool<{ text: string }, unknown>({
    description: 'Echo the text.',
    kind: 'read',
    inputSchema: textSchema,
    outputSchema: textSchema,
    parse: args => (typeof (args as { text?: unknown }).text === 'string' ? { text: (args as { text: string }).text } : null),
    async run(_db, _user, args) {
      runs.push(args)
      return { data: args }
    },
    ...overrides,
  })
  return { tool, runs }
}

const registryOf = (list: Record<string, ToolDefinition>) => resolveTools(files({ shop: list }), resolved)

afterEach(() => vi.restoreAllMocks())

describe('resolveTools', () => {
  it('keeps the tools of active plugins, sorted by ID, with the scope their kind needs', () => {
    const write = echo({ kind: 'write' }).tool
    const registry = resolveTools(files({ shop: { 'shop.order': write, 'shop.cart': echo().tool }, blog: { 'blog.post': echo().tool } }), resolved)
    expect([...registry.keys()]).toEqual(['shop.cart', 'shop.order'])
    expect(registry.get('shop.cart')!.scope).toBe('mcp:read')
    expect(registry.get('shop.order')!.scope).toBe('mcp:write')
  })

  it('refuses a file without a plugin, a name outside the plugin, and a malformed name', () => {
    expect(() => resolveTools(files({ ghost: { 'ghost.x': echo().tool } }), resolved)).toThrow(/"ghost" is not one/)
    for (const id of ['other.x', 'shop', 'shop.', 'shop.a.b', 'shop.a b', 'shop.é', `shop.${'a'.repeat(125)}`]) {
      expect(() => registryOf({ [id]: echo().tool }), id).toThrow(/must be named "shop\.<operation>"/)
    }
    expect(() => registryOf({ [`shop.${'a'.repeat(123)}`]: echo().tool })).not.toThrow()
  })

  it('refuses a definition that does not forbid unknown fields, or lacks what a call needs', () => {
    const open = { type: 'object', properties: {} } as never
    expect(() => registryOf({ 'shop.a': echo({ inputSchema: open }).tool })).toThrow(/additionalProperties: false/)
    expect(() => registryOf({ 'shop.a': echo({ outputSchema: open }).tool })).toThrow(/additionalProperties: false/)
    expect(() => registryOf({ 'shop.a': echo({ description: '  ' }).tool })).toThrow(/needs a description/)
    expect(() => registryOf({ 'shop.a': echo({ kind: 'admin' as never }).tool })).toThrow(/kind/)
    expect(() => registryOf({ 'shop.a': echo({ access: 'root' as never }).tool })).toThrow(/access/)
    expect(() => registryOf({ 'shop.a': echo({ parse: undefined as never }).tool })).toThrow(/parse and run/)
  })

  it('has the starter tools of its active plugins, in order', () => {
    const ids = [...tools.keys()]
    expect(ids).toContain('auth.me')
    expect(ids).toEqual([...ids].sort())
  })
})

describe('consent', () => {
  const withConsent = (consent: unknown) => ({ ...files({ shop: { 'shop.cart': echo().tool, 'shop.order': echo({ kind: 'write' }).tool } }), '/src/features/blog/tools.ts': { default: {}, consent: consent as never } })

  it('refuses consent words that are not one short sentence per scope, even from a disabled plugin', () => {
    for (const bad of [null, 'teks', { admin: 'x' }, { read: '  ' }, { write: 'a'.repeat(201) }, { read: 3 }]) {
      expect(() => resolveTools(withConsent(bad), resolved), JSON.stringify(bad)).toThrow(/consent must be/)
    }
    expect(() => resolveTools(withConsent({ read: 'a'.repeat(200) }), resolved)).not.toThrow()
  })

  it('lists one line per plugin and scope in its own words, skipping tools the role cannot call', () => {
    const shop = { 'shop.cart': echo().tool, 'shop.order': echo({ kind: 'write' }).tool, 'shop.refund': echo({ kind: 'write', access: 'admin' }).tool }
    const both = plugins(definePlugin({ name: 'shop' }), definePlugin({ name: 'blog' }), definePlugin({ name: 'audit' }))
    const registry = resolveTools({
      '/src/features/shop/tools.ts': { default: shop, consent: { read: 'Membaca keranjang Anda.' } },
      '/src/features/audit/tools.ts': { default: { 'audit.purge': echo({ kind: 'write', access: 'admin' }).tool }, consent: { write: 'Menghapus data lama.' } },
    }, both)
    expect(consentLines(registry, ['mcp:read', 'mcp:write'], 'admin')).toEqual([
      { scope: 'mcp:read', text: 'Membaca keranjang Anda.' },
      { scope: 'mcp:write', text: 'Menghapus data lama.' },
      { scope: 'mcp:write', text: 'Mengubah data fitur shop atas nama Anda.' },
    ])
    expect(consentLines(registry, ['mcp:write'], 'member')).toEqual([{ scope: 'mcp:write', text: 'Mengubah data fitur shop atas nama Anda.' }])
    expect(consentLines(resolveTools({}, both), ['mcp:read'], 'member')).toEqual([{ scope: 'mcp:read', text: 'Membaca data yang bisa dibuka akun Anda.' }])
  })

  it('describes the auth tools in their own words', () => {
    expect(consentLines(tools, ['mcp:read'], 'member').map(line => line.text)).toContain('Membaca profil akun Anda.')
  })
})

describe('denial', () => {
  it('separates a missing scope (an OAuth challenge) from a missing role', () => {
    const [tool] = [...registryOf({ 'shop.users': echo({ access: 'admin' }).tool }).values()]
    expect(denial(tool!, caller('admin'))).toBeNull()
    expect(denial(tool!, { ...caller('admin'), adminTools: false })).toBe('forbidden')
    expect(denial(tool!, caller('member'))).toBe('forbidden')
    expect(denial(tool!, caller('admin', ['mcp:write']))).toBe('insufficient_scope')
  })
})

describe('callTool', () => {
  const call = (list: Record<string, ToolDefinition>, who: ToolCaller, name: string, args: unknown, db = noDb) => callTool(registryOf(list), db, who, name, args)

  it('runs a known tool with its parsed arguments and optional env and returns the data', async () => {
    const { tool, runs } = echo()
    expect(await call({ 'shop.echo': tool }, caller(), 'shop.echo', { text: 'halo' })).toEqual({ ok: true, data: { text: 'halo' } })
    expect(runs).toEqual([{ text: 'halo' }])

    const withEnv = echo({ run: async (_db, _user, args, env) => ({ data: { text: `${args.text}:${Boolean(env)}` } }) })
    expect(await callTool(registryOf({ 'shop.env': withEnv.tool }), noDb, caller(), 'shop.env', { text: 'ok' }, {} as Cloudflare.Env)).toEqual({ ok: true, data: { text: 'ok:true' } })
  })

  it('answers an unknown tool without running anything', async () => {
    const { tool, runs } = echo()
    expect(await call({ 'shop.echo': tool }, caller(), 'shop.nope', {})).toMatchObject({ ok: false, code: 'unknown_tool' })
    expect(await call({ 'shop.echo': tool }, caller(), 'blog.post', {})).toMatchObject({ ok: false, code: 'unknown_tool' })
    expect(runs).toEqual([])
  })

  it('checks scope and access before it looks at the arguments or runs the tool', async () => {
    const write = echo({ kind: 'write' })
    expect(await call({ 'shop.save': write.tool }, caller('member', ['mcp:read']), 'shop.save', { text: 'x' })).toMatchObject({ ok: false, code: 'insufficient_scope' })
    const admin = echo({ access: 'admin' })
    expect(await call({ 'shop.users': admin.tool }, caller('member'), 'shop.users', 'not even an object')).toMatchObject({ ok: false, code: 'forbidden' })
    expect(write.runs).toEqual([])
    expect(admin.runs).toEqual([])
    expect(await call({ 'shop.users': admin.tool }, caller('admin'), 'shop.users', { text: 'ok' })).toMatchObject({ ok: true })
  })

  it('refuses unknown fields, including owner and actor fields, before any parser or run', async () => {
    const { tool, runs } = echo()
    for (const forged of [{ text: 'x', user_id: 1 }, { text: 'x', userId: 1 }, { text: 'x', owner: 'someone' }, { text: 'x', constructor: 1 }]) {
      expect(await call({ 'shop.echo': tool }, caller(), 'shop.echo', forged)).toMatchObject({ ok: false, code: 'invalid_input' })
    }
    expect(runs).toEqual([])
  })

  it('refuses arguments that are not an object or that the parser rejects, and reads missing arguments as {}', async () => {
    const { tool, runs } = echo()
    for (const args of ['text', 42, null, [], [{ text: 'x' }], {}, { text: 1 }]) {
      expect(await call({ 'shop.echo': tool }, caller(), 'shop.echo', args), JSON.stringify(args)).toMatchObject({ ok: false, code: 'invalid_input' })
    }
    expect(runs).toEqual([])
    const ping = defineTool<Record<string, never>, { pong: true }>({
      description: 'Ping.', kind: 'read', inputSchema: noSchema, outputSchema: { type: 'object', properties: { pong: { type: 'boolean' } }, required: ['pong'], additionalProperties: false },
      parse: () => ({}), run: async () => ({ data: { pong: true } }),
    })
    expect(await call({ 'shop.ping': ping }, caller(), 'shop.ping', undefined)).toEqual({ ok: true, data: { pong: true } })
  })

  it('passes a failure the tool reports on purpose, with its code and message', async () => {
    const { tool } = echo({ run: async () => toolError('not_found', 'Barang tidak ditemukan.') })
    expect(await call({ 'shop.echo': tool }, caller(), 'shop.echo', { text: 'x' })).toEqual({ ok: false, code: 'not_found', message: 'Barang tidak ditemukan.' })
  })

  it('turns an unexpected error into a sanitized internal failure and logs only its name', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const { tool } = echo({ run: async () => { throw new TypeError('SELECT * FROM users WHERE password_hash = secret-value') } })
    const outcome = await call({ 'shop.echo': tool }, caller(), 'shop.echo', { text: 'x' })
    expect(outcome).toMatchObject({ ok: false, code: 'internal' })
    expect(JSON.stringify(outcome)).not.toMatch(/SELECT|secret-value|password/)
    expect(error.mock.calls.flat().join(' ')).not.toMatch(/SELECT|secret-value|password/)
  })

  it('never returns data outside the output schema (an internal column does not leak)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const leaky = echo({ run: async (_db, _user, args) => ({ data: { ...args, password_hash: 'abc' } }) })
    const wrong = echo({ run: async () => ({ data: { text: 5 } }) })
    for (const { tool } of [leaky, wrong]) {
      const outcome = await call({ 'shop.echo': tool }, caller(), 'shop.echo', { text: 'x' })
      expect(outcome).toMatchObject({ ok: false, code: 'internal' })
      expect(JSON.stringify(outcome)).not.toContain('abc')
    }
  })

  it('tells the caller to retry when a write waited too long for a backup', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const { tool } = echo({ run: async () => { throw new DbBusy() } })
    expect(await call({ 'shop.echo': tool }, caller(), 'shop.echo', { text: 'x' })).toMatchObject({ ok: false, code: 'busy', message: expect.stringContaining('backup') })
  })

  it('writes one log line per call with tool, user, grant, outcome and duration, and nothing of the arguments or result', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const { tool } = echo()
    await call({ 'shop.echo': tool }, caller('member', ['mcp:read']), 'shop.echo', { text: 'rahasia-pengguna' })
    await call({ 'shop.echo': tool }, caller(), 'shop.nope', { text: 'rahasia-pengguna' })
    expect(info).toHaveBeenCalledTimes(2)
    const lines = info.mock.calls.map(([line]) => JSON.parse(line as string) as Record<string, unknown>)
    expect(lines[0]).toEqual({ event: 'mcp.tool', tool: 'shop.echo', user: 7, grant: 3, outcome: 'ok', ms: expect.any(Number) })
    expect(lines[1]).toMatchObject({ tool: 'unknown', outcome: 'unknown_tool' })
    expect(JSON.stringify(lines)).not.toContain('rahasia')
  })
})
