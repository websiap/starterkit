import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { Script } from 'vite-ssr-components/hono'
import { renderer } from '@/renderer'
import { GET as publicNotFound } from '@/public/not-found'
import type { Env, FallbackRoute, ServerRoute } from '@/server/types'
import { database } from '@/server/db'
import { renewSession, sessionStatus } from '@/features/auth/http'
import type { PublicSettings } from '@/features/settings/contract'
import { BUSY_MESSAGE, isBusy } from '@/server/lock'
import { emailHandlerOf, plugins } from '@/server/plugins'
import { fallbackRoutes, publicRoute, routeAt, serverRoutes } from '@/server/routes'
import { serverApiCors, serverApiMatcher } from '@/server/cors'
import { rootPathRewriter, withRootPaths } from '@/server/root-paths'
import { spaPage } from '@/server/spa'
import { applyFilter } from '@/server/filters'
import { adminRefusal } from '@/server/admin-access'
import { PROJECT } from '@/app.config'
import { mcpHttp } from '@/features/mcp/http'
import { mcpEndpoint } from '@/features/mcp/transport'
import { t } from '@/locale'
export * from '@/durable-objects'

const app = new Hono<Env>()

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')
// Paths other servers call (a plugin's `serverApi`): they sign their requests, so the browser and session checks
// below skip them and each route checks its own credentials.
const serverApis = plugins.active.flatMap(plugin => plugin.serverApi ? [plugin.serverApi] : [])
const serverApiOf = serverApiMatcher(serverApis)

// Each enabled plugin's routes/api and routes/public files (src/server/routes.ts), registered below; 404s at the end.
const routeModules = import.meta.glob<ServerRoute>(['/src/features/*/routes/api/**/*.ts', '/src/features/*/routes/public/**/*.tsx'], { eager: true })
const pluginNames = (list: typeof plugins.all) => new Set(list.map(plugin => plugin.name))
const routes = serverRoutes(routeModules, pluginNames(plugins.all), pluginNames(plugins.active), PROJECT.replace)
const isPublic = publicRoute(routes)
const routeOf = routeAt(routes)
// A route file that exports `upload` takes multipart/form-data writes up to its maxSize; every other write is JSON.
const uploadOf = (c: Context<Env>) => c.req.method === 'GET' ? null : routeOf(c.req.method, c.req.path)?.upload ?? null

// Outermost: a session in use lasts longer (ProjectConfig `sessionDays`) when the request asked `sessionStatus`.
app.use(async (c, next) => { await next(); renewSession(c) })

app.use('/api/*', serverApiCors(serverApiOf))

app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  if (c.req.method !== 'GET' && !serverApiOf(c.req.path)) {
    if (c.req.header('Origin') !== new URL(c.req.url).origin) {
      return c.json({ error: t('Permintaan harus berasal dari situs ini.') }, 403)
    }
    if (uploadOf(c)) {
      if (!c.req.header('Content-Type')?.startsWith('multipart/form-data')) return c.json({ error: t('Gunakan multipart/form-data.') }, 415)
    } else if (c.req.method !== 'DELETE' && !c.req.header('Content-Type')?.startsWith('application/json')) {
      return c.json({ error: t('Gunakan application/json.') }, 415)
    }
  }
  await next()
})
const tooLarge = (c: Context<Env>) => c.json({ error: t('Konten terlalu besar.') }, 413)
const jsonLimit = bodyLimit({ maxSize: 512 * 1024, onError: tooLarge })
const uploadLimits = new Map(routes.flatMap(route => route.upload ? [[route.upload.maxSize, bodyLimit({ maxSize: route.upload.maxSize, onError: tooLarge })] as const] : []))
app.use('/api/*', (c, next) => {
  const upload = uploadOf(c)
  return (upload ? uploadLimits.get(upload.maxSize)! : jsonLimit)(c, next)
})

// Access by path: /api/auth/* is public (each action checks its own session), so is a route file that exports
// `access = 'public'`; a plugin's serverApi checks its own credentials, /api/admin/** needs role admin and every plugin's `adminAccess`, and every
// other API route needs a logged-in user. A plugin's routes/api/<path> answers at /api/<path>. Ownership of a record
// is checked in features/<name>/server.ts, not here.
app.use('/api/*', async (c, next) => {
  if (under(c.req.path, '/api/auth') || serverApiOf(c.req.path) || isPublic(c.req.method, c.req.path)) return next()
  const { user } = await sessionStatus(c)
  if (!user) return c.json({ error: t('Silakan login.') }, 401)
  if (user.must_change_password) return c.json({ error: t('Ganti kata sandi terlebih dahulu.') }, 403)
  if (under(c.req.path, '/api/admin') && user.role !== 'admin') return c.json({ error: t('Hanya admin.') }, 403)
  if (under(c.req.path, '/api/admin')) {
    const refusal = await adminRefusal(c.env, user, { method: c.req.method, path: c.req.path })
    if (refusal) return c.json({ error: refusal }, 403)
  }
  c.set('user', user)
  await next()
})

