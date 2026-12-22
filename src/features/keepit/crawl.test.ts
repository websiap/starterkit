import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it, vi } from 'vitest'
import { MIGRATIONS } from './schema'
import { decodePage, publicUrl, readMetadata } from './page'
import { fileKeys, getFile, inDb, jobList, letAlarmRing, main, PNG, requested, runJobs, serve, twoUsers } from './testing'

const URL_A = 'https://site.test/a'
const html = (head: string, headers: Record<string, string> = {}) => () => new Response(`<html><head>${head}</head><body>Hi</body></html>`, { headers: { 'Content-Type': 'text/html', ...headers } })
const picture = () => new Response(PNG, { headers: { 'Content-Type': 'image/png' } })
const to = (location: string) => () => new Response(null, { status: 302, headers: { Location: location } })
const PAGE = html(`<title>Fallback</title><meta property="og:title" content="Kopi &amp; susu"><meta name="description" content="  Resep
  kopi "><meta property="og:image" content="/img.png"><link rel="shortcut icon" href="/icon.png"><meta name="author" content="Ani">
  <meta property="og:site_name" content="Situs"><meta property="article:published_time" content="2026-01-02T03:04:05+07:00">`)

/** One user with one link, not read yet. */
async function link(url = URL_A, input: object = {}) {
  const { app, key, userId } = await twoUsers()
  const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'link', url, ...input })
  return { app, key, userId, bookmarkId, read: async () => (await app.bookmarks.getBookmark.query({ bookmarkId })) }
}

