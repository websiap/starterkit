import { Hono, type Context } from 'hono'
import type { JSX } from 'hono/jsx/jsx-runtime'
import { bodyLimit } from 'hono/body-limit'
import { Script } from 'vite-ssr-components/hono'
import { renderer } from '@/renderer'
import { GET as publicNotFound } from '@/routes/public/[...all]'
import type { Env, ServerRoute } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import type { PublicSettings } from '@/features/settings/contract'
import { BUSY_MESSAGE, isBusy } from '@/server/lock'
export { QrisBridgeDb } from '@/server/db'

const app = new Hono<Env>()

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')
// The kriskris-compatible API is called server-to-server and signs every request (features/external/http.ts),
// so the browser rules below (same Origin, JSON writes, session) do not apply to it.
const EXTERNAL = '/api/v1/external'

app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  if (c.req.method !== 'GET' && !under(c.req.path, EXTERNAL)) {
    if (c.req.header('Origin') !== new URL(c.req.url).origin) {
      return c.json({ error: 'Permintaan harus berasal dari situs ini.' }, 403)
    }
    if (c.req.method !== 'DELETE' && !c.req.header('Content-Type')?.startsWith('application/json')) {
      return c.json({ error: 'Gunakan application/json.' }, 415)
    }
  }
  await next()
})
app.use('/api/*', bodyLimit({ maxSize: 512 * 1024, onError: (c) => c.json({ error: 'Konten terlalu besar.' }, 413) }))

// Access by folder: routes/api/auth/* is public (each action checks its own session),
// routes/api/v1/external/** checks its own signature, routes/api/admin/** needs role admin, and every other API route
// needs a logged-in user.
// Ownership of a record is checked in features/<name>/server.ts, not here.
app.use('/api/*', async (c, next) => {
  if (under(c.req.path, '/api/auth') || under(c.req.path, EXTERNAL)) return next()
  const { user } = await database(c.env).authStatus(sessionToken(c))
  if (!user) return c.json({ error: 'Silakan login.' }, 401)
  if (user.must_change_password) return c.json({ error: 'Ganti kata sandi terlebih dahulu.' }, 403)
  if (under(c.req.path, '/api/admin') && user.role !== 'admin') return c.json({ error: 'Hanya admin.' }, 403)
  c.set('user', user)
  await next()
})

// Every page (not /api) gets the public settings once per request: the site title and the signup flag.
app.use(async (c, next) => {
  if (!under(c.req.path, '/api')) c.set('publicSettings', await database(c.env).publicSettings() as PublicSettings)
  await next()
})

app.use(renderer)

// ponytail: server paths support index and [param]; the public catch-all handles 404s.
const routes = import.meta.glob<ServerRoute>(['./routes/api/**/*.ts', './routes/public/**/*.tsx', '!./routes/public/[[]...all].tsx'], { eager: true })
for (const [file, handlers] of Object.entries(routes).sort(([a], [b]) => Number(a.includes('[')) - Number(b.includes('[')) || a.localeCompare(b))) {
  const path = file.replace(/^\.\/routes(?:\/public)?/, '').replace(/\.tsx?$/, '').replace(/\/index$/, '').replace(/\[([\w]+)\]/g, ':$1') || '/'
  for (const method of ['GET', 'POST', 'PUT', 'DELETE'] as const) {
    const handler = handlers[method]
    if (handler) app.on(method, path, handler)
  }
}


// Loading indicator for the SPA shell, also used by the router's HydrateFallback (src/ui/Shell.tsx).
// Inline so it is styled before the external stylesheet arrives; literal colors for the same reason.
// It fades in only after 400ms, so fast loads never show it.
const loadingCss = `body{margin:0;background:#fafbf9}
.spa-loading{position:fixed;inset:0;display:grid;place-items:center;font:14px/1.4 system-ui,sans-serif;color:#667361;opacity:0;animation:spa-loading-in .2s ease-out .4s forwards}
.spa-loading>span{display:inline-flex;align-items:center;gap:10px}
.spa-loading>span::before{content:'';width:16px;height:16px;border-radius:50%;border:2px solid #e0e6dc;border-top-color:#296c4e;animation:spa-loading-spin .7s linear infinite}
html.dark body{background:#121513}
html.dark .spa-loading{color:#96a392}
html.dark .spa-loading>span::before{border-color:#2c352f;border-top-color:#5fb988}
@keyframes spa-loading-in{to{opacity:1}}
@keyframes spa-loading-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spa-loading{animation-duration:1ms}.spa-loading>span::before{animation:none}}`

// The SPAs read the public settings from this tag instead of fetching them. `<` is escaped so a value can never close the tag.
const embeddedSettings = (c: Context<Env>) => JSON.stringify(c.get('publicSettings') ?? {}).replace(/</g, '\\u003c')

// Write each <Script src="..."> literally: vite-ssr-components finds client entries by scanning for them.
const spa = (c: Context<Env>, script: JSX.Element) => {
  c.header('Cache-Control', 'no-store')
  return c.render(<>
    <style dangerouslySetInnerHTML={{ __html: loadingCss }} />
    <div id="spa-root"><div class="spa-loading" role="status"><span>Memuat…</span></div></div>
    <script id="public-settings" type="application/json" dangerouslySetInnerHTML={{ __html: embeddedSettings(c) }} />
    <noscript>Aktifkan JavaScript untuk melanjutkan.</noscript>
    {script}
  </>)
}
const authScreen = (c: Context<Env>) => spa(c, <Script src="/src/ui/auth.tsx" />)

// Account screens. Setup is the only screen until the first admin exists.
app.get('/:screen{login|setup|signup|password}', async (c) => {
  const screen = c.req.param('screen')
  const { setup, user } = await database(c.env).authStatus(sessionToken(c))
  if (setup) return screen === 'setup' ? authScreen(c) : c.redirect('/setup')
  if (screen === 'setup' || (screen === 'signup' && !c.get('publicSettings')?.['auth.publicSignup'])) return c.redirect('/login')
  if (screen === 'password') return user ? authScreen(c) : c.redirect('/login')
  if (user) return c.redirect(user.must_change_password ? '/password' : '/app')
  return authScreen(c)
})

// SPA areas: /admin is the bridge's single owner (admins); /app is only what is left for other accounts.
for (const area of ['app', 'admin'] as const) {
  app.on('GET', [`/${area}`, `/${area}/*`], async (c) => {
    const { setup, user } = await database(c.env).authStatus(sessionToken(c))
    if (setup) return c.redirect('/setup')
    if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
    if (user.must_change_password) return c.redirect('/password')
    if (area === 'admin' && user.role !== 'admin') return c.redirect('/app')
    if (area === 'app' && user.role === 'admin') return c.redirect('/admin')
    return spa(c, area === 'app' ? <Script src="/src/app.tsx" /> : <Script src="/src/admin.tsx" />)
  })
}


app.notFound(publicNotFound)
app.onError((error, c) => {
  // A write that waited too long for a database backup (src/server/lock.ts).
  if (isBusy(error)) return c.json({ error: BUSY_MESSAGE }, 503)
  console.error(error)
  if (under(c.req.path, EXTERNAL)) return c.json({ ok: false, error: 'internal_error' }, 500)
  return c.json({ error: 'Terjadi kesalahan server. Coba lagi; perubahan belum dikonfirmasi tersimpan.' }, 500)
})

export default app
