import { describe, expect, it } from 'vitest'
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { definePlugin, installRpc, read, steps, write, type Plugin } from '@/server/plugin'
import { emailHandlerOf, plugins, resolvePlugins } from '@/server/plugins'
import worker from '@/index'
import { migrations } from '@/server/migrations'
import { WriteLock } from '@/server/lock'
import { Hono } from 'hono'
import { fallbackResponse, fallbackRoutes, publicRoute, routeAt, serverRoutes } from '@/server/routes'
import { serverApiCors, serverApiMatcher } from '@/server/cors'
import { rootPathRewriter, withRootPaths } from '@/server/root-paths'
import type { Env, FallbackRoute } from '@/server/types'
import { accountRoleLabel, areaLayout, areaLink, clientHooks, focusPage, headerSlots, logoutThrough, navGroups, navItems, navLinks, pageRoutes, sidebarHeader, type ClientPlugin, type NavEntry } from '@/ui/pages'
import type { AuthUser } from '@/features/auth/contract'
import { Home, Users } from 'lucide-react'

/** A signed-in user with `role`, for the sidebar and palette functions. */
const userAs = (role: 'admin' | 'member'): AuthUser => ({ id: 1, username: 'u', role, must_change_password: false, active: true, created_at: '' })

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

  it('refuses to disable a required plugin', () => {
    expect(() => resolvePlugins(modules(definePlugin({ name: 'auth', required: true })), { disabled: ['auth'] })).toThrow(/required/)
  })

  it('refuses a cycle, an unknown "after", and an unknown disabled plugin', () => {
    expect(() => resolvePlugins(modules(definePlugin({ name: 'a', after: ['b'] }), definePlugin({ name: 'b', after: ['a'] })))).toThrow(/cycle.*a, b/)
    expect(() => resolvePlugins(modules(definePlugin({ name: 'a', after: ['nope'] })))).toThrow(/unknown plugin "nope"/)
    expect(() => resolvePlugins(modules(definePlugin({ name: 'a' })), { disabled: ['nope'] })).toThrow(/disabled.*"nope"/)
  })

  it('refuses a session length a browser would not keep', () => {
    for (const sessionDays of [1, 30, 400]) expect(() => resolvePlugins(modules(), { sessionDays }), String(sessionDays)).not.toThrow()
    for (const sessionDays of [0, -1, 1.5, 401, NaN]) expect(() => resolvePlugins(modules(), { sessionDays }), String(sessionDays)).toThrow(/sessionDays/)
  })

  it('accepts serverApi rootPaths of one or two segments, outside the starter\'s own paths, claimed by one plugin', () => {
    const api = (...list: Plugin[]) => () => resolvePlugins(modules(...list))
    const vault = (rootPaths: string[]) => definePlugin({ name: 'vault', serverApi: { prefix: '/api/vault', rootPaths } })
    expect(api(vault(['api/sync', 'api/accounts', 'identity', 'notifications', 'config', 'icons', 'identity/connect']))).not.toThrow()
    for (const bad of ['app', 'admin', 'login', 'setup', 'signup', 'password', 'recover', 'mcp', 'oauth', '.well-known', 'assets', 'src',
      'app/x', 'api', 'api/auth', 'api/admin', 'a/b/c', 'a/', '', 'Identity']) {
      expect(api(vault([bad])), bad).toThrow(/rootPaths/)
    }
    const other = (rootPaths: string[]) => definePlugin({ name: 'other', serverApi: { prefix: '/api/other', rootPaths } })
    expect(api(vault(['identity']), other(['identity']))).toThrow(/rootPaths.*identity.*vault/)
    expect(api(vault(['identity']), other(['identity/connect']))).toThrow(/rootPaths.*identity\/connect.*vault/)
    expect(api(vault(['api/sync']), other(['api/accounts']))).not.toThrow()
  })

  it('accepts serverApi cors allowHeaders that are header names', () => {
    const api = (allowHeaders: string[]) => () => resolvePlugins(modules(definePlugin({ name: 'pay', serverApi: { prefix: '/api/pay', cors: { allowHeaders } } })))
    expect(api(['Bitwarden-Client-Name', 'Device-Type'])).not.toThrow()
    for (const bad of ['', 'Bad Header', 'X:Y', 'a,b']) expect(api([bad]), bad).toThrow(/allowHeaders/)
  })

  it('accepts a serverApi prefix inside /api only, outside /api/auth and /api/admin', () => {
    const api = (prefix: string) => () => resolvePlugins(modules(definePlugin({ name: 'pay', serverApi: { prefix } })))
    expect(api('/api/v1/external')).not.toThrow()
    for (const bad of ['/v1/external', '/api', '/api/admin/hooks', '/api/auth', '/api/v1/']) expect(api(bad)).toThrow(/serverApi prefix/)
  })

  it('allows one enabled plugin with an email hook, and picks it as the Worker email handler', async () => {
    const hook = async (message: ForwardableEmailMessage) => message.setReject('Alamat tidak dikenal.')
    const inbox = definePlugin({ name: 'inbox', email: hook })
    const other = definePlugin({ name: 'other', email: hook })
    expect(() => resolvePlugins(modules(inbox, other))).toThrow(/one plugin may have an email hook: inbox, other/)
    // A disabled plugin's hook neither counts nor answers.
    expect(emailHandlerOf(resolvePlugins(modules(inbox, other), { disabled: ['other'] }).active)).toBe(hook)
    expect(emailHandlerOf(resolvePlugins(modules(inbox, definePlugin({ name: 'menu' })), { disabled: ['inbox'] }).active)).toBeUndefined()

    const rejected: string[] = []
    const message = { setReject: (reason: string) => rejected.push(reason) } as unknown as ForwardableEmailMessage
    await emailHandlerOf([inbox])!(message, env, {} as ExecutionContext)
    expect(rejected).toEqual(['Alamat tidak dikenal.'])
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

// A project adds its own plugins and migrations: these check only the starter's, in their order.
const STARTER_PLUGINS = ['auth', 'backup', 'home', 'notes', 'settings', 'site']
const STARTER_MIGRATIONS = ['0001_auth', '0003_users_created_at', '0002_notes', '0004_settings']

describe('this build', () => {
  it('finds the starter plugins, auth first', () => {
    expect(names(plugins.all)[0]).toBe('auth')
    expect(names(plugins.all).filter(name => STARTER_PLUGINS.includes(name))).toEqual(STARTER_PLUGINS)
    expect(plugins.all.filter(plugin => plugin.required && STARTER_PLUGINS.includes(plugin.name)).map(plugin => plugin.name)).toEqual(['auth', 'backup', 'settings', 'site'])
  })

  it('applies migrations in plugin order', () => {
    expect(migrations.map(m => m.name).filter(name => STARTER_MIGRATIONS.includes(name))).toEqual(STARTER_MIGRATIONS)
  })
})

describe('serverRoutes', () => {
  const handler = () => new Response()
  const all = new Set(['notes', 'home'])

  it('maps files to paths, static before parameter paths, and skips disabled plugins', () => {
    const routes = serverRoutes({
      '/src/features/notes/routes/api/notes/[id].ts': { GET: handler, PUT: handler },
      '/src/features/notes/routes/api/notes/index.ts': { GET: handler },
      '/src/features/notes/routes/public/notes/[id].tsx': { GET: handler },
      '/src/features/home/routes/public/index.tsx': { GET: handler },
    }, all, new Set(['notes']))
    expect(routes.map(r => `${r.method} ${r.path}`)).toEqual(['GET /api/notes', 'GET /api/notes/:id', 'PUT /api/notes/:id', 'GET /notes/:id'])
  })

  it('puts a static segment before a parameter at any depth, so a nested static path is never taken', () => {
    const routes = serverRoutes({
      '/src/features/notes/routes/api/acara/[id]/jadwal/[dateId].ts': { PUT: handler },
      '/src/features/notes/routes/api/acara/[id]/jadwal/aturan.ts': { PUT: handler },
      '/src/features/notes/routes/api/acara/[id]/index.ts': { GET: handler },
      '/src/features/notes/routes/api/acara/baru.ts': { GET: handler },
    }, all, all)
    expect(routes.map(r => r.path)).toEqual(['/api/acara/baru', '/api/acara/:id', '/api/acara/:id/jadwal/aturan', '/api/acara/:id/jadwal/:dateId'])
    expect(routeAt(routes)('PUT', '/api/acara/7/jadwal/aturan')?.file).toMatch(/aturan\.ts$/)
  })

  it('registers PATCH, and marks the files that export access = public; the route Hono picks decides', () => {
    const routes = serverRoutes({
      '/src/features/notes/routes/api/links/[id].ts': { GET: handler, access: 'public' },
      '/src/features/notes/routes/api/links/new.ts': { GET: handler },
      '/src/features/notes/routes/api/links/index.ts': { GET: handler, PATCH: handler },
    }, all, all)
    expect(routes.map(r => `${r.method} ${r.path} ${r.public}`)).toEqual(['GET /api/links false', 'PATCH /api/links false', 'GET /api/links/new false', 'GET /api/links/:id true'])
    const isPublic = publicRoute(routes)
    expect(isPublic('GET', '/api/links/abc')).toBe(true)
    expect(isPublic('GET', '/api/links/new')).toBe(false)
    expect(isPublic('POST', '/api/links/abc')).toBe(false)
    expect(isPublic('GET', '/api/links/abc/more')).toBe(false)
  })

  it('refuses access on a page or an /api/admin route, and any value but public', () => {
    const one = (file: string, module: Record<string, unknown>) => () => serverRoutes({ [file]: { GET: handler, ...module } }, all, all)
    expect(one('/src/features/notes/routes/api/admin/x.ts', { access: 'public' })).toThrow(/cannot be public/)
    expect(one('/src/features/notes/routes/public/x.tsx', { access: 'public' })).toThrow(/only 'public', on an API route/)
    expect(one('/src/features/notes/routes/api/x.ts', { access: 'open' })).toThrow(/only 'public'/)
  })

  it('marks the files that export upload, and refuses a bad size or a page', () => {
    const upload = { maxSize: 10 * 1024 * 1024 }
    const routes = serverRoutes({
      '/src/features/notes/routes/api/files/index.ts': { GET: handler, POST: handler, upload },
      '/src/features/notes/routes/api/files/[id].ts': { DELETE: handler },
    }, all, all)
    const at = routeAt(routes)
    expect(at('POST', '/api/files')?.upload).toEqual(upload)
    expect(at('GET', '/api/files')?.upload).toEqual(upload)
    expect(at('DELETE', '/api/files/abc')?.upload).toBeNull()
    expect(at('PUT', '/api/files')).toBeUndefined()
    const one = (file: string, module: Record<string, unknown>) => () => serverRoutes({ [file]: { POST: handler, ...module } }, all, all)
    expect(one('/src/features/notes/routes/public/x.tsx', { upload })).toThrow(/upload/)
    expect(one('/src/features/notes/routes/api/x.ts', { upload: { maxSize: 0 } })).toThrow(/upload/)
    expect(one('/src/features/notes/routes/api/x.ts', { upload: true })).toThrow(/upload/)
  })

  it('marks public routes that opt out of publicSettings, and refuses API routes or non-booleans', () => {
    const routes = serverRoutes({
      '/src/features/notes/routes/public/index.tsx': { GET: handler, publicSettings: false },
      '/src/features/notes/routes/public/about.tsx': { GET: handler },
      '/src/features/notes/routes/public/feed.xml.tsx': { GET: handler, publicSettings: true },
    }, all, all)
    const at = routeAt(routes)
    expect(at('GET', '/')?.publicSettings).toBe(false)
    expect(at('GET', '/about')?.publicSettings).toBe(true)
    expect(at('GET', '/feed.xml')?.publicSettings).toBe(true)
    const one = (file: string, module: Record<string, unknown>) => () => serverRoutes({ [file]: { GET: handler, ...module } }, all, all)
    expect(one('/src/features/notes/routes/api/x.ts', { publicSettings: false })).toThrow(/publicSettings/)
    expect(one('/src/features/notes/routes/public/x.tsx', { publicSettings: 'no' })).toThrow(/publicSettings/)
  })

  it('refuses two files for one method and path, and routes outside a plugin', () => {
    expect(() => serverRoutes({
      '/src/features/notes/routes/public/index.tsx': { GET: handler },
      '/src/features/home/routes/public/index.tsx': { GET: handler },
    }, all, all)).toThrow(/GET \/ is answered by both/)
    expect(() => serverRoutes({ '/src/features/list/routes/api/x.ts': { GET: handler } }, all, all)).toThrow(/no plugin.ts/)
  })

  it('reserves the MCP server’s paths while the mcp plugin is active, for every other plugin', () => {
    const withMcp = new Set([...all, 'mcp'])
    const at = (path: string, names = withMcp) => () => serverRoutes({ [`/src/features/notes/routes/public/${path}.tsx`]: { GET: handler } }, withMcp, names)
    for (const path of ['oauth', 'oauth/authorize', 'oauth/register', 'oauth/token', 'oauth/revoke', 'mcp', 'mcp/info', '.well-known/openid']) {
      expect(at(path), path).toThrow(/reserved for the MCP server/)
    }
    expect(at('oauth/callback')).not.toThrow() // Cloudflare/external OAuth callbacks on /oauth/callback stay free
    expect(at('oauth-callback')).not.toThrow()
    expect(at('mcpx')).not.toThrow()
    expect(at('oauth/authorize', new Set(all))).not.toThrow() // mcp disabled: the paths are free
  })

  it('serves a path in ProjectConfig replace only from the plugin it names; a path it does not serve is off', () => {
    const files = {
      '/src/features/home/routes/api/admin/users/index.ts': { GET: handler, POST: handler },
      '/src/features/home/routes/api/admin/users/[id].ts': { PATCH: handler },
      '/src/features/notes/routes/api/admin/users/index.ts': { GET: handler },
    }
    const replace = { '/api/admin/users': 'notes', '/api/admin/users/:id': 'notes' }
    const routes = serverRoutes(files, all, all, replace)
    expect(routes.map(r => `${r.method} ${r.path} ${r.file.split('/')[3]}`)).toEqual(['GET /api/admin/users notes'])
    expect(() => serverRoutes(files, all, all, { '/api/admin/users': 'shop' })).toThrow(/shop, which is not a plugin/)
  })

  it('leaves fallbacks to fallbackRoutes, which asks the enabled plugins in plugin order', () => {
    const [cms, shop] = [() => null, () => null]
    const files = {
      '/src/features/shop/routes/public/[...path].tsx': { GET: shop },
      '/src/features/cms/routes/public/[...path].tsx': { GET: cms },
      '/src/features/home/routes/public/index.tsx': { GET: handler },
    }
    const names = new Set(['cms', 'shop', 'home'])
    expect(serverRoutes(files, names, names).map(r => r.path)).toEqual(['/'])
    expect(fallbackRoutes(files, ['shop', 'cms', 'home'])).toEqual([shop, cms])
    expect(fallbackRoutes(files, ['cms', 'home'])).toEqual([cms])
    expect(() => serverRoutes({ '/src/features/cms/routes/public/docs/[...path].tsx': { GET: handler } }, names, names)).toThrow(/only routes\/public\/\[\.\.\.path\]\.tsx/)
    expect(() => fallbackRoutes({ '/src/features/cms/routes/public/[...path].tsx': {} }, ['cms'])).toThrow(/exports GET/)
  })

  it('answers HEAD for a fallback page like GET, without a body', async () => {
    const page = (path: string): FallbackRoute['GET'] => c => c.req.path === path ? c.text(`page ${path}`, 200, { 'X-Page': path }) : null
    const app = new Hono<Env>()
    app.notFound(async c => await fallbackResponse([page('/one'), page('/two')], c) ?? c.text('none', 404))

    const get = await app.request('/two')
    expect([get.status, get.headers.get('X-Page'), await get.text()]).toEqual([200, '/two', 'page /two'])
    const head = await app.request('/two', { method: 'HEAD' })
    expect([head.status, head.headers.get('X-Page'), await head.text()]).toEqual([200, '/two', ''])
    expect((await app.request('/three', { method: 'HEAD' })).status).toBe(404)
    // Only reads: a write to a fallback's path is not its page.
    expect((await app.request('/two', { method: 'POST' })).status).toBe(404)
  })
})

describe('pageRoutes and navItems', () => {
  it('the account menu links to the other area unless the areas are combined or nav.hide names it', () => {
    const link = { href: '/app', label: 'Buka aplikasi' }
    expect(areaLink(link, {})).toBe(link)
    expect(areaLink(link, { nav: { hide: ['/admin'] } })).toBe(link)
    expect(areaLink(link, { nav: { hide: ['/app'] } })).toBeNull()
    expect(areaLink(link, { areas: 'combined' })).toBeNull()
    expect(areaLink(null, {})).toBeNull()
  })

  const Page = () => null
  it('maps page files to paths, skips disabled plugins, and ends with a 404 page', () => {
    const routes = pageRoutes('app', {
      '/src/features/home/routes/app/index.tsx': { default: Page },
      '/src/features/notes/routes/app/notes/[id]/edit.tsx': { default: Page },
      '/src/features/menu/routes/app/menu/index.tsx': { default: Page },
    }, { disabled: ['menu'] })
    expect(routes.map(r => r.path)).toEqual(['/app', '/app/notes/:id/edit', '/app/*'])
    expect(() => pageRoutes('app', {
      '/src/features/home/routes/app/index.tsx': { default: Page },
      '/src/features/menu/routes/app/index.tsx': { default: Page },
    }, {})).toThrow(/\/app is served by both/)
  })

  it('serves a page in ProjectConfig replace only from the plugin it names', () => {
    const Other = () => null
    const routes = pageRoutes('admin', {
      '/src/features/auth/routes/admin/users.tsx': { default: Page },
      '/src/features/shop/routes/admin/users.tsx': { default: Other },
      '/src/features/auth/routes/admin/roles.tsx': { default: Page },
    }, { replace: { '/admin/users': 'shop', '/admin/roles': 'shop' } })
    expect(routes.map(r => [r.path, r.Component])).toEqual([['/admin/users', Other], ['/admin/*', expect.anything()]])
  })

  it('orders, renames, regroups, and hides sidebar entries as the project says', () => {
    const nav = (entries: NavEntry[]) => ({ default: { nav: entries } })
    const navModules = {
      '/src/features/home/client.ts': nav([{ area: 'admin', path: '/admin', label: 'Dashboard', icon: Home, order: 0 }]),
      '/src/features/auth/client.ts': nav([{ area: 'admin', path: '/admin/users', label: 'Pengguna', icon: Users, order: 10, shortLabel: 'Akun' }]),
      '/src/features/notes/client.ts': nav([{ area: 'app', path: '/app/notes', label: 'Catatan', icon: Home, order: 20 }]),
      '/src/features/menu/client.ts': nav([{ area: 'admin', path: '/admin/menu', label: 'Menu', icon: Home, order: 5 }]),
    }
    expect(navItems('admin', navModules, {}).map(i => i.path)).toEqual(['/admin', '/admin/menu', '/admin/users'])
    const items = navItems('admin', navModules, { disabled: ['home'], nav: { order: ['/admin/users'], rename: { '/admin/users': 'Staf' }, hide: [] } })
    expect(items.map(i => `${i.path} ${i.label}`)).toEqual(['/admin/users Staf', '/admin/menu Menu'])
    // A short label for the phone's bar is kept, and dropped with a rename (it would name the old label).
    expect(navItems('admin', navModules, {}).find(i => i.path === '/admin/users')?.shortLabel).toBe('Akun')
    expect(items.find(i => i.path === '/admin/users')?.shortLabel).toBeUndefined()
    expect(navItems('admin', navModules, { nav: { hide: ['/admin/menu'] } }).map(i => i.path)).toEqual(['/admin', '/admin/users'])
    const regrouped = navGroups('admin', userAs('admin'), {
      ...navModules,
      '/src/features/shop/client.ts': nav([{ area: 'admin', path: '/admin/stock', label: 'Stok', icon: Home, order: 1, group: 'Toko' }]),
    }, { nav: { group: { '/admin/users': 'Sistem', '/admin/stock': '' } } })
    expect(regrouped.map(g => `${g.label}: ${g.items.map(i => i.path).join(' ')}`)).toEqual(['Menu: /admin /admin/stock /admin/menu', 'Sistem: /admin/users'])
  })

  it('links an entry to its href(user), worked out again on every call, while path stays its name', () => {
    let workspace = 3
    const modules = { '/src/features/shop/client.ts': { default: { nav: [
      { area: 'app', path: '/app/shop/go/orders', href: (user: AuthUser) => `/app/shop/${workspace}/orders?u=${user.id}`, label: 'Pesanan', icon: Home, order: 1 },
      { area: 'app', path: '/app/shop/go/stock', href: () => `/app/shop/${workspace}/stock`, label: 'Stok', icon: Home, order: 2 },
      { area: 'app', path: '/app/notes', label: 'Catatan', icon: Home, order: 3 },
    ] satisfies NavEntry[] } } }
    const links = (project = {}) => navItems('app', modules, project, userAs('member')).map(i => `${i.path} ${i.href}`)
    expect(links()).toEqual(['/app/shop/go/orders /app/shop/3/orders?u=1', '/app/shop/go/stock /app/shop/3/stock', '/app/notes /app/notes'])
    // The starter keeps no copy: the next render sees the workspace the plugin now holds.
    workspace = 4
    expect(navGroups('app', userAs('member'), modules, {})[0].items.map(i => i.href)).toEqual(['/app/shop/4/orders?u=1', '/app/shop/4/stock', '/app/notes'])
    // The project's options still name entries by path.
    expect(links({ nav: { hide: ['/app/shop/go/stock'], rename: { '/app/shop/go/orders': 'Order' } } })).toEqual(['/app/shop/go/orders /app/shop/4/orders?u=1', '/app/notes /app/notes'])
    // Without a signed-in user there is nothing to work it out for: the entry links to its path.
    expect(navItems('app', modules, {}).map(i => i.href)).toEqual(['/app/shop/go/orders', '/app/shop/go/stock', '/app/notes'])
  })

  it('fills the top bar from enabled plugins by name, then the project', () => {
    const [A, B, P] = [() => null, () => null, () => null]
    const slots = headerSlots('app', {
      '/src/project/client.tsx': { default: { header: { app: P } } },
      '/src/features/zeta/client.tsx': { default: { header: { app: B, admin: B } } },
      '/src/features/alpha/client.tsx': { default: { header: { app: A } } },
      '/src/features/off/client.tsx': { default: { header: { app: A } } },
    }, { disabled: ['off'] })
    expect(slots).toEqual([A, B, P])
  })

  it('gives the enabled clients in hook order, for slots such as backupNote', () => {
    const [A, B, P] = [() => null, () => null, () => null]
    const notes = clientHooks({
      '/src/project/client.tsx': { default: { backupNote: P } },
      '/src/features/zeta/client.tsx': { default: { backupNote: B } },
      '/src/features/alpha/client.tsx': { default: { backupNote: A } },
      '/src/features/off/client.tsx': { default: { backupNote: A } },
      '/src/features/plain/client.tsx': { default: {} },
    }, { disabled: ['off'] }).flatMap(client => client.backupNote ? [client.backupNote] : [])
    expect(notes).toEqual([A, B, P])
  })

  it('takes an area\'s own layout from one enabled client, and refuses two', () => {
    const [A, B] = [() => null, () => null]
    const layouts = {
      '/src/features/a/client.tsx': { default: { layout: { app: A } } },
      '/src/features/off/client.tsx': { default: { layout: { app: B, admin: B } } },
    }
    expect(areaLayout('app', layouts, { disabled: ['off'] })).toBe(A)
    expect(areaLayout('admin', layouts, { disabled: ['off'] })).toBeNull()
    expect(areaLayout('admin', layouts, {})).toBe(B)
    expect(() => areaLayout('app', layouts, {})).toThrow(/Two clients replace the layout of \/app/)
  })

  it('takes the sidebar header from one enabled client, the app one in combined areas, and refuses two', () => {
    const [A, B] = [() => null, () => null]
    const heads = {
      '/src/features/a/client.tsx': { default: { sidebarHeader: { app: A } } },
      '/src/features/off/client.tsx': { default: { sidebarHeader: { app: B, admin: B } } },
    }
    expect(sidebarHeader('app', heads, { disabled: ['off'] })).toBe(A)
    expect(sidebarHeader('admin', heads, { disabled: ['off'] })).toBeNull()
    expect(sidebarHeader('admin', heads, { disabled: ['off'], areas: 'combined' })).toBe(A)
    expect(sidebarHeader('admin', heads, {})).toBe(B)
    expect(() => sidebarHeader('app', heads, {})).toThrow(/Two clients replace the sidebar header of \/app/)
  })

  it('marks focus pages from enabled clients, by area (combined areas use app)', () => {
    const modules = {
      '/src/features/shop/client.tsx': { default: { focus: { app: (path: string) => /^\/app\/shop\/\d+\/cashier$/.test(path) } } },
      '/src/features/off/client.tsx': { default: { focus: { app: () => true, admin: () => true } } },
    }
    expect(focusPage('app', '/app/shop/3/cashier', modules, { disabled: ['off'] })).toBe(true)
    expect(focusPage('app', '/app/shop/3/orders', modules, { disabled: ['off'] })).toBe(false)
    expect(focusPage('admin', '/app/shop/3/cashier', modules, { disabled: ['off'] })).toBe(false)
    expect(focusPage('admin', '/app/shop/3/cashier', modules, { disabled: ['off'], areas: 'combined' })).toBe(true)
    expect(focusPage('admin', '/admin/users', modules, {})).toBe(true)
  })

  it('combined areas: one sidebar on every page, the admin entries under "Pengelolaan" for admins only; entries under their group', () => {
    const entry = (area: 'app' | 'admin', path: string): NavEntry => ({ area, path, label: path, icon: Home, order: 0 })
    const navModules = { '/src/features/a/client.ts': { default: { nav: [entry('app', '/app'), entry('admin', '/admin'), entry('admin', '/admin/users')] } } }
    const shape = (groups: ReturnType<typeof navGroups>) => groups.map(group => `${group.label}: ${group.items.map(i => i.path).join(' ')}`)
    expect(shape(navGroups('admin', userAs('admin'), navModules, {}))).toEqual(['Menu: /admin /admin/users'])
    const combined = { areas: 'combined' as const }
    expect(shape(navGroups('admin', userAs('admin'), navModules, combined))).toEqual(['Menu: /app', 'Pengelolaan: /admin /admin/users'])
    expect(shape(navGroups('app', userAs('admin'), navModules, combined))).toEqual(['Menu: /app', 'Pengelolaan: /admin /admin/users'])
    expect(shape(navGroups('app', userAs('member'), navModules, combined))).toEqual(['Menu: /app'])
    expect(shape(navGroups('app', userAs('admin'), navModules, { ...combined, nav: { hide: ['/admin', '/admin/users'] } }))).toEqual(['Menu: /app'])


    const grouped = (area: 'app' | 'admin', path: string, order: number, group?: string): NavEntry => ({ area, path, label: path, icon: Home, order, ...(group ? { group } : {}) })
    const groupModules = { '/src/features/a/client.ts': { default: { nav: [
      grouped('app', '/app', 0),
      grouped('app', '/app/invoices', 10, 'Penjualan'),
      grouped('app', '/app/bills', 20, 'Pembelian'),
      grouped('app', '/app/receipts', 11, 'Penjualan'),
      grouped('app', '/app/notes', 30),
      grouped('admin', '/admin/users', 10),
      grouped('admin', '/admin/lock', 20, 'Pembelian'),
    ] } } }
    expect(shape(navGroups('app', userAs('member'), groupModules, {}))).toEqual(['Menu: /app /app/notes', 'Penjualan: /app/invoices /app/receipts', 'Pembelian: /app/bills'])
    expect(shape(navGroups('admin', userAs('admin'), groupModules, {}))).toEqual(['Menu: /admin/users', 'Pembelian: /admin/lock'])
    expect(shape(navGroups('app', userAs('admin'), groupModules, combined))).toEqual(['Menu: /app /app/notes', 'Penjualan: /app/invoices /app/receipts', 'Pembelian: /app/bills /admin/lock', 'Pengelolaan: /admin/users'])
    expect(shape(navGroups('app', userAs('member'), groupModules, { nav: { order: ['/app/bills'] } }))).toEqual(['Pembelian: /app/bills', 'Menu: /app /app/notes', 'Penjualan: /app/invoices /app/receipts'])
    expect(navGroups('app', userAs('member'), groupModules, {}).flatMap(group => group.items).find(item => item.path === '/app/invoices')?.group).toBe('Penjualan')

    // `visible` hides an entry from the users it refuses, in every area and in combined areas; without a user (navItems
    // alone) every entry is listed.
    const staff = new Set([7])
    const visibleModules = { '/src/features/a/client.ts': { default: { nav: [
      entry('app', '/app'),
      { ...entry('app', '/app/queue'), visible: (user: AuthUser) => user.role === 'admin' || staff.has(user.id) },
      { ...entry('admin', '/admin/jobs'), visible: () => false },
      entry('admin', '/admin'),
    ] } } }
    expect(shape(navGroups('app', userAs('member'), visibleModules, {}))).toEqual(['Menu: /app'])
    expect(shape(navGroups('app', { ...userAs('member'), id: 7 }, visibleModules, {}))).toEqual(['Menu: /app /app/queue'])
    expect(shape(navGroups('app', userAs('admin'), visibleModules, combined))).toEqual(['Menu: /app /app/queue', 'Pengelolaan: /admin'])
    expect(navItems('admin', visibleModules, {}).map(i => i.path)).toEqual(['/admin', '/admin/jobs'])

    // A client's `navVisible` speaks for every entry, other plugins' too; without a user it is not asked.
    const limited = { ...visibleModules, '/src/features/z/client.ts': { default: { navVisible: (user: AuthUser, path: string) => user.id !== 7 || path !== '/app' } } }
    expect(shape(navGroups('app', { ...userAs('member'), id: 7 }, limited, {}))).toEqual(['Menu: /app/queue'])
    expect(shape(navGroups('app', userAs('member'), limited, {}))).toEqual(['Menu: /app'])
    expect(navItems('app', limited, {}).map(i => i.path)).toEqual(['/app', '/app/queue'])

    const [A, B] = [() => null, () => null]
    const slotModules = { '/src/features/a/client.tsx': { default: { header: { app: A, admin: B } } }, '/src/features/b/client.tsx': { default: { header: { app: B } } } }
    expect(headerSlots('admin', slotModules, {})).toEqual([B])
    expect(headerSlots('admin', slotModules, combined)).toEqual([A, B])
    expect(headerSlots('app', slotModules, combined)).toEqual([A, B])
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

  it('runs afterWrite after each write, inside the lock, with the method name and result; not after reads or a throw', async () => {
    const proto = class extends Fake {}.prototype
    const seen: unknown[] = []
    let instance: Fake & Record<string, (n: number) => unknown>
    installRpc(proto, definePlugin({
      name: 'demo',
      rpc: {
        peek: read(() => 'read'),
        poke: write((_, n: number) => ({ n })),
        fail: write(() => { throw new Error('boom') }),
      },
    }), lockOf as never, (_, method, result) => seen.push([method, result, instance.lock.writers]))
    instance = Object.assign(Object.create(proto), new Fake())
    instance.peek!(1)
    expect(await instance.poke!(2)).toEqual({ n: 2 })
    await expect(instance.fail!(3)).rejects.toThrow('boom')
    expect(seen).toEqual([['poke', { n: 2 }, 1]])
  })

  it('leaves a steps method outside the lock, gives it ctx.write for each step, and reports it as a write', async () => {
    const proto = class extends Fake {}.prototype
    const seen: number[] = []
    const kinds = installRpc(proto, definePlugin({
      name: 'demo',
      rpc: { ping: steps(async ({ write: step }, n: number) => { const lock = (instance as Fake).lock; seen.push(lock.writers); await step(() => seen.push(lock.writers)); return n }) },
    }), lockOf as never)
    expect(kinds).toEqual({ read: [], write: ['ping'] })
    const instance = Object.assign(Object.create(proto), new Fake()) as Fake & Record<string, (n: number) => Promise<number>>
    expect(await instance.ping!(7)).toBe(7)
    expect(seen).toEqual([0, 1])
  })

  it('refuses a method name that is already taken', () => {
    const proto = class extends Fake { existing() {} }.prototype
    expect(() => installRpc(proto, definePlugin({ name: 'demo', rpc: { existing: read(() => 1) } }), lockOf as never)).toThrow(/"existing" already exists/)
  })
})

describe('Db.fetch', () => {
  it('answers 404 when no enabled plugin takes the request', async () => {
    const response = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), instance => (instance as unknown as { fetch: (request: Request) => Promise<Response> }).fetch(new Request('https://example.com/anything')))
    expect(response.status).toBe(404)
  })
})

describe('Db WebSocket handlers', () => {
  it('give a socket no enabled plugin tagged to no plugin, without failing', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (instance, state) => {
      const [, server] = Object.values(new WebSocketPair())
      state.acceptWebSocket(server!, ['nobody'])
      const db = instance as unknown as Record<'webSocketMessage' | 'webSocketClose' | 'webSocketError', (...args: unknown[]) => Promise<void>>
      await expect(db.webSocketMessage(server, 'hi')).resolves.toBeUndefined()
      await expect(db.webSocketError(server, new Error('x'))).resolves.toBeUndefined()
      await expect(db.webSocketClose(server, 1000, '', true)).resolves.toBeUndefined()
    })
  })
})

