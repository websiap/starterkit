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
import { generateQrSvg, signQrCode } from '@/features/ulaslink/qr'
import { BUSY_MESSAGE, isBusy } from '@/server/lock'
export * from '@/durable-objects'

const app = new Hono<Env>()

app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  if (c.req.method !== 'GET') {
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
// routes/api/admin/** needs role admin, and every other API route needs a logged-in user.
// Ownership of a record is checked in features/<name>/server.ts, not here.
const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')
app.use('/api/*', async (c, next) => {
  if (under(c.req.path, '/api/auth')) return next()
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
app.get('/:screen{login|setup|password|activate}', async (c) => {
  const screen = c.req.param('screen')
  const { setup, user } = await database(c.env).authStatus(sessionToken(c))
  if (setup) return screen === 'setup' ? authScreen(c) : c.redirect('/setup')
  if (screen === 'setup') return c.redirect('/login')
  if (screen === 'activate') return authScreen(c)
  if (screen === 'password') return user ? authScreen(c) : c.redirect('/login')
  if (user) return c.redirect(user.must_change_password ? '/password' : user.role === 'admin' ? '/admin' : '/app')
  return authScreen(c)
})

// Canonical print and batch routes registered before SPA wildcard
app.get('/app/businesses/:id/print', async (c) => {
  const id = c.req.param('id')
  const { user } = await database(c.env).authStatus(sessionToken(c))
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
  const business = await database(c.env).getBusiness(sessionToken(c), id)
  if (!business || 'error' in business) return c.text('Tidak ditemukan', 404)
  const reviewUrl = new URL(`/r/${business.slug}`, new URL(c.req.url).origin).toString()
  const qrSvg = await generateQrSvg(reviewUrl)
  return c.html(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Desain Cetak — ${business.name}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #e8e8ea; display: flex; flex-direction: column; align-items: center; padding: 2rem 1rem; }
    .print-bar { margin-bottom: 1.5rem; }
    .btn { background: #16181d; color: #fff; border: none; border-radius: 8px; padding: 10px 20px; font-weight: 600; cursor: pointer; }
    .card { width: 340px; background: #fff; border-radius: 18px; border-top: 10px solid #16181d; padding: 2.2rem 1.8rem 2.4rem; text-align: center; box-shadow: 0 4px 24px rgba(0,0,0,0.12); page-break-inside: avoid; break-inside: avoid; }
    h1 { font-size: 1.25rem; margin: 0 0 0.3rem; color: #16181d; }
    p.tagline { margin: 0 0 1.6rem; color: #55585f; font-size: 0.92rem; }
    .qr-wrap { display: inline-block; padding: 0.8rem; border: 2px solid #16181d; border-radius: 12px; margin-bottom: 1.4rem; }
    .qr-wrap svg { display: block; width: 220px; height: 220px; }
    .stars { color: #16181d; font-size: 1.3rem; letter-spacing: 0.2rem; margin-bottom: 0.6rem; }
    .cta { font-size: 0.98rem; font-weight: 650; color: #16181d; }
    @media print {
      body { background: #fff; padding: 0; }
      .print-bar { display: none; }
      .card { box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="print-bar"><button class="btn" onclick="window.print()">Cetak / Simpan sebagai PDF</button></div>
  <div class="card">
    <h1>${business.name}</h1>
    <p class="tagline">Bagaimana pengalaman Anda hari ini?</p>
    <div class="qr-wrap">${qrSvg}</div>
    <div class="stars">★★★★★</div>
    <p class="cta">Scan & beri rating</p>
  </div>
</body>
</html>`)
})

app.get('/admin/qr/batch', async (c) => {
  const { user } = await database(c.env).authStatus(sessionToken(c))
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
  if (user.role !== 'admin') return c.redirect('/app')

  const countParam = Number(c.req.query('count') ?? 12)
  const count = Math.min(Math.max(1, isNaN(countParam) ? 12 : countParam), 60)
  const origin = new URL(c.req.url).origin

  const items = await Promise.all(
    Array.from({ length: count }, async () => {
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      const code = await signQrCode(id, c.env.QR_SECRET)
      const url = new URL(`/q/${code}`, origin).toString()
      const svg = await generateQrSvg(url)
      return { id, code, url, svg }
    })
  )

  return c.html(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Cetak QR Massal (${count} Lembar) — UlasLink</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f1f5f9; color: #0f172a; padding: 1.5rem; }
    @media (max-width: 640px) { body { padding: 1rem; } }
    .bar { max-width: 1000px; margin: 0 auto 1.5rem; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 1rem; background: #fff; padding: 1rem 1.25rem; border-radius: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); }
    .btn { background: #2563eb; color: #fff; border: none; border-radius: 8px; padding: 10px 20px; font-weight: 600; cursor: pointer; }
    .grid { max-width: 1000px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 1rem; }
    .card { background: #fff; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 1.25rem 1rem; text-align: center; page-break-inside: avoid; break-inside: avoid; display: flex; flex-direction: column; align-items: center; justify-content: space-between; }
    .card-header { font-size: 0.95rem; font-weight: 700; color: #1e293b; margin-bottom: 0.2rem; }
    .card-sub { font-size: 0.72rem; color: #64748b; margin-bottom: 0.75rem; }
    .qr-box svg { width: 140px; height: 140px; display: block; margin: 0 auto; }
    .stars { font-size: 1.1rem; color: #f59e0b; margin: 0.5rem 0 0.2rem; }
    .cta { font-size: 0.8rem; font-weight: 600; color: #1e293b; }
    .card-id { font-size: 0.65rem; color: #94a3b8; font-family: monospace; margin-top: 0.75rem; }
    @media print {
      body { background: #fff; padding: 0; }
      .bar { display: none; }
      .grid { gap: 8px; }
      .card { border: 1px dashed #94a3b8; padding: 1rem 0.5rem; }
    }
  </style>
</head>
<body>
  <div class="bar">
    <div style="display:flex; align-items:center; gap: 1rem; flex-wrap: wrap;">
      <a href="/admin" style="font-size: 0.875rem; color: #64748b; text-decoration: none;">&larr; Kembali</a>
      <span style="font-size: 0.875rem; font-weight: 600; color: #b45309;">Reload = kode baru.</span>
      <select onchange="location.search = '?count=' + this.value" style="padding: 6px 12px; border-radius: 6px; border: 1px solid #cbd5e1;">
        <option value="6" ${count === 6 ? 'selected' : ''}>6 QR</option>
        <option value="12" ${count === 12 ? 'selected' : ''}>12 QR (Standar A4)</option>
        <option value="24" ${count === 24 ? 'selected' : ''}>24 QR (2 Lembar)</option>
        <option value="36" ${count === 36 ? 'selected' : ''}>36 QR (3 Lembar)</option>
      </select>
    </div>
    <button class="btn" onclick="window.print()">Cetak / Simpan PDF</button>
  </div>
  <div class="grid">
    ${items.map(item => `
      <div class="card">
        <div>
          <div class="card-header">Beri Ulasan Kami</div>
          <div class="card-sub">Scan untuk membuka Google Review</div>
          <div class="qr-box">${item.svg}</div>
          <div class="stars">★★★★★</div>
          <div class="cta">Scan & Beri Nilai</div>
        </div>
        <div class="card-id">ID: #${item.id}</div>
      </div>
    `).join('')}
  </div>
</body>
</html>`)
})
app.get('/sitemap.xml', (c) => {
  const base = new URL(c.req.url).origin
  const urls = ['/', '/faq', '/pesan']
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${base}${u}</loc></url>`).join('\n')}\n</urlset>`
  return c.text(body, 200, { 'Content-Type': 'application/xml; charset=utf-8' })
})

app.get('/robots.txt', (c) => {
  const origin = new URL(c.req.url).origin
  return c.text(`User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /admin\nDisallow: /q/\nDisallow: /r/\nSitemap: ${origin}/sitemap.xml\n`)
})

// SPA areas: /app for every account, /admin for admins only.
for (const area of ['app', 'admin'] as const) {
  app.on('GET', [`/${area}`, `/${area}/*`], async (c) => {
    const { setup, user } = await database(c.env).authStatus(sessionToken(c))
    if (setup) return c.redirect('/setup')
    if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
    if (user.must_change_password) return c.redirect('/password')
    if (area === 'admin' && user.role !== 'admin') return c.redirect('/app')
    return spa(c, area === 'app' ? <Script src="/src/app.tsx" /> : <Script src="/src/admin.tsx" />)
  })
}


app.notFound(publicNotFound)
app.onError((error, c) => {
  // A write that waited too long for a database backup (src/server/lock.ts).
  if (isBusy(error)) return c.json({ error: BUSY_MESSAGE }, 503)
  console.error(error)
  return c.json({ error: 'Terjadi kesalahan server. Coba lagi; perubahan belum dikonfirmasi tersimpan.' }, 500)
})

export default app
