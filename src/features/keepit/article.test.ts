import { parseHTML } from 'linkedom/worker'
import { describe, expect, it } from 'vitest'
import { readArticle, rewrite } from './article'
import { inDb, jobList, runJobs, serve, twoUsers } from './testing'

const URL_A = 'https://site.test/a/page'
const LONG = 'Menyeduh kopi butuh air panas, bubuk yang baru digiling, dan sedikit kesabaran, kata barista itu. '.repeat(4)
const page = (body: string) => `<!doctype html><html><head><title>T</title></head><body><nav><a href="/x">Menu</a></nav><article><h1>T</h1>${body}</article><footer>Kaki</footer></body></html>`
const clean = (html: string) => rewrite((parseHTML(`<html><body>${html}</body></html>`).document as unknown as Document).body, URL_A).html

describe('finding an article', () => {
  it('takes the article, with its addresses made whole', () => {
    const article = readArticle(page(`<p>${LONG}</p><p>${LONG} <a href="../b?x=1&amp;y=2">lanjut</a> &lt;b&gt;</p><img src="/foto.png" alt="Foto"><p>${LONG}</p>`), URL_A)!
    expect(article.html).toContain('<a href="https://site.test/b?x=1&amp;y=2">lanjut</a> &lt;b&gt;')
    expect(article.html).toContain('<img src="https://site.test/foto.png" alt="Foto">')
    expect(article.html).not.toMatch(/Menu|Kaki/)
    expect(article.text).toContain('lanjut <b>')
  })

  it('shows pictures that would load later', () => {
    const { html } = readArticle(page(`<p>${LONG}</p><img src="data:image/gif;base64,R0" data-src="/1.png"><p>${LONG}</p><img srcset="/2.png 1x, /3.png 2x"><p>${LONG}</p>`), URL_A)!
    expect(html).toContain('src="https://site.test/1.png"')
    expect(html).toContain('src="https://site.test/2.png"')
  })

  it('finds nothing in a page without one, or that is broken or too long', () => {
    for (const html of ['', 'x', page('<p>Aktifkan JavaScript.</p>'), '<html><body></body></html>', '<<<>>', '</p></div>', `<div>${'<a href=/x>berita</a>'.repeat(4000)}</div>`]) {
      expect(readArticle(html, URL_A), html.slice(0, 40)).toBeNull()
    }
    expect(readArticle(page(`<p>${LONG}</p>`.repeat(3000)), URL_A)).toBeNull()
    // No body, no end tags.
    expect(readArticle(`<title>T</title><p>${LONG}<p>${LONG}<p>${LONG}`, URL_A)?.text).toContain('barista')
  })
})

describe('what is written again', () => {
  it('keeps the structure, and nothing that runs', () => {
    expect(clean('<section><h2 class="x" id="y">J</h2><p onclick="x()" style="color:red">a <b>b</b><br>c</p></section>')).toBe('<div><h2>J</h2><p>a <b>b</b><br>c</p></div>')
    expect(clean('<table><tr><th colspan="2" onmouseover="x">a</th><td rowspan="x">b</td></tr></table><ol start="3"><li>c</li></ol>'))
      .toBe('<table><tr><th colspan="2">a</th><td>b</td></tr></table><ol start="3"><li>c</li></ol>')
    for (const html of ['<script>alert(1)</script>', '<style>p{}</style>', '<iframe src="https://evil.test"></iframe>', '<svg><a href="javascript:1"><text>s</text></a><script>1</script></svg>',
      '<math><mtext><img src=x onerror=1></mtext></math>', '<object data="x"></object><embed src="x">', '<template><img src=x onerror=1></template>', '<form><input value=1><button>b</button></form>',
      '<noscript><p>n</p></noscript>', '<!-- <img src=x onerror=1> -->', '<textarea></textarea>', '<video src="https://x.test/v"></video>']) expect(clean(html), html).toBe('')
  })

  it('lets only safe addresses through', () => {
    for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java&#x73;cript:alert(1)', 'jav&#x09;ascript:alert(1)', 'data:text/html,x', 'vbscript:x', '#catatan', 'http://127.0.0.1/', 'https://u:p@evil.test/', '']) {
      expect(clean(`<a href="${href}">t</a>`), href).toBe('t')
      expect(clean(`<img src="${href === '#catatan' ? 'data:x' : href}">`), href).toBe('')
    }
    expect(clean('<a href="mailto:a@b.test">t</a><a href="//cdn.test/x">u</a>')).toBe('<a href="mailto:a@b.test">t</a><a href="https://cdn.test/x">u</a>')
    expect(clean('<img src="/a.png" srcset="javascript:1 2x" onerror="x" width="640" height="9e9" alt="&quot;&gt;&lt;script&gt;">')).toBe('<img src="https://site.test/a.png" alt="&quot;&gt;&lt;script&gt;" width="640">')
    expect(clean('<a href="/x?&quot;onclick=1&lt;">t</a>')).toBe('<a href="https://site.test/x?%22onclick=1%3C">t</a>')
    expect(clean(`${'<div>'.repeat(5000)}x`)).not.toContain('x')
  })
})