describe('logoutThrough', () => {
  const user = { id: 1, username: 'a' } as AuthUser
  it('wraps the sign-out in each client in order, the first outermost; a wrapper can cancel', async () => {
    const calls: string[] = []
    const wrap = (name: string, cancel = false): ClientPlugin => ({
      logout: async (_, next) => { calls.push(`${name}>`); if (cancel) return false; const out = await next(); calls.push(`<${name}`); return out },
    })
    const signOut = async () => { calls.push('signOut') }
    expect(await logoutThrough([wrap('a'), {}, wrap('b')], user, signOut)).toBe(true)
    expect(calls).toEqual(['a>', 'b>', 'signOut', '<b', '<a'])
    calls.length = 0
    expect(await logoutThrough([wrap('a'), wrap('b', true)], user, signOut)).toBe(false)
    expect(calls).toEqual(['a>', 'b>', '<a'])
    expect(await logoutThrough([], user, signOut)).toBe(true)
  })
})

describe('accountRoleLabel', () => {
  it('takes the first client that names the role, else the project label', () => {
    const cashier = { id: 1, username: 'kasir1', role: 'member' } as AuthUser
    const guardian = { id: 2, username: '0812', role: 'member' } as AuthUser
    const kasir: ClientPlugin = { roleLabel: (user) => user.id === 1 ? 'Kasir' : null }
    const other: ClientPlugin = { roleLabel: () => 'Lainnya' }
    expect(accountRoleLabel([{}, kasir], cashier, 'Staf')).toBe('Kasir')
    expect(accountRoleLabel([kasir], guardian, 'Staf')).toBe('Staf')
    expect(accountRoleLabel([kasir, other], guardian, 'Staf')).toBe('Lainnya')
    expect(accountRoleLabel([], cashier, 'Staf')).toBe('Staf')
  })
})

