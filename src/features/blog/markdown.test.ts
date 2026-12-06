import { describe, expect, it } from 'vitest'
import { mediaIdsOf, renderMarkdown } from './markdown'

describe('markdown (BLOG-05)', () => {
  it('escapes raw HTML', () => {
    const html = renderMarkdown('Halo <script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;script&gt;')
  })

  it('refuses javascript: and data: links, keeps http, https, mailto, and relative ones', () => {
    const html = renderMarkdown('[a](javascript:alert(1)) [b](JaVaScRiPt:alert(1)) [c](data:text/html,x) [d](https://contoh.id) [e](mailto:a@b.id) [f](/p/halo) [g](#bagian)')
    expect(html).not.toMatch(/href="(javascript|data):/i)
    expect(html).toContain('href="https://contoh.id"')
    expect(html).toContain('href="mailto:a@b.id"')
    expect(html).toContain('href="/p/halo"')
    expect(html).toContain('href="#bagian"')
  })

  it('shows only the blog’s own images; an outside image becomes a link', () => {
    const html = renderMarkdown('![Kucing](/media/12) ![Luar](https://contoh.id/a.png) ![x](javascript:alert(1))')
    expect(html).toContain('<img src="/media/12" alt="Kucing"')
    expect(html).not.toContain('<img src="https://')
    expect(html).toContain('<a href="https://contoh.id/a.png" rel="noopener noreferrer">Luar</a>')
    expect(html).not.toMatch(/(src|href)="javascript:/i)
  })

  it('gives headings unique ids and keeps the code language', () => {
    const html = renderMarkdown('## Mulai di Sini\n\n## Mulai di Sini\n\n```ts\nconst a = 1\n```')
    expect(html).toContain('<h2 id="mulai-di-sini">')
    expect(html).toContain('<h2 id="mulai-di-sini-2">')
    expect(html).toContain('<code class="language-ts">')
  })

  it('makes relative links and images absolute for the feed', () => {
    const html = renderMarkdown('[a](/p/halo) ![b](/media/3) [c](https://lain.id)', { origin: 'https://blog.id' })
    expect(html).toContain('href="https://blog.id/p/halo"')
    expect(html).toContain('src="https://blog.id/media/3"')
    expect(html).toContain('href="https://lain.id"')
  })

  it('finds the media a body uses', () => {
    expect(mediaIdsOf('![a](/media/3) [b](/media/7 "judul") ![c](/media/3) [d](/media/x) ![e](https://x.id/media/9)')).toEqual([3, 7])
  })
})
