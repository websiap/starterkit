import { describe, expect, it } from 'vitest'
import { sanitizeRichText } from './sanitize'

const clean = (html: string) => sanitizeRichText(html)
const EXTERNAL = 'rel="noopener noreferrer nofollow ugc" target="_blank"'

describe('sanitizeRichText', () => {
  it('keeps the allowed structure', async () => {
    expect(await clean('<h2>Judul</h2><p>Satu <strong>dua</strong> <em>tiga</em> <u>u</u> <s>s</s><br>baris</p><ul><li>a</li></ul><ol><li>b</li></ol><blockquote>kutip</blockquote>'))
      .toBe('<h2>Judul</h2><p>Satu <strong>dua</strong> <em>tiga</em> <u>u</u> <s>s</s><br>baris</p><ul><li>a</li></ul><ol><li>b</li></ol><blockquote>kutip</blockquote>')
    expect(await clean('<h1>a</h1><b>b</b><i>i</i><h6>h</h6>')).toBe('<h2>a</h2><strong>b</strong><em>i</em><h4>h</h4>')
  })

  it('unwraps unknown elements and drops dangerous ones with their content', async () => {
    expect(await clean('<div class="x"><span style="color:red">teks</span></div>')).toBe('teks')
    expect(await clean('<p>a</p><script>alert(1)</script><style>p{}</style><p>b</p>')).toBe('<p>a</p><p>b</p>')
    expect(await clean('<textarea><p>in</textarea><title><img src=x onerror=1></title>ok')).toBe('ok')
    expect(await clean('<svg><a href="https://x.test">s</a><script>1</script></svg>after')).toBe('after')
    expect(await clean('<noscript><p>n</p></noscript><template><p>t</p></template><form><input value=1>f</form>z')).toBe('z')
    expect(await clean('<script/>alert(1)</script>x')).toBe('x')
    expect(await clean('<p>keep</p><script>never closed')).toBe('<p>keep</p>')
  })

  it('removes every attribute it does not know, including event handlers', async () => {
    expect(await clean('<p onclick="x()" class="c" id="i" style="s">t</p>')).toBe('<p>t</p>')
    expect(await clean('<img src="/api/media/a.jpg" onerror="alert(1)" alt="foto">')).toBe('<img src="/api/media/a.jpg" alt="foto" loading="lazy">')
  })

  it('accepts only http(s) links and site paths, decoding references first', async () => {
    expect(await clean('<a href="https://contoh.id/a?x=1&amp;y=2">t</a>')).toBe(`<a href="https://contoh.id/a?x=1&amp;y=2" ${EXTERNAL}>t</a>`)
    expect(await clean('<a href="/kampanye/air">t</a>')).toBe('<a href="/kampanye/air">t</a>')
    for (const href of ['javascript:alert(1)', 'java&#x73;cript:alert(1)', 'jav&#x09;ascript:alert(1)', ' javascript:alert(1)', 'JAVASCRIPT:alert(1)',
      'data:text/html,<script>1</script>', 'vbscript:x', '//evil.test/x', '/\\evil.test', 'https://user:pw@evil.test', 'mailto:a@b.c', 'jav\nascript:1'])
      expect(await clean(`<a href="${href}">t</a>`), href).toBe('t')
  })

  it('keeps images only from this site’s media unless told otherwise', async () => {
    expect(await clean('<img src="https://tracker.test/p.gif">')).toBe('')
    expect(await clean('<img src="/api/media/a.jpg" width="640" height="abc">')).toBe('<img src="/api/media/a.jpg" alt="" loading="lazy" width="640">')
    const mapped = await sanitizeRichText('<img src="https://lama.test/wp-content/uploads/a.jpg">', { image: src => src.includes('/wp-content/') ? '/api/media/legacy/a.jpg' : null })
    expect(mapped).toBe('<img src="/api/media/legacy/a.jpg" alt="" loading="lazy">')
  })

  it('turns YouTube and Vimeo players into iframes built from their id, and drops other iframes', async () => {
    const youtube = await clean('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" onload="x()" width="9999">fallback</iframe>')
    expect(youtube).toMatch(/^<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ" title="Video" loading="lazy" [^<]*><\/iframe>$/)
    expect(youtube).not.toContain('onload')
    expect(await clean('<iframe src="https://player.vimeo.com/video/76979871"></iframe>')).toContain('src="https://player.vimeo.com/video/76979871"')
    expect(await clean('<iframe src="https://evil.test/embed/dQw4w9WgXcQ"></iframe>x')).toBe('x')
    // Parameters are not carried over: the iframe is built from the id alone.
    expect(await clean('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&x=<"></iframe>')).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"')
    expect(await clean('<iframe srcdoc="<script>1</script>"></iframe>x')).toBe('x')
  })

  it('never lets content close or leave the page around it', async () => {
    expect(await clean('<p>satu</div></div></p>liar</span></section><p>dua')).toBe('<p>satu</p>liar<p>dua</p>')
    expect(await clean('<a href="https://x.test">tidak ditutup')).toBe(`<a href="https://x.test/" ${EXTERNAL}>tidak ditutup</a>`)
    expect(await clean('<ul><li>a<li>b</ul>')).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(await clean('<p>a<p>b')).toBe('<p>a</p><p>b</p>')
    expect(await clean('<a href="/a">1<a href="/b">2</a></a>')).toBe('<a href="/a">1</a><a href="/b">2</a>')
  })

  it('escapes text and drops comments', async () => {
    expect(await clean('<p>a < b &amp; c > d</p><!-- rahasia --><!DOCTYPE html>')).toBe('<p>a &lt; b &amp; c &gt; d</p>')
    expect(await clean('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(await clean('<img src="/api/media/a.jpg" alt="&quot; onerror=&quot;x">')).toBe('<img src="/api/media/a.jpg" alt="&quot; onerror=&quot;x" loading="lazy">')
  })

  it('returns sanitized content unchanged', async () => {
    const inputs = [
      '<h1>T</h1><p>a<p>b<ul><li>x<li>y</ul></div><a href="https://x.test/?a=1&amp;b=2">l</a><img src="/api/media/a.jpg" alt="&lt;x&gt;">',
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe><p>a < b</p>',
    ]
    for (const input of inputs) {
      const once = await clean(input)
      expect(await clean(once)).toBe(once)
    }
  })
})