describe('navLinks', () => {
  it('lists an area\'s links in client order; combined areas show the /app links, and admins the /admin ones too', () => {
    const link = (area: 'app' | 'admin', href: string) => ({ area, href, label: href, icon: Home })
    const linkModules = {
      '/src/features/a/client.ts': { default: { links: [link('app', '/panduan'), link('admin', '/status')] } },
      '/src/project/client.tsx': { default: { links: [link('admin', '/panduan')] } },
    }
    const hrefs = (list: ReturnType<typeof navLinks>) => list.map(l => `${l.area}:${l.href}`)
    expect(hrefs(navLinks('app', 'admin', linkModules, {}))).toEqual(['app:/panduan'])
    expect(hrefs(navLinks('admin', 'admin', linkModules, {}))).toEqual(['admin:/status', 'admin:/panduan'])
    const combined = { areas: 'combined' as const }
    expect(hrefs(navLinks('admin', 'admin', linkModules, combined))).toEqual(['app:/panduan', 'admin:/status'])
    expect(hrefs(navLinks('app', 'member', linkModules, combined))).toEqual(['app:/panduan'])
  })
})

describe('Db.alarm', () => {
  it('does nothing when no enabled plugin has an alarm hook', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async instance => {
      await expect((instance as unknown as { alarm: () => Promise<void> }).alarm()).resolves.toBeUndefined()
    })
  })
})

