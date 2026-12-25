// Standalone member preview. No Worker, database, Cloudflare credentials or upstream proxy.
import { defineConfig, type ViteDevServer } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { buildDefine } from './lib/build-info'
import type { Installation, Offer, PublicTag, UsageReport } from '../src/features/installer/contract'
import { EMPTY_PAGE } from '../src/features/installer/contract'
import { NO_SITE_VALUES, siteInfoOf } from '../src/features/installer/site'
import type { Connection } from '../src/features/installer/deploy/connections'

const account = { id: 'a'.repeat(32), name: 'Usaha Sari (demo)' }
const now = new Date().toISOString()
const connection = (): Connection => ({
  token: 'local-preview-not-a-real-token', via: 'oauth', remember: false, addedAt: Date.now(), expiresAt: Date.now() + 3600_000,
  accounts: [account], can: { [account.id]: { r2: true, kv: true, zone: false, vectorize: true } },
})

const tags: PublicTag[] = [
  { slug: 'usaha', name: 'Usaha', icon: 'store', sort: 10, pinned: true, technical: false },
  { slug: 'keluarga', name: 'Keluarga', icon: 'house', sort: 20, pinned: true, technical: false },
  { slug: 'komunitas', name: 'Komunitas', icon: 'users', sort: 30, pinned: true, technical: false },
  { slug: 'pendidikan', name: 'Pendidikan', icon: 'graduation-cap', sort: 40, pinned: true, technical: false },
  { slug: 'pribadi', name: 'Pribadi', icon: 'user', sort: 50, pinned: true, technical: false },
  { slug: 'keuangan', name: 'Keuangan', icon: 'banknote', sort: 60, pinned: false, technical: false },
]

function app(usecase: string, title: string, description: string, appTags: string[], icon: Offer['icon']): Offer {
  return {
    format: 1, usecase, title, description, tags: appTags, icon, workerName: usecase, commit: 'demo', version: '1.2.0',
    featured: usecase === 'kasir', screenshot: null, notes: null, packageBytes: null, migrations: [], secrets: [], durableObjects: [],
    worker: { gzipBytes: 480000, freePlan: true }, r2Buckets: usecase === 'keluarga' ? [{ binding: 'FILES', bucketName: 'berkas' }] : [],
  }
}
const releases = [
  app('kasir', 'Kasir Warung', 'Catat penjualan dan pantau stok harian warung.', ['usaha', 'keuangan'], 'store'),
  app('keluarga', 'Catatan Keluarga', 'Simpan dokumen dan jadwal penting keluarga.', ['keluarga'], 'house'),
  app('absensi', 'Absensi Tim', 'Lihat kehadiran dan rekap jam kerja anggota tim.', ['usaha', 'komunitas'], 'calendar-check'),
  app('iuran', 'Iuran Warga', 'Kelola pembayaran iuran dan kas lingkungan.', ['komunitas', 'keuangan'], 'hand-coins'),
  app('kelas', 'Jadwal Kelas', 'Susun jadwal pelajaran dan tugas mingguan.', ['pendidikan'], 'graduation-cap'),
  app('dompet', 'Dompet Pribadi', 'Catat pemasukan dan pengeluaran bulanan.', ['pribadi', 'keuangan'], 'wallet'),
]
const installations: Installation[] = releases.slice(0, 4).map(({ usecase, version }, i) => ({
  id: i + 1, usecase, account_id: account.id, account_name: account.name, worker_name: usecase,
  version: usecase === 'absensi' ? '1.1.0' : version, host: `${usecase}.demo.invalid`, custom_domain: null, created_at: now, updated_at: now,
}))
/** A page of the public website with the sample apps, or null for another path. */
async function page(server: ViteDevServer, path: string, query: URLSearchParams): Promise<string | null> {
  const [{ Frame }, { Landing }, { AppPage }, { Apps, entriesOf, filtersOf }, reading] = await Promise.all(['ui', 'Landing', 'AppPage', 'Apps', 'Reading'].map(name => server.ssrLoadModule(`/src/features/installer/landing/${name}.tsx`)))
  const site = { title: 'WebSIAP', signedIn: true, googleOnly: true, signupOpen: true, info: siteInfoOf(NO_SITE_VALUES) }
  const apps = new Map(releases.map(({ usecase }) => [usecase, { usecase, page: EMPTY_PAGE, screenshots: [], screenshot_key: null }]))
  const offer = releases.find(entry => path === `/aplikasi/${entry.usecase}`)
  const children = path === '/' ? Landing({ site, offers: releases, apps, tags })
    : path === '/aplikasi' ? Apps({ site, entries: entriesOf(releases, apps), tags, filters: filtersOf((name: string) => query.get(name) ?? undefined, tags) })
    : offer ? AppPage({ site, offer, app: apps.get(offer.usecase) })
      : path === '/kenapa-cloudflare' ? reading.WhyCloudflare({ site, demos: false })
        : path === '/data-anda' ? reading.YourData({ site, shop: null })
          : path === '/panduan' ? reading.Guide({ site })
            : path === '/biaya' ? reading.Costs({ site }) : null
  return children && String(Frame({ site, children }))
}

