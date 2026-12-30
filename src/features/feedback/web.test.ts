import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseSiteUrl, type Product, type WebPage, type WebSite } from '@/features/feedback/contract'
import { pageText, parseRobots, robotsAllow } from '@/features/feedback/crawl'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Websites as knowledge: the crawl runs in the alarm against a fake site that `globalThis.fetch` serves from `pages`
// (path → answer); other requests pass through.
const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))
const ORIGIN = 'https://docs.kasir.test'

type Answer = string | { status?: number; type?: string; body?: string; location?: string }
const html = (title: string, main: string, extra = '', nav = '<a href="/">Beranda</a>') =>
  `<!doctype html><html><head><title>${title}</title>${extra}</head><body><nav>${nav} Menu navigasi</nav><main>${main}</main><footer>Hak cipta</footer></body></html>`

let site: Record<string, Answer> = {}
const fetched: string[] = []
function serve(pages: Record<string, Answer>) {
  site = pages
  const original = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.origin !== ORIGIN && url.origin !== 'https://other.test') return original(input, init)
    fetched.push(url.pathname + url.search)
    const answer = url.origin === ORIGIN ? site[url.pathname + url.search] : undefined
    if (answer === undefined) return new Response('not found', { status: 404 })
    const { status = 200, type = 'text/html; charset=utf-8', body = '', location } = typeof answer === 'string' ? { body: answer } : answer
    return new Response(status >= 300 && status < 400 ? null : body, { status, headers: { 'Content-Type': type, ...(location ? { Location: location } : {}) } })
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  fetched.length = 0
})

async function setup() {
  const { cookie } = await bootstrapAdmin()
  const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Kasir Belugro', slug: 'kasir-belugro' } })).json<Product>()
  return { cookie, product }
}

/**
 * Runs the alarm until no crawl step is left (steps wait a second between pages, so each is made due first). The loop
 * runs inside the object: a `runDurableObjectAlarm` and its checks per step are some 800 round trips for a crawl to the
 * page cap, which took over 5 s on a busy CI runner.
 */
const crawl = () => runInDurableObject(main(), async (db, { storage }) => {
  const count = (query: string, ...values: number[]) => storage.sql.exec<{ n: number }>(query, ...values).one().n
  for (let step = 0; step < 300; step++) {
    const due = count("SELECT COUNT(*) AS n FROM fb_jobs WHERE kind = 'web_crawl' AND run_at < ?", Date.now() + 60_000)
    if (!due || !count("SELECT COUNT(*) AS n FROM fb_web_sites WHERE status = 'crawling'")) return
    storage.sql.exec("UPDATE fb_jobs SET run_at = 0 WHERE kind = 'web_crawl'")
    // No alarm set: the runtime is running it by itself right now.
    if (await storage.getAlarm() === null) {
      await scheduler.wait(5)
      continue
    }
    await storage.deleteAlarm()
    await db.alarm()
  }
  throw new Error('The crawl did not end.')
})

const sites = async (cookie: string, productId: number) => (await call(`/api/admin/feedback/web?productId=${productId}`, { cookie })).json<WebSite[]>()
const pages = async (cookie: string, productId: number, id: number) => (await call(`/api/admin/feedback/web/${id}?productId=${productId}`, { cookie })).json<WebPage[]>()
const addSite = (cookie: string, productId: number, url: string) => call('/api/admin/feedback/web', { method: 'POST', cookie, body: { productId, url } })
const webChunks = () => sql(db => db.exec<{ id: number; source_id: number; heading: string; text: string }>("SELECT id, source_id, heading, text FROM fb_chunks WHERE source = 'web' ORDER BY id").toArray())