// The MCP server's OAuth endpoints and discovery documents (docs/mcp/SPEC.md 6). Mounted here, before the page
// middleware and the renderer, so a protocol response is never an HTML page. A build-disabled plugin serves none of it.
if (plugins.active.some(plugin => plugin.name === 'mcp')) {
  app.route('/', mcpHttp)
  app.route('/', mcpEndpoint)
}

// Every page (not /api) gets public settings once per request, including account-screen policy, unless its
// routes/public/*.tsx file exports `publicSettings = false` (a standalone page, feed, redirect, or file).
const routeMethod = (method: string) => method === 'HEAD' ? 'GET' : method
app.use(async (c, next) => {
  if (!under(c.req.path, '/api') && routeOf(routeMethod(c.req.method), c.req.path)?.publicSettings !== false) {
    c.set('publicSettings', await database(c.env).publicSettings() as PublicSettings)
  }
  await next()
})

app.use(renderer)

for (const { method, path, handler } of routes) app.on(method, path, handler)


const authScreen = (c: Context<Env>) => spaPage(c, <Script src="/src/ui/auth.tsx" />)
const safeNext = (value: string | undefined) => value && /^\/(?![/\\])[^\\\s]*$/.test(value) ? value : null
const safeReturn = (value: string | undefined) => {
  const path = safeNext(value)
  return path && !/^\/(login|setup|signup|password|recover)(\/|\?|$)/.test(path) ? path : null
}

// Account screens. Setup is the only screen until the first admin exists.
app.get('/:screen{login|setup|signup|password|recover}', async (c) => {
  const screen = c.req.param('screen')
  const { setup, user } = await sessionStatus(c)
  if (setup) return screen === 'setup' ? authScreen(c) : c.redirect('/setup')
  // Admin recovery exists only while the Worker has ADMIN_RECOVERY_CODE; a signed-in visitor may use it too.
  if (screen === 'recover') return c.env.ADMIN_RECOVERY_CODE ? authScreen(c) : c.notFound()
  const googleOnly = c.get('publicSettings')?.['auth.loginMode'] === 'google-only'
  if (screen === 'setup' || (screen === 'signup' && (googleOnly || !c.get('publicSettings')?.['auth.publicSignup']))) {
    const next = safeNext(c.req.query('next'))
    return c.redirect(next ? `/login?${new URLSearchParams({ next })}` : '/login')
  }
  if (screen === 'password') return !user ? c.redirect('/login') : googleOnly && user.role !== 'admin' ? c.redirect('/app') : authScreen(c)
  if (user) return c.redirect(user.must_change_password ? '/password' : safeReturn(c.req.query('next')) ?? applyFilter('auth.homeAfterLogin', '/app', user))
  return authScreen(c)
})

// SPA areas: /app for every account, /admin for admins only.
for (const area of ['app', 'admin'] as const) {
  app.on('GET', [`/${area}`, `/${area}/*`], async (c) => {
    const { setup, user } = await sessionStatus(c)
    if (setup) return c.redirect('/setup')
    if (!user) {
      const { pathname, search } = new URL(c.req.url)
      return c.redirect(`/login?next=${encodeURIComponent(pathname + search)}`)
    }
    if (user.must_change_password) return c.redirect('/password')
    if (area === 'admin' && user.role !== 'admin') return c.redirect('/app')
    return spaPage(c, area === 'app' ? <Script src="/src/app.tsx" /> : <Script src="/src/admin.tsx" />)
  })
}


// A GET page no route answers: each enabled plugin's fallback (routes/public/[...path].tsx), then the 404 page.
const fallbacks = fallbackRoutes(routeModules as unknown as Record<string, Partial<FallbackRoute>>, plugins.active.map(plugin => plugin.name))
app.notFound(async (c) => {
  if (!under(c.req.path, '/api') && c.get('publicSettings') === undefined) {
    c.set('publicSettings', await database(c.env).publicSettings() as PublicSettings)
  }
  if (c.req.method === 'GET' && !under(c.req.path, '/api')) {
    for (const fallback of fallbacks) {
      const response = await fallback(c)
      if (response) return response
    }
  }
  return publicNotFound(c)
})
app.onError((error, c) => {
  // A write that waited too long for a database backup (src/server/lock.ts).
  if (isBusy(error)) return c.json({ error: BUSY_MESSAGE }, 503)
  console.error(error)
  const api = serverApiOf(c.req.path)
  if (api?.error) return api.error(c)
  return c.json({ error: t('Terjadi kesalahan server. Coba lagi; perubahan belum dikonfirmasi tersimpan.') }, 500)
})

// Mail from Cloudflare Email Routing goes to the one enabled plugin with an `email` hook. Without one, the Worker
// exports only `fetch`, as before.
const email = emailHandlerOf(plugins.active)

// A plugin's serverApi `rootPaths`: requests at those top-level paths reach the router under its prefix.
const rootPaths = rootPathRewriter(
  plugins.active.flatMap(plugin => plugin.serverApi ? [{ plugin: plugin.name, prefix: plugin.serverApi.prefix, rootPaths: plugin.serverApi.rootPaths ?? [] }] : []),
  routes,
)

export default {
  fetch: withRootPaths(app.fetch, rootPaths),
  ...(email ? { email } : {}),
} satisfies ExportedHandler<Cloudflare.Env>
