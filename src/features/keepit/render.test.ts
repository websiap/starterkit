import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { fileKeys, inDb, jobList, main, PNG, requested, runJobs, serve, twoUsers } from './testing'

const URL_A = 'https://site.test/a'
const PARAGRAPHS = Array.from({ length: 8 }, (_, i) => `<p>Kopi tubruk nomor ${i} diseduh dengan air panas, lalu dibiarkan sebentar sampai ampasnya turun ke dasar gelas.</p>`).join('')
const ARTICLE = `<html><head><title>Rendered</title><meta property="og:image" content="/img.png"></head><body><article><h1>Kopi</h1>${PARAGRAPHS}</article></body></html>`
const html = (body: string, status = 200) => () => new Response(body, { status, headers: { 'Content-Type': 'text/html' } })
const SHELL = html(`<html><head><title>Shell</title></head><body><div id="root"></div><noscript>${'Enable JavaScript. '.repeat(30)}</noscript><script>${'var a = 1;'.repeat(100)}</script></body></html>`)

type Answer = () => Response | Promise<Response>
const rendered = (result = ARTICLE, meta: object = { status: 200, title: '' }): Answer => () => Response.json({ success: true, result, meta })
const browser = vi.fn<(action: string, options: { url: string }) => Promise<Response>>()
const answer = (next: Answer) => browser.mockImplementation(async () => next())

beforeEach(async () => {
  browser.mockReset()
  answer(rendered())
  await runInDurableObject(main(), instance => { Object.defineProperty((instance as unknown as { env: object }).env, 'BROWSER', { value: { quickAction: browser }, configurable: true }) })
})

const turnOn = (perDay = 50) => inDb(sql => { putSetting(sql, 'keepit.renderer', 'cloudflare', null); putSetting(sql, 'keepit.rendersPerDay', perDay, null) })
async function link(url = URL_A) {
  const { app, adminCookie } = await twoUsers()
  const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'link', url })
  return { app, bookmarkId, adminCookie, read: async () => (await app.bookmarks.getBookmark.query({ bookmarkId, includeContent: true })).content as Record<string, unknown> }
}