describe('reading a page', () => {
  it('keeps the main text with headings, without navigation, scripts, or footers', async () => {
    const page = await pageText(`<html><head><title>Printer &amp; struk</title></head><body>
      <header>Logo</header><nav><a href="/menu">Menu</a></nav>
      <main><h1>Printer</h1><p>Buka <b>Pengaturan</b>&nbsp;&gt; Printer.</p><script>track()</script><svg><text>ikon</text></svg>
      <h2>Bluetooth</h2><ul><li>Nyalakan printer</li><li>Tekan Cari</li></ul><a href="/bantuan/wifi#atas">Wi-Fi</a> <a href="https://other.test/x">luar</a>
      <a href="/manual.pdf">PDF</a> <a href="/rahasia" rel="nofollow">x</a><br/><img src="a.png"/></main>
      <footer>Hak cipta</footer></body></html>`, `${ORIGIN}/bantuan/printer`, 'docs.kasir.test')
    expect(page.title).toBe('Printer & struk')
    expect(page.text).toBe('## Printer\n\nBuka Pengaturan > Printer.\n\n## Bluetooth\n\n- Nyalakan printer\n- Tekan Cari\n\nWi-Fi luar PDF x')
    expect(page.links).toEqual([`${ORIGIN}/menu`, `${ORIGIN}/bantuan/wifi`])
    expect(page.noindex).toBe(false)
  })

  it('uses the body without a main element, and sees noindex', async () => {
    const page = await pageText('<html><head><meta name="robots" content="noindex, follow"></head><body><h2>Harga</h2><p>Mulai 99 ribu.</p></body></html>',
      `${ORIGIN}/harga`, 'docs.kasir.test')
    expect(page).toMatchObject({ title: 'Harga', text: '## Harga\n\nMulai 99 ribu.', noindex: true })
  })

  it('follows robots.txt: its own group over *, the longest rule, Allow on a tie, wildcards and $', () => {
    const robots = parseRobots(`User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\nAllow: /admin/bantuan\nDisallow: /*.php$\nCrawl-delay: 3\nSitemap: ${ORIGIN}/peta.xml`)
    expect(robots.delayMs).toBe(3000)
    expect(robots.sitemaps).toEqual([`${ORIGIN}/peta.xml`])
    expect(robotsAllow(robots.rules, `${ORIGIN}/admin/users`)).toBe(false)
    expect(robotsAllow(robots.rules, `${ORIGIN}/admin/bantuan/a`)).toBe(true)
    expect(robotsAllow(robots.rules, `${ORIGIN}/index.php`)).toBe(false)
    expect(robotsAllow(robots.rules, `${ORIGIN}/index.php?x=1`)).toBe(true)
    expect(robotsAllow(parseRobots('User-agent: FeedbackBot\nDisallow: /docs\n\nUser-agent: *\nDisallow: /').rules, `${ORIGIN}/harga`)).toBe(true)
  })

  it('takes a site address as typed', () => {
    expect(parseSiteUrl('docs.kasir.test/bantuan#top')).toEqual({ url: `${ORIGIN}/bantuan`, host: 'docs.kasir.test' })
    expect(parseSiteUrl('ftp://docs.kasir.test')).toHaveProperty('error')
    expect(parseSiteUrl('https://user:pw@docs.kasir.test')).toHaveProperty('error')
    expect(parseSiteUrl('kasir')).toHaveProperty('error')
  })
})