describe('reading a link', () => {
  it('fills in what the page says, with its picture', async () => {
    serve({ [URL_A]: PAGE, 'https://site.test/img.png': picture })
    const { read, key } = await link(URL_A, { title: 'Mine' })
    expect((await read()).content).toMatchObject({ crawlStatus: 'pending', title: URL_A })
    await runJobs()
    const bookmark = await read()
    expect(bookmark).toMatchObject({
      title: 'Mine', assets: [{ assetType: 'bannerImage', size: PNG.length }],
      content: {
        url: URL_A, crawlStatus: 'success', title: 'Kopi & susu', description: 'Resep kopi', imageUrl: 'https://site.test/img.png', favicon: 'https://site.test/icon.png',
        author: 'Ani', publisher: 'Situs', datePublished: new Date('2026-01-01T20:04:05Z'), dateModified: null, crawledAt: expect.any(Date),
      },
    })
    const { imageAssetId } = bookmark.content as { imageAssetId: string }
    expect(imageAssetId).toBe(bookmark.assets[0]!.id)
    expect(new Uint8Array(await (await getFile(key, imageAssetId)).arrayBuffer())).toEqual(PNG)
    expect(await jobList()).toEqual([])
  })

  it('succeeds for a page that says nothing, and without its picture', async () => {
    serve({ [URL_A]: html('') })
    const bare = await link()
    await runJobs()
    expect((await bare.read()).content).toMatchObject({ crawlStatus: 'success', title: URL_A, imageUrl: null, imageAssetId: null })
    // The picture is missing, or no picture: the app gets its address.
    for (const answer of [undefined, () => new Response('<html>', { headers: { 'Content-Type': 'image/png' } })]) {
      serve({ [URL_A]: PAGE, ...(answer ? { 'https://site.test/img.png': answer } : {}) })
      await bare.app.bookmarks.recrawlBookmark.mutate({ bookmarkId: bare.bookmarkId, archiveFullPage: false })
      expect((await bare.read()).content).toMatchObject({ crawlStatus: 'pending' })
      await runJobs()
      expect((await bare.read()).content).toMatchObject({ crawlStatus: 'success', imageUrl: 'https://site.test/img.png', imageAssetId: null })
    }
    expect(await fileKeys()).toEqual([])
  })

  it('takes a link to a file by its name, and an image as its own picture', async () => {
    serve({ 'https://site.test/foto%20kopi.png': picture, 'https://site.test/buku.pdf': () => new Response('%PDF-', { headers: { 'Content-Type': 'application/pdf' } }) })
    const image = await link('https://site.test/foto%20kopi.png')
    await image.app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://site.test/buku.pdf' })
    await runJobs()
    expect((await image.read()).content).toMatchObject({ crawlStatus: 'success', title: 'foto kopi.png', imageAssetId: expect.any(String) })
    expect((await image.app.bookmarks.getBookmarks.query({})).bookmarks[0]!.content).toMatchObject({ crawlStatus: 'success', title: 'buku.pdf', imageAssetId: null })
  })

  it('tries a site that is away again, then gives up', async () => {
    serve({ [URL_A]: () => new Response('', { status: 503 }) })
    const { read, app, bookmarkId } = await link()
    for (const [attempts, wait] of [[1, 10_000], [2, 60_000]] as const) {
      await runJobs()
      const [job] = await jobList()
      expect(job).toMatchObject({ kind: 'crawl', ref: bookmarkId, attempts })
      expect(Math.abs(job!.run_at - Date.now() - wait)).toBeLessThan(5000)
      expect((await read()).content).toMatchObject({ crawlStatus: 'pending' })
    }
    await runJobs()
    expect((await read()).content).toMatchObject({ crawlStatus: 'failure', title: URL_A })
    expect(await jobList()).toEqual([])
    // "Refresh" starts over.
    serve({ [URL_A]: PAGE })
    await app.bookmarks.recrawlBookmark.mutate({ bookmarkId })
    await runJobs()
    expect((await read()).content).toMatchObject({ crawlStatus: 'success', title: 'Kopi & susu' })
  })

  it('gives up at once on a page that is gone, and retries one that times out', async () => {
    const { read, app } = await link()
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://slow.test/' })
    serve({ 'https://slow.test/': () => { throw new DOMException('Too slow', 'TimeoutError') } })
    await runJobs()
    expect((await read()).content).toMatchObject({ crawlStatus: 'failure' })
    expect(await jobList()).toMatchObject([{ kind: 'crawl', attempts: 1 }])
  })

  it('gives up on a page that stops the object each time', async () => {
    const { read } = await link()
    await inDb(sql => sql.exec('UPDATE kp_jobs SET attempts = 3'))
    await runJobs()
    expect(requested).toEqual([])
    expect((await read()).content).toMatchObject({ crawlStatus: 'failure' })
  })

  it('follows redirects, but never into a private network, nor forever', async () => {
    const { app } = await twoUsers()
    const save = async (url: string) => (await app.bookmarks.createBookmark.mutate({ type: 'link', url })).id
    serve({
      'https://a.test/': to('/next'), 'https://a.test/next': to(URL_A), [URL_A]: PAGE,
      'https://b.test/': to('http://169.254.169.254/latest'), 'https://loop.test/': to('https://loop.test/'),
      'https://c.test/': html('<meta property="og:image" content="http://192.168.1.1/x.png"><title>C</title>'),
    })
    const ids = [await save('https://a.test/'), await save('https://b.test/'), await save('https://loop.test/'), await save('https://c.test/'), await save('http://localhost:8080/admin')]
    await runJobs()
    await runJobs()
    const statuses = await Promise.all(ids.map(async bookmarkId => (await app.bookmarks.getBookmark.query({ bookmarkId })).content))
    expect(statuses).toMatchObject([
      { crawlStatus: 'success', title: 'Kopi & susu', url: 'https://a.test/' }, { crawlStatus: 'failure' }, { crawlStatus: 'failure' }, { crawlStatus: 'success', title: 'C', imageUrl: null },
      { crawlStatus: 'failure' },
    ])
    expect(requested.filter(url => /169\.254|192\.168|localhost/.test(url))).toEqual([])
    expect(requested.filter(url => url === 'https://loop.test/')).toHaveLength(6)
  })

  it('reads three at a time, and rings the alarm for the rest', async () => {
    const { app } = await twoUsers()
    for (let i = 0; i < 5; i++) await app.bookmarks.createBookmark.mutate({ type: 'link', url: `https://site.test/${i}` })
    await runJobs()
    expect(await jobList()).toHaveLength(2)
    await runJobs()
    expect(await jobList()).toHaveLength(0)
  })

  it('runs by itself after a link is saved', async () => {
    letAlarmRing()
    serve({ [URL_A]: PAGE })
    const { read } = await link()
    await vi.waitFor(async () => expect((await read()).content).toMatchObject({ crawlStatus: 'success', title: 'Kopi & susu' }), { timeout: 5000 })
  })

  it('drops what it read when the bookmark was deleted or changed meanwhile', async () => {
    const { app, bookmarkId, read } = await link()
    let during = async () => {}
    serve({ [URL_A]: PAGE, 'https://site.test/img.png': async () => { await during(); return picture() }, 'https://site.test/b': html('<title>B</title>') })
    during = async () => { await app.bookmarks.updateBookmark.mutate({ bookmarkId, url: 'https://site.test/b' }) }
    await runJobs()
    expect((await read()).content).toMatchObject({ url: 'https://site.test/b', title: 'https://site.test/b', crawlStatus: 'pending' })
    expect((await jobList()).map(({ kind, attempts }) => ({ kind, attempts }))).toEqual([{ kind: 'crawl', attempts: 0 }, { kind: 'delete_object', attempts: 0 }])
    await runJobs()
    expect((await read()).content).toMatchObject({ title: 'B', crawlStatus: 'success' })

    await app.bookmarks.updateBookmark.mutate({ bookmarkId, url: URL_A })
    during = async () => { await app.bookmarks.deleteBookmark.mutate({ bookmarkId }) }
    await runJobs()
    await runJobs()
    expect(await fileKeys()).toEqual([])
    expect(await jobList()).toEqual([])
  })

  it('forgets the old page when the address changes, and keeps what the same change sets', async () => {
    serve({ [URL_A]: PAGE, 'https://site.test/img.png': picture })
    const { app, bookmarkId, read } = await link()
    await runJobs()
    // Only a title: nothing to read again.
    await app.bookmarks.updateBookmark.mutate({ bookmarkId, title: 'x', url: URL_A })
    expect(await jobList()).toEqual([])
    await app.bookmarks.updateBookmark.mutate({ bookmarkId, url: 'https://site.test/b', author: 'Budi' })
    expect(await read()).toMatchObject({ assets: [], content: { title: 'https://site.test/b', description: null, imageUrl: null, author: 'Budi', publisher: null, crawlStatus: 'pending' } })
    await runJobs()
    expect(await fileKeys()).toEqual([])
  })

  it('queues the links saved before there was a crawler', async () => {
    const jobs = await runInDurableObject(main(), (_, { storage }) => {
      const later = MIGRATIONS.findIndex(migration => migration.name === 'keepit_0006_jobs')
      storage.sql.exec('PRAGMA defer_foreign_keys = ON')
      for (const name of ['kp_asset_texts', 'kp_prompts', 'kp_ai_days', 'kp_list_invites', 'kp_list_members', 'kp_render_days', 'kp_articles', 'kp_reading_progress', 'kp_highlights', 'kp_search', 'kp_search_docs', 'kp_assets', 'kp_jobs', 'kp_links', 'kp_texts', 'kp_bookmark_tags', 'kp_list_items', 'kp_bookmarks']) storage.sql.exec(`DROP TABLE ${name}`)
      storage.sql.exec(MIGRATIONS.find(migration => migration.name === 'keepit_0002_bookmarks')!.sql)
      storage.sql.exec(`CREATE TABLE kp_bookmark_tags (bookmark_id TEXT, tag_id TEXT, attached_by TEXT);
        INSERT INTO users (id, username, email, password_hash, role, active, must_change_password, created_at) VALUES (1, 'admin', 'a@example.test', 'x', 'admin', 1, 0, '2026-01-01');
        INSERT INTO kp_bookmarks (id, user_id, type, title, created_at) VALUES ('one', 1, 'link', 'Resep', '2026-01-01T00:00:00.000Z');
        INSERT INTO kp_links (bookmark_id, user_id, url, url_key, crawl_status) VALUES ('one', 1, 'https://a.test', 'https://a.test/', 'success');
        ALTER TABLE kp_lists DROP COLUMN query`)
      for (const migration of MIGRATIONS.slice(later)) storage.sql.exec(migration.sql)
      return {
        jobs: storage.sql.exec('SELECT kind, ref FROM kp_jobs').toArray(), status: storage.sql.exec('SELECT crawl_status FROM kp_links').one(),
        found: storage.sql.exec("SELECT d.bookmark_id AS id FROM kp_search JOIN kp_search_docs d ON d.id = kp_search.rowid WHERE kp_search MATCH 'resep'").toArray(),
      }
    })
    expect(jobs).toEqual({ jobs: [{ kind: 'crawl', ref: 'one' }], status: { crawl_status: 'pending' }, found: [{ id: 'one' }] })
  })
})

