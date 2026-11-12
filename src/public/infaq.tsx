import type { Context } from 'hono'
import { Script } from 'vite-ssr-components/hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Bootstrap only public data; never embed provider credentials or administrator state. */
export async function infaqPage(c: Context<Env>, linkId?: string) {
  const db = database(c.env)
  const [brand, gate, link] = await Promise.all([
    db.brand(),
    db.gateSettings(),
    linkId ? db.getLink(linkId) : Promise.resolve(undefined),
  ])
  c.set('infaqBrand', brand)
  if (linkId && !link) c.status(404)
  c.header('Cache-Control', 'no-store')
  const data = JSON.stringify({ brand, gate, ...(linkId ? { link } : {}) }).replace(/</g, '\\u003c')
  return c.render(<>
    <div id="infaq-root"><p role="status">Memuat InfaqLink…</p></div>
    <script id="infaq-data" type="application/json" dangerouslySetInnerHTML={{ __html: data }} />
    <noscript>Aktifkan JavaScript untuk memilih nominal infaq atau membuka daftar materi.</noscript>
    <Script src="/src/infaq.tsx" />
  </>)
}