describe('Worker email handler', () => {
  it('exports the enabled plugin\'s email hook, and no email handler without one', () => {
    const hook = emailHandlerOf(plugins.active)
    if (hook) expect((worker as ExportedHandler<Cloudflare.Env>).email).toBe(hook)
    else expect('email' in worker).toBe(false)
    expect(typeof worker.fetch).toBe('function')
  })
})

describe('serverApiCors', () => {
  const buildApp = (apis: NonNullable<Plugin['serverApi']>[]) => {
    const app = new Hono<Env>()
    app.use('/api/*', serverApiCors(serverApiMatcher(apis)))
    app.get('/api/v1/ok', c => c.json({ ok: true }))
    app.get('/api/v1/internal/ok', c => c.json({ ok: true }))
    app.get('/api/v1/denied', c => c.json({ error: 'Unauthorized' }, 401))
    app.get('/api/v1/boom', () => { throw new Error('boom') })
    app.get('/api/plain/ok', c => c.json({ ok: true }))
    app.notFound(c => c.json({ error: 'Not found' }, 404))
    app.onError((_, c) => c.json({ error: 'Internal server error' }, 500))
    return app
  }

  it('keeps existing behaviour when cors is unset (no CORS headers, OPTIONS → 404)', async () => {
    const app = buildApp([{ prefix: '/api/plain' }])
    const preflight = await app.request('/api/plain/ok', {
      method: 'OPTIONS',
      headers: { Origin: 'https://client.example', 'Access-Control-Request-Method': 'POST' },
    })
    expect(preflight.status).toBe(404)
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const ok = await app.request('/api/plain/ok', { headers: { Origin: 'https://client.example' } })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('answers OPTIONS preflight and attaches CORS headers to normal and error responses when cors is true', async () => {
    const app = buildApp([{ prefix: '/api/v1', cors: true }, { prefix: '/api/plain' }])
    const preflight = await app.request('/api/v1/ok', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://client.example',
        'Access-Control-Request-Method': 'PATCH',
        'Access-Control-Request-Headers': 'X-Private-Api-Key, Content-Type',
      },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain('PATCH')
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('X-Private-Api-Key')

    for (const [path, status] of [['/api/v1/ok', 200], ['/api/v1/denied', 401], ['/api/v1/missing', 404], ['/api/v1/boom', 500]] as const) {
      const res = await app.request(path, { headers: { Origin: 'https://client.example' } })
      expect(res.status, path).toBe(status)
      expect(res.headers.get('Access-Control-Allow-Origin'), path).toBe('*')
    }

    // Sibling serverApi without cors: true stays untouched.
    const plain = await app.request('/api/plain/ok', { headers: { Origin: 'https://client.example' } })
    expect(plain.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('allows extra request headers, besides the defaults, when cors lists allowHeaders', async () => {
    const app = buildApp([{ prefix: '/api/v1', cors: { allowHeaders: ['Bitwarden-Client-Name', 'Device-Type'] } }, { prefix: '/api/plain', cors: true }])
    const preflight = (path: string) => app.request(path, {
      method: 'OPTIONS',
      headers: { Origin: 'chrome-extension://x', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,bitwarden-client-name,device-type' },
    })
    const extra = (await preflight('/api/v1/ok')).headers.get('Access-Control-Allow-Headers')!
    for (const header of ['Content-Type', 'Authorization', 'X-Private-Api-Key', 'Bitwarden-Client-Name', 'Device-Type']) expect(extra).toContain(header)
    const plain = (await preflight('/api/plain/ok')).headers.get('Access-Control-Allow-Headers')!
    expect(plain).not.toContain('Bitwarden-Client-Name')
    const ok = await app.request('/api/v1/ok', { headers: { Origin: 'chrome-extension://x' } })
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })

  it.each([false, undefined])('does not inherit CORS from a later parent prefix when the selected prefix has cors: %s', async (cors) => {
    const app = buildApp([{ prefix: '/api/v1/internal', cors }, { prefix: '/api/v1', cors: true }])
    const origin = { Origin: 'https://client.example' }
    const preflight = { method: 'OPTIONS', headers: { ...origin, 'Access-Control-Request-Method': 'PATCH' } }

    const internal = await app.request('/api/v1/internal/ok', preflight)
    expect(internal.status).toBe(404)
    expect(internal.headers.get('Access-Control-Allow-Origin')).toBeNull()
    const actual = await app.request('/api/v1/internal/ok', { headers: origin })
    expect(actual.status).toBe(200)
    expect(actual.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const parent = await app.request('/api/v1/ok', preflight)
    expect(parent.status).toBe(204)
    expect(parent.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})

describe('rootPathRewriter', () => {
  const route = (plugin: string, path: string) => ({ path, file: `/src/features/${plugin}/routes/x.ts` })
  const routes = [
    route('notes', '/api/notes/:id'), route('notes', '/api/notes'), route('core', '/api/version'),
    route('vault', '/api/vault/api/sync'), route('cms', '/about'),
  ]
  const apis = [
    { plugin: 'vault', prefix: '/api/vault', rootPaths: ['api/sync', 'api/accounts', 'api/notes', 'api/version', 'identity', 'config'] },
    { plugin: 'pay', prefix: '/api/pay', rootPaths: [] },
  ]
  const rewrite = rootPathRewriter(apis, routes)

  it('serves a listed top-level path from the plugin\'s prefix', () => {
    expect(rewrite('/identity/connect/token')).toBe('/api/vault/identity/connect/token')
    expect(rewrite('/identity')).toBe('/api/vault/identity')
    expect(rewrite('/config')).toBe('/api/vault/config')
    expect(rewrite('/api/sync')).toBe('/api/vault/api/sync')
    expect(rewrite('/api/accounts/profile')).toBe('/api/vault/api/accounts/profile')
  })

  it('leaves paths of other plugins, prefixes, and unlisted segments alone', () => {
    for (const path of ['/api/notes', '/api/notes/5', '/api/version', '/api/pay/hook', '/api/vault/api/sync', '/api/vault',
      '/about', '/app', '/notifications/hub', '/', '/api', '/api/anything', '/api/syncx', '/identityx/a']) expect(rewrite(path), path).toBeNull()
  })

  it('leaves everything under a segment another plugin answers with a parameter', () => {
    const wide = rootPathRewriter(apis, [route('any', '/api/:anything')])
    expect(wide('/api/sync')).toBeNull()
    expect(wide('/identity/connect/token')).toBe('/api/vault/identity/connect/token')
  })

  it('rewrites nothing without rootPaths (the default)', () => {
    const none = rootPathRewriter([{ plugin: 'pay', prefix: '/api/pay', rootPaths: [] }], routes)
    expect(none('/api/sync')).toBeNull()
  })

  it('withRootPaths passes the request on with the new path, keeping method, headers, query, and body', async () => {
    let seen: Request | undefined
    const fetch = withRootPaths(async (request: Request) => { seen = request; return new Response('ok') }, rewrite)
    await fetch(new Request('https://host.example/identity/connect/token?x=1', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Device-Type': '3' }, body: 'grant_type=password',
    }))
    expect(new URL(seen!.url).pathname).toBe('/api/vault/identity/connect/token')
    expect(new URL(seen!.url).search).toBe('?x=1')
    expect(seen!.method).toBe('POST')
    expect(seen!.headers.get('Device-Type')).toBe('3')
    expect(await seen!.text()).toBe('grant_type=password')

    const untouched = new Request('https://host.example/app')
    await fetch(untouched)
    expect(seen).toBe(untouched)
  })
})