const workers = installations.map(({ worker_name: name }) => ({ name, requests: 3200, errors: 0, cpuP99Ms: 12, doRequests: 1900, doBytes: 4000000 }))
const usage: UsageReport = {
  day: now.slice(0, 10), monthStart: `${now.slice(0, 7)}-01`, workers, indexes: [], gaps: [],
  daily: { workerRequests: 12800, workerErrors: 0, workerCpuP99Ms: 12, doRequests: 7600, doGbSeconds: 130, doRowsRead: 82000, doRowsWritten: 540, aiNeurons: 0 },
  monthly: { r2ClassA: 18, r2ClassB: 95, vectorizeQueried: 0 }, stored: { doBytes: 16000000, r2Bytes: 95000000, vectorizeDimensions: 0 },
  buckets: [{ name: 'berkas', bytes: 95000000, classA: 18, classB: 95 }],
}

export default defineConfig({
  resolve: { alias: { '@': new URL('../src', import.meta.url).pathname } },
  define: buildDefine(),
  server: { host: '127.0.0.1', port: 5299, strictPort: true },
  plugins: [tailwindcss(), {
    name: 'member-demo',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const { pathname, searchParams } = new URL(req.url!, 'http://127.0.0.1')
        const json = (data: unknown, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
        if (pathname.startsWith('/api/')) {
          if (req.method === 'POST' && pathname === '/api/installer/usage') return json(usage)
          if (req.method === 'PUT' && pathname === '/api/installations/domain') return json({ custom_domain: null })
          if (req.method === 'GET') {
            if (pathname === '/api/auth/me') return json({ setup: false, user: { id: 1, username: 'sari-demo', role: 'member', active: true, must_change_password: false, created_at: now } })
            if (pathname === '/api/installer/config') return json({ oauthClientId: null })
            if (pathname === '/api/installer/vault') return json({ vault: null })
            if (pathname === '/api/releases') return json({ releases, tags })
            if (pathname === '/api/installations') return json({ installations, offers: Object.fromEntries(releases.map(app => [app.usecase, app])), histories: ['kasir'] })
            if (pathname === '/api/probe') {
              const site = installations.find(item => item.host === searchParams.get('host'))
              if (!site || site.usecase === 'iuran') return json({ status: null, version: null, setup: null })
              return json({ status: 200, setup: site.usecase === 'keluarga', version: { usecase: site.usecase, version: site.version, commit: 'demo', migrations: [] } })
            }
          }
          return json({ error: 'Mode demo hanya untuk pratinjau. Tidak ada perubahan yang disimpan.' }, 403)
        }
        const landing = !/^\/app(\/|$)/.test(pathname)
        const website = landing ? await page(server, pathname, searchParams) : null
        if (landing && !website) return next()
        const state = searchParams.get('connection')
        const demo = connection()
        if (state === 'expired') demo.expiresAt = 0
        const content = landing
          ? website
          : `<div id="spa-root"></div><script type="module">
              import { setTheme, storedTheme } from '/src/ui/theme.ts'
              setTheme(storedTheme())
              sessionStorage.setItem('installer:connections', JSON.stringify(${JSON.stringify(state === 'none' ? [] : [demo])}))
              await import('/src/app.tsx')
            </script>`
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(`<!doctype html><html lang="id"><head><meta name="viewport" content="width=device-width, initial-scale=1">
          <title>WebSIAP · Demo</title><link rel="stylesheet" href="${landing ? '/src/features/installer/landing/landing.css' : '/src/ui/style.css'}">
          ${landing ? '' : '<link rel="stylesheet" href="/src/project/theme.css">'}
          <link rel="icon" href="/brand/icon-websiap.svg" type="image/svg+xml">
          <script type="module" src="/@vite/client"></script></head><body>
          <div style="text-align:center;background:#ffe9e7;color:#83261e;padding:6px;font:14px sans-serif">Demo lokal · Jangan masukkan token asli</div>
          <script>document.addEventListener('click', event => {
            const link = event.target.closest('a')
            if (link && link.origin !== location.origin) {
              event.preventDefault()
              alert('Tautan eksternal tidak dibuka dalam mode demo.')
            }
          })</script>
          ${content}</body></html>`)
      })
    },
  }],
})
