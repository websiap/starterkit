import { describe, expect, it } from 'vitest'
import { definePlugin, installRpc, read, write, type Plugin } from '@/server/plugin'
import { plugins, resolvePlugins } from '@/server/plugins'
import { migrations } from '@/server/migrations'
import { WriteLock } from '@/server/lock'

/** Plugin modules as `import.meta.glob` returns them, each in the folder named after it. */
const modules = (...list: Plugin[]) => Object.fromEntries(list.map(plugin => [`/src/features/${plugin.name}/plugin.ts`, { default: plugin }]))
const names = (list: Plugin[]) => list.map(plugin => plugin.name)

describe('resolvePlugins', () => {
  it('orders by "after", then by name, whatever the file order', () => {
    const { all } = resolvePlugins(modules(
      definePlugin({ name: 'orders', after: ['menu'] }),
      definePlugin({ name: 'menu' }),
      definePlugin({ name: 'audit' }),
      definePlugin({ name: 'billing', after: ['orders'] }),
    ))
    expect(names(all)).toEqual(['audit', 'menu', 'orders', 'billing'])
  })

  it('keeps disabled plugins in `all` (their migrations) and leaves them out of `active`', () => {
    const resolved = resolvePlugins(modules(definePlugin({ name: 'notes' }), definePlugin({ name: 'menu' })), { disabled: ['notes'] })
    expect(names(resolved.all)).toEqual(['menu', 'notes'])
    expect(names(resolved.active)).toEqual(['menu'])
  })

  it('refuses a cycle, an unknown "after", and an unknown disabled plugin', () => {
    expect(() => resolvePlugins(modules(definePlugin({ name: 'a', after: ['b'] }), definePlugin({ name: 'b', after: ['a'] })))).toThrow(/cycle.*a, b/)
    expect(() => resolvePlugins(modules(definePlugin({ name: 'a', after: ['nope'] })))).toThrow(/unknown plugin "nope"/)
    expect(() => resolvePlugins(modules(definePlugin({ name: 'a' })), { disabled: ['nope'] })).toThrow(/disabled.*"nope"/)
  })

  it('refuses a name that does not match its folder, or is not lowercase', () => {
    expect(() => resolvePlugins({ '/src/features/menu/plugin.ts': { default: definePlugin({ name: 'menus' }) } })).toThrow(/must match its folder "menu"/)
    expect(() => resolvePlugins(modules(definePlugin({ name: 'Menu' })))).toThrow(/lowercase/)
  })

  it('requires new migration names to start with the plugin name, and keeps legacy numbered names', () => {
    const sql = 'SELECT 1'
    expect(() => resolvePlugins(modules(definePlugin({ name: 'menu', migrations: [{ name: 'menu_0001_items', sql }, { name: '0002_notes', sql }] })))).not.toThrow()
    expect(() => resolvePlugins(modules(definePlugin({ name: 'menu', migrations: [{ name: 'items_0001', sql }] })))).toThrow(/must start with "menu_"/)
  })
})

describe('this build', () => {
  it('finds the starter plugins', () => {
    expect(names(plugins.all)).toContain('notes')
  })

  it('runs the core migrations first, then each plugin’s', () => {
    expect(migrations.map(m => m.name)).toEqual(['0001_auth', '0003_users_created_at', '0004_settings', '0002_notes'])
  })
})

describe('installRpc', () => {
  class Fake { readonly lock = new WriteLock(); ctx = { storage: { sql: 'sql-handle' } }; env = {} }
  const lockOf = (instance: Fake) => instance.lock

  it('runs a write inside the lock and a read outside it, and reports each kind', async () => {
    const proto = class extends Fake {}.prototype
    const kinds = installRpc(proto, definePlugin({
      name: 'demo',
      rpc: { peek: read(({ sql }, n: number) => [sql, n]), poke: write(({ sql }, n: number) => [sql, n]) },
    }), lockOf as never)
    expect(kinds).toEqual({ read: ['peek'], write: ['poke'] })
    const instance = Object.create(proto) as Fake & Record<string, (n: number) => unknown>
    Object.assign(instance, new Fake())
    expect(instance.peek!(1)).toEqual(['sql-handle', 1])
    const held = await instance.lock.acquire()
    if ('error' in held) throw new Error(held.error)
    let done = false
    const poke = Promise.resolve(instance.poke!(2)).then(value => { done = true; return value })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(done).toBe(false)
    held.release()
    expect(await poke).toEqual(['sql-handle', 2])
  })

  it('refuses a method name that is already taken', () => {
    const proto = class extends Fake { existing() {} }.prototype
    expect(() => installRpc(proto, definePlugin({ name: 'demo', rpc: { existing: read(() => 1) } }), lockOf as never)).toThrow(/"existing" already exists/)
  })
})