describe('crawling a site', () => {
  it('reads the sitemap and links on the same host within robots.txt, and the agent can search and read the pages', async () => {
    const { cookie, product } = await setup()
    serve({
      '/robots.txt': { type: 'text/plain', body: `User-agent: *\nDisallow: /admin\nSitemap: ${ORIGIN}/peta.xml` },
      '/peta.xml': { type: 'application/xml', body: `<sitemapindex><sitemap><loc>${ORIGIN}/peta-1.xml</loc></sitemap></sitemapindex>` },
      '/peta-1.xml': { type: 'application/xml', body: `<urlset><url><loc>${ORIGIN}/harga</loc></url><url><loc>${ORIGIN}/admin/rahasia</loc></url><url><loc>https://other.test/a</loc></url></urlset>` },
      '/': html('Kasir Belugro', '<h1>Kasir Belugro</h1><p>Aplikasi kasir.</p><a href="/printer">Printer</a> <a href="/lama">Lama</a> <a href="/data.json">Data</a> <a href="/keluar">Keluar</a> <a href="/kosong">Kosong</a>'),
      '/harga': html('Harga', '<h2>Paket Pro</h2><p>Paket Pro seharga 99 ribu per bulan termasuk printer struk.</p>'),
      '/printer': html('Printer struk', '<h2>Bluetooth</h2><p>Nyalakan printer lalu buka Pengaturan, Printer, Cari.</p><a href="/harga">Harga</a>'),
      '/lama': { status: 301, location: '/printer' },
      '/data.json': { type: 'application/json', body: '{}' },
      '/keluar': { status: 302, location: 'https://other.test/masuk' },
      '/kosong': html('Kosong', '', '<meta name="robots" content="noindex">'),
    })
    const added = await addSite(cookie, product.id, `${ORIGIN}/`)
    expect(added.status).toBe(201)
    const created = await added.json<WebSite>()
    expect(created).toMatchObject({ status: 'crawling', progress: { queued: 1 } })
    await crawl()

    const [done] = await sites(cookie, product.id)
    expect(done).toMatchObject({ status: 'idle', page_count: 3, error: null, progress: { done: 3, queued: 0 } })
    expect(done!.next_crawl_at! - done!.crawled_at!).toBe(7 * 24 * 60 * 60 * 1000)
    const list = await pages(cookie, product.id, done!.id)
    expect(Object.fromEntries(list.map(page => [page.url.slice(ORIGIN.length), [page.status, page.error]]))).toEqual({
      '/lama': ['skipped', `Isinya sama dengan ${ORIGIN}/printer.`],
      '/keluar': ['skipped', 'Dialihkan ke luar situs.'],
      '/kosong': ['skipped', 'Halaman meminta tidak diindeks (noindex).'],
      '/': ['done', null],
      '/harga': ['done', null],
      '/printer': ['done', null],
    })
    expect(fetched).not.toContain('/admin/rahasia')
    expect(fetched).not.toContain('/data.json')
    expect(fetched.filter(path => path === '/harga')).toHaveLength(1)

    const db = database(env)
    const [hit] = await db.feedbackSearchWeb(product.id, 'paket pro')
    expect(hit).toMatchObject({ url: `${ORIGIN}/harga`, title: 'Harga', heading: 'Harga › Paket Pro' })
    expect(await db.feedbackWebPage(product.id, hit!.page_id)).toEqual({ id: hit!.page_id, url: `${ORIGIN}/harga`, title: 'Harga',
      text: '## Paket Pro\n\nPaket Pro seharga 99 ribu per bulan termasuk printer struk.' })
    expect(await db.feedbackSearchHelp(product.id, 'paket pro', 'public')).toEqual([])
  })

  it('re-reads: an unchanged page keeps its chunks, a changed one is chunked again, a page no longer linked goes', async () => {
    const { cookie, product } = await setup()
    serve({
      '/': html('Beranda', '<p>Selamat datang di dokumentasi.</p>', '', '<a href="/a">A</a> <a href="/b">B</a>'),
      '/a': html('Halaman A', '<p>Isi halaman A yang tetap sama.</p>'),
      '/b': html('Halaman B', '<p>Isi halaman B versi pertama.</p>'),
    })
    const created = await (await addSite(cookie, product.id, ORIGIN)).json<WebSite>()
    await crawl()
    const before = await webChunks()
    expect(before).toHaveLength(3)

    site['/'] = html('Beranda', '<p>Selamat datang di dokumentasi.</p>', '', '<a href="/b">B</a>')
    site['/b'] = html('Halaman B', '<p>Isi halaman B versi kedua.</p>')
    const restarted = await call(`/api/admin/feedback/web/${created.id}/crawl`, { method: 'POST', cookie, body: { productId: product.id } })
    expect(await restarted.json()).toMatchObject({ status: 'crawling' })
    await crawl()
    const after = await webChunks()
    expect(after.map(chunk => chunk.text)).toEqual(['Selamat datang di dokumentasi.', 'Isi halaman B versi kedua.'])
    expect(after[0]!.id).toBe(before[0]!.id)
    expect((await pages(cookie, product.id, created.id)).map(page => page.url)).toEqual([`${ORIGIN}/`, `${ORIGIN}/b`])
    expect((await sites(cookie, product.id))[0]).toMatchObject({ page_count: 2 })
  })

  it('stops at the page cap', async () => {
    const { cookie, product } = await setup()
    const links = Array.from({ length: 250 }, (_, index) => `<a href="/p${index}">${index}</a>`).join(' ')
    const pagesOf: Record<string, Answer> = { '/': html('Beranda', `<p>Daftar halaman.</p>${links}`) }
    for (let index = 0; index < 250; index++) pagesOf[`/p${index}`] = html(`Halaman ${index}`, `<p>Isi halaman nomor ${index}.</p>`)
    serve(pagesOf)
    await addSite(cookie, product.id, ORIGIN)
    await crawl()
    expect((await sites(cookie, product.id))[0]).toMatchObject({ page_count: 200 })
  })

  it('reports a site it cannot read', async () => {
    const { cookie, product } = await setup()
    serve({})
    await addSite(cookie, product.id, ORIGIN)
    await crawl()
    expect((await sites(cookie, product.id))[0]).toMatchObject({ status: 'idle', page_count: 0, error: 'Halaman tidak ditemukan.' })
  })

  it('refuses a duplicate and a sixth site, and deletes a site with its pages, chunks, and job', async () => {
    const { cookie, product } = await setup()
    serve({ '/': html('Beranda', '<p>Selamat datang.</p>') })
    const created = await (await addSite(cookie, product.id, ORIGIN)).json<WebSite>()
    expect((await addSite(cookie, product.id, `${ORIGIN}/`)).status).toBe(409)
    for (let index = 1; index < 5; index++) expect((await addSite(cookie, product.id, `${ORIGIN}/s${index}`)).status).toBe(201)
    expect(await (await addSite(cookie, product.id, `${ORIGIN}/s5`)).json()).toEqual({ error: 'Paling banyak 5 situs per produk.' })
    await crawl()
    expect((await webChunks()).length).toBeGreaterThan(0)

    expect((await call(`/api/admin/feedback/web/${created.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    const left = await sql(db => ({
      pages: db.exec<{ n: number }>('SELECT COUNT(*) AS n FROM fb_web_pages WHERE site_id = ?', created.id).one().n,
      jobs: db.exec<{ n: number }>("SELECT COUNT(*) AS n FROM fb_jobs WHERE json_extract(payload, '$.site') = ?", created.id).one().n,
    }))
    expect(left).toEqual({ pages: 0, jobs: 0 })
    expect(await database(env).feedbackSearchWeb(product.id, 'selamat datang')).toEqual([])
  })

  it('answers a site of another product like a missing one', async () => {
    const { cookie, product } = await setup()
    const other = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Tumpiru', slug: 'tumpiru' } })).json<Product>()
    serve({ '/': html('Beranda', '<p>Selamat datang di Kasir Belugro.</p>') })
    const created = await (await addSite(cookie, product.id, ORIGIN)).json<WebSite>()
    await crawl()
    expect((await call(`/api/admin/feedback/web/${created.id}?productId=${other.id}`, { cookie })).status).toBe(404)
    expect((await call(`/api/admin/feedback/web/${created.id}?productId=${other.id}`, { method: 'DELETE', cookie })).status).toBe(404)
    expect((await call(`/api/admin/feedback/web/${created.id}/crawl`, { method: 'POST', cookie, body: { productId: other.id } })).status).toBe(404)
    const db = database(env)
    expect(await db.feedbackSearchWeb(other.id, 'selamat datang')).toEqual([])
    const [hit] = await db.feedbackSearchWeb(product.id, 'selamat datang')
    expect(await db.feedbackWebPage(other.id, hit!.page_id)).toBeNull()
  })

  it('is for admins only', async () => {
    const { product } = await setup()
    expect((await call(`/api/admin/feedback/web?productId=${product.id}`)).status).toBe(401)
  })
})