describe('the reader view of a link', () => {
  const html = (body: string) => () => new Response(page(body), { headers: { 'Content-Type': 'text/html' } })
  async function link() {
    const { app, other } = await twoUsers()
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'link', url: URL_A })
    const read = async (includeContent = true) => (await app.bookmarks.getBookmark.query({ bookmarkId, includeContent })).content as { htmlContent: string | null; crawlStatus: string }
    return { app, other, bookmarkId, read }
  }
  const ARTICLE = html(`<p>${LONG}</p><p>${LONG}</p><p>${LONG}</p>`)

  it('is in the bookmark only when asked for, and can be searched', async () => {
    serve({ [URL_A]: ARTICLE })
    const { app, read } = await link()
    expect(await read()).toMatchObject({ htmlContent: null, crawlStatus: 'pending' })
    await runJobs()
    expect((await read()).htmlContent).toContain('barista')
    expect((await read(false)).htmlContent).toBeNull()
    expect(await jobList()).toEqual([])
    const [found, listed] = [await app.bookmarks.searchBookmarks.query({ text: 'barista' }), await app.bookmarks.getBookmarks.query({ includeContent: true })]
    for (const { bookmarks } of [found, listed]) expect(bookmarks).toMatchObject([{ content: { htmlContent: null } }])
  })

  it('stays when a later read finds none, and goes with its address', async () => {
    serve({ [URL_A]: ARTICLE, 'https://site.test/b': html('') })
    const { app, bookmarkId, read } = await link()
    await runJobs()
    serve({ [URL_A]: html('') , 'https://site.test/b': html('') })
    await app.bookmarks.recrawlBookmark.mutate({ bookmarkId })
    await runJobs()
    expect(await read()).toMatchObject({ crawlStatus: 'success', htmlContent: expect.stringContaining('barista') })
    await app.bookmarks.updateBookmark.mutate({ bookmarkId, url: 'https://site.test/b' })
    expect(await read()).toMatchObject({ crawlStatus: 'pending', htmlContent: null })
    expect((await app.bookmarks.searchBookmarks.query({ text: 'barista' })).bookmarks).toEqual([])
    await runJobs()
    expect(await read()).toMatchObject({ crawlStatus: 'success', htmlContent: null })
  })

  it('missing leaves the link read, also when finding it stopped the object each time', async () => {
    serve({ [URL_A]: ARTICLE })
    const { read, bookmarkId } = await link()
    await inDb(sql => {
      sql.exec("UPDATE kp_links SET crawl_status = 'success', crawled_at = '2026-01-01T00:00:00.000Z'")
      sql.exec('UPDATE kp_jobs SET attempts = 3 WHERE ref = ?', bookmarkId)
    })
    await runJobs()
    expect(await read()).toMatchObject({ crawlStatus: 'success', htmlContent: null })
    expect(await jobList()).toEqual([])
  })
})