describe('opening a page in a browser', () => {
  it('is off unless an admin turns it on', async () => {
    serve({ [URL_A]: html('', 403) })
    const { read } = await link()
    await runJobs()
    expect(await read()).toMatchObject({ crawlStatus: 'failure' })
    expect(await jobList()).toEqual([])
    expect(browser).not.toHaveBeenCalled()
  })

  it('reads what a site refused, and stays pending until then', async () => {
    await turnOn()
    serve({ [URL_A]: html('', 403), 'https://site.test/img.png': () => new Response(PNG, { headers: { 'Content-Type': 'image/png' } }) })
    const { read, app } = await link()
    await runJobs()
    expect(await read()).toMatchObject({ crawlStatus: 'pending' })
    expect(await jobList()).toMatchObject([{ kind: 'render' }])
    await runJobs()
    expect(browser.mock.calls).toEqual([['content', expect.objectContaining({ url: URL_A })]])
    expect(await read()).toMatchObject({ crawlStatus: 'success', title: 'Rendered', imageAssetId: expect.any(String), htmlContent: expect.stringContaining('Kopi tubruk') })
    expect((await app.bookmarks.searchBookmarks.query({ text: 'ampasnya' })).bookmarks).toHaveLength(1)
    expect(await jobList()).toEqual([])
  })

  it('reads a page that is empty without its JavaScript', async () => {
    await turnOn()
    serve({ [URL_A]: SHELL })
    const { read } = await link()
    await runJobs()
    // Usable meanwhile.
    expect(await read()).toMatchObject({ crawlStatus: 'success', title: 'Shell', htmlContent: null })
    await runJobs()
    expect(await read()).toMatchObject({ crawlStatus: 'success', title: 'Rendered', htmlContent: expect.any(String) })
    expect(await jobList()).toEqual([])
  })

  it('is not used when a plain request says enough', async () => {
    await turnOn()
    serve({
      [URL_A]: html(ARTICLE), 'https://site.test/gone': html('', 410), 'https://site.test/file.pdf': () => new Response('%PDF-', { headers: { 'Content-Type': 'application/pdf' } }),
      'https://site.test/menu': html(`<body>${'<a href="/x">Halaman depan</a> '.repeat(40)}</body>`),
    })
    const { app } = await link()
    for (const path of ['missing', 'gone', 'file.pdf', 'menu']) await app.bookmarks.createBookmark.mutate({ type: 'link', url: `https://site.test/${path}` })
    for (let i = 0; i < 3; i++) await runJobs()
    expect(requested).toContain('https://site.test/menu')
    expect(await jobList()).toEqual([])
    expect(browser).not.toHaveBeenCalled()
  })

  it('comes only after a site that is away was tried again', async () => {
    await turnOn()
    serve({ [URL_A]: html('', 503) })
    const { read } = await link()
    for (let i = 0; i < 2; i++) {
      await runJobs()
      expect(await jobList()).toMatchObject([{ kind: 'crawl', attempts: i + 1 }])
    }
    await runJobs()
    expect(await jobList()).toMatchObject([{ kind: 'render' }])
    await runJobs()
    expect(await read()).toMatchObject({ crawlStatus: 'success', title: 'Rendered' })
  })

  it.each<[string, Answer]>([
    ['is busy', () => Response.json({ success: false, errors: [{ code: 2001, message: 'Rate limit exceeded' }] }, { status: 429 })],
    ['breaks', () => { throw new Error('gone') }],
    ['is refused too', rendered(ARTICLE, { status: 403 })],
    ['answers nonsense', () => new Response('<html>')],
    ['finds a page that is too large', rendered('x'.repeat(2 * 1024 * 1024 + 1))],
  ])('keeps the first result when the browser %s', async (_, next) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await turnOn()
    answer(next)
    serve({ [URL_A]: SHELL, 'https://site.test/no': html('', 403) })
    const { app, read } = await link()
    const refused = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://site.test/no' })
    for (let i = 0; i < 3; i++) await runJobs()
    expect(browser).toHaveBeenCalledTimes(2)
    expect(await read()).toMatchObject({ crawlStatus: 'success', title: 'Shell' })
    expect((await app.bookmarks.getBookmark.query({ bookmarkId: refused.id })).content).toMatchObject({ crawlStatus: 'failure' })
    expect(await jobList()).toEqual([])
  })

  it('stops at the day’s limit, and opens pages ten seconds apart', async () => {
    await turnOn(2)
    const urls = ['b', 'c', 'd'].map(name => `https://site.test/${name}`)
    serve(Object.fromEntries(urls.map(url => [url, html('', 403)])))
    const { app } = await twoUsers()
    for (const url of urls) await app.bookmarks.createBookmark.mutate({ type: 'link', url })
    await runJobs()
    const times = (await jobList()).map(job => job.run_at).sort()
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(9000)
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(9000)
    for (let i = 0; i < 3; i++) await runJobs()
    expect(browser).toHaveBeenCalledTimes(2)
    const statuses = (await app.bookmarks.getBookmarks.query({})).bookmarks.map(({ content }) => content.type === 'link' && content.crawlStatus).sort()
    expect(statuses).toEqual(['failure', 'success', 'success'])
    // Another day.
    await inDb(sql => sql.exec("UPDATE kp_render_days SET day = '2020-01-01'"))
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://site.test/b' })
    const failed = (await app.bookmarks.getBookmarks.query({})).bookmarks.find(({ content }) => content.type === 'link' && content.crawlStatus === 'failure')!
    await app.bookmarks.recrawlBookmark.mutate({ bookmarkId: failed.id })
    await runJobs()
    await runJobs()
    expect(browser).toHaveBeenCalledTimes(3)
    expect(await inDb(sql => sql.exec('SELECT count(*) AS n, max(used) AS used FROM kp_render_days').one())).toEqual({ n: 1, used: 1 })
  })

  it('leaves imported links alone until someone asks', async () => {
    await turnOn()
    serve({ [URL_A]: html('', 403) })
    const { app, adminCookie: cookie } = await twoUsers()
    const { call } = await import('../../../tests/helpers')
    await call('/api/keepit/import/bookmarks', { method: 'POST', cookie, body: { bookmarks: [{ type: 'link', url: URL_A }] } })
    await runJobs()
    const [bookmark] = (await app.bookmarks.getBookmarks.query({})).bookmarks
    expect(bookmark!.content).toMatchObject({ crawlStatus: 'failure' })
    expect(browser).not.toHaveBeenCalled()
    await app.bookmarks.recrawlBookmark.mutate({ bookmarkId: bookmark!.id })
    await runJobs()
    await runJobs()
    expect(browser).toHaveBeenCalledTimes(1)
  })

  it('drops the page when the link changed meanwhile', async () => {
    await turnOn()
    serve({ [URL_A]: html('', 403), 'https://site.test/img.png': () => new Response(PNG) })
    const { app, bookmarkId, read } = await link()
    // Another address, asked for again, deleted: each while the browser is busy.
    for (const change of [
      () => app.bookmarks.updateBookmark.mutate({ bookmarkId, url: 'https://site.test/other' }),
      () => app.bookmarks.recrawlBookmark.mutate({ bookmarkId }),
      () => app.bookmarks.deleteBookmark.mutate({ bookmarkId }),
    ]) {
      await app.bookmarks.updateBookmark.mutate({ bookmarkId, url: URL_A })
      await app.bookmarks.recrawlBookmark.mutate({ bookmarkId })
      await runJobs()
      expect(await jobList()).toMatchObject([{ kind: 'render' }])
      answer(async () => { await change(); return rendered()() })
      await runJobs()
      const crawls = (await jobList()).filter(job => job.kind !== 'delete_object')
      if (crawls.length) expect([crawls[0]!.kind, (await read()).crawlStatus, (await read()).title]).toEqual(['crawl', 'pending', expect.stringContaining('https://site.test/')])
    }
    await runJobs()
    expect([await jobList(), await fileKeys()]).toEqual([[], []])
  })

  it('does not try a page again that stopped the server', async () => {
    await turnOn()
    serve({ [URL_A]: html('', 403) })
    const { read } = await link()
    await runJobs()
    await inDb(sql => sql.exec('UPDATE kp_jobs SET attempts = 1'))
    await runJobs()
    expect(browser).not.toHaveBeenCalled()
    expect(await read()).toMatchObject({ crawlStatus: 'failure' })
  })
})