describe('reading a page', () => {
  it('knows a public address', () => {
    for (const url of ['https://example.com/a', 'http://93.184.216.34/', 'https://sub.example.co.id:8443/x', 'http://100.1.1.1/']) expect(publicUrl(url), url).toBe(url)
    for (const url of ['ftp://example.com', 'javascript:alert(1)', 'data:image/png;base64,xx', 'http://user:pw@example.com', 'http://localhost', 'http://intranet/', 'http://127.0.0.1', 'http://2130706433/',
      'http://0x7f.1/', 'http://10.1.2.3', 'http://172.16.0.1', 'http://192.168.0.1', 'http://100.97.194.125', 'http://169.254.1.1', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://nas.local./', 'http://db.internal', '', 'x']) {
      expect(publicUrl(url), url).toBeNull()
    }
  })

  it('decodes other encodings', () => {
    const latin = Uint8Array.from('caf\xe9', char => char.charCodeAt(0))
    expect(decodePage(latin, 'text/html; charset=iso-8859-1')).toBe('café')
    const meta = Uint8Array.from('<meta charset="shift_jis">\x83\x65\x83\x58\x83\x67', char => char.charCodeAt(0))
    expect(decodePage(meta, 'text/html')).toContain('テスト')
    expect(decodePage(new TextEncoder().encode('kopi ☕'), 'text/html; charset=nonsense')).toBe('kopi ☕')
  })

  it('takes the first title, reads entities, and leaves out what is no use', async () => {
    const found = await readMetadata(`<title>A &#8211; B &#x2615; &unknown;</title><svg><title>Icon</title></svg><base href="https://cdn.test/x/"><meta property="og:image" content="y.png?a=1&amp;b=2">
      <meta property="article:author" content="https://facebook.com/ani"><meta property="article:published_time" content="yesterday"><meta property="og:description" content="">
      <meta name="description" content="D"><link rel="stylesheet" href="s.css"><link rel="apple-touch-icon" href="data:,x">`, 'https://site.test/')
    expect(found).toEqual({
      letters: 0, title: 'A – B ☕ &unknown;', description: 'D', imageUrl: 'https://cdn.test/x/y.png?a=1&b=2', favicon: null, author: null, publisher: null, datePublished: null, dateModified: null,
    })
    expect((await readMetadata(`<title>${'x'.repeat(5000)}</title>`, 'https://site.test/')).title).toHaveLength(1000)
  })
})
