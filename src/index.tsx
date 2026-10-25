import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { Script } from 'vite-ssr-components/hono'
import { renderer } from '@/renderer'
import { GET as publicNotFound } from '@/routes/public/[...all]'
import type { Env, ServerRoute } from '@/server/types'
export { Db } from '@/server/db'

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


app.on('GET', ['/admin', '/admin/*'], (c) => c.render(<><div id="admin-root"><p class="loading" role="status">Memuat ruang kerja…</p></div><noscript>Aktifkan JavaScript untuk menggunakan admin.</noscript><Script src="/src/admin.tsx" /></>))


app.notFound(publicNotFound)
app.onError((error, c) => {
  console.error(error)
  return c.json({ error: 'Terjadi kesalahan server. Coba lagi; perubahan belum dikonfirmasi tersimpan.' }, 500)
})

export default app
