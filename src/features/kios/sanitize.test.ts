import { describe, expect, it } from 'vitest'
import { hasContent, sanitizeHtml as clean } from './sanitize'

// TC-03, and the cases of the donations branch's sanitizer this one was copied from.
const EXTERNAL = 'rel="noopener noreferrer nofollow ugc" target="_blank"'

describe('sanitizeHtml (TC-03)', () => {
  it('keeps headings, paragraphs, lists, links, images, and tables', async () => {
    const kept = '<h2>Judul</h2><p>Satu <strong>dua</strong> <em>tiga</em> <u>u</u> <s>s</s><br>baris</p><ul><li>a</li></ul><ol><li>b</li></ol><blockquote>kutip</blockquote><hr>'
    expect(await clean(kept)).toBe(kept)
    expect(await clean('<h1>a</h1><b>b</b><i>i</i><h6>h</h6>')).toBe('<h2>a</h2><strong>b</strong><em>i</em><h4>h</h4>')
    const table = '<table><thead><tr><th colspan="2">Paket</th></tr></thead><tbody><tr><td>A</td><td rowspan="1">Rp10.000</td></tr></tbody></table>'
    expect(await clean(table)).toBe(table)
    expect(await clean('<table><tr><td>a<td>b<tr><td>c</table>')).toBe('<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>')
    expect(await clean('<td colspan="999" onclick="x">a</td>')).toBe('<td>a</td>')
  })

  it('keeps allowed inline styles and drops the rest', async () => {
    expect(await clean('<p style="color: #e11d48; text-align:center; FONT-WEIGHT: bold">t</p>'))
      .toBe('<p style="color: #e11d48; text-align: center; font-weight: bold">t</p>')
    expect(await clean('<span style="background-color: rgb(255, 240, 200); font-size: 18px">t</span>'))
      .toBe('<span style="background-color: rgb(255, 240, 200); font-size: 18px">t</span>')
    for (const style of ['background-image: url(https://x.test/a.png)', 'color: expression(alert(1))', 'position: fixed', 'color: red\\;x', 'color: r\\65 d',
      'background-color: url(javascript:1)', 'color: re/**/d', 'width: calc(100vw)', 'colo&#x72;: java&#x73;cript:1'])
      expect(await clean(`<p style="${style}">t</p>`), style).toBe('<p>t</p>')
    expect(await clean('<p style="position:fixed; color: red !important">t</p>')).toBe('<p style="color: red">t</p>')
  })

  it('drops scripts, forms, and iframes with their content', async () => {
    expect(await clean('<p>a</p><script>alert(1)</script><style>p{}</style><p>b</p>')).toBe('<p>a</p><p>b</p>')
    expect(await clean('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ">x</iframe>ok')).toBe('ok')
    expect(await clean('<form action="https://x.test"><input name="a"><button>kirim</button>f</form>z')).toBe('z')
    expect(await clean('<textarea><p>in</textarea><title><img src=x onerror=1></title>ok')).toBe('ok')
    expect(await clean('<svg><a href="https://x.test">s</a><script>1</script></svg>after')).toBe('after')
    expect(await clean('<object data="x"></object><embed src="x"><link rel="stylesheet" href="x"><meta http-equiv="refresh">z')).toBe('z')
    expect(await clean('<script/>alert(1)</script>x')).toBe('x')
    expect(await clean('<p>keep</p><script>never closed')).toBe('<p>keep</p>')
  })

  it('removes event handlers and every attribute it does not know', async () => {
    expect(await clean('<p onclick="x()" class="c" id="i">t</p>')).toBe('<p>t</p>')
    expect(await clean('<img src="/media/a.jpg" onerror="alert(1)" alt="foto">')).toBe('<img src="/media/a.jpg" alt="foto" loading="lazy">')
    expect(await clean('<div onmouseover="x" style="color:red">t</div>')).toBe('<div style="color: red">t</div>')
  })

  it('accepts only http(s) links and site paths, decoding references first', async () => {
    expect(await clean('<a href="https://contoh.id/a?x=1&amp;y=2">t</a>')).toBe(`<a href="https://contoh.id/a?x=1&amp;y=2" ${EXTERNAL}>t</a>`)
    expect(await clean('<a href="/h/kelas">t</a>')).toBe('<a href="/h/kelas">t</a>')
    for (const href of ['javascript:alert(1)', 'java&#x73;cript:alert(1)', 'jav&#x09;ascript:alert(1)', ' javascript:alert(1)', 'JAVASCRIPT:alert(1)',
      'data:text/html,<script>1</script>', 'vbscript:x', '//evil.test/x', '/\\evil.test', 'https://user:pw@evil.test', 'jav\nascript:1'])
      expect(await clean(`<a href="${href}">t</a>`), href).toBe('t')
    expect(await clean('<img src="javascript:alert(1)">')).toBe('')
    expect(await clean('<img src="https://cdn.contoh.id/a.png" width="640" height="abc">')).toBe('<img src="https://cdn.contoh.id/a.png" alt="" loading="lazy" width="640">')
  })

  it('never lets content close or leave the page around it', async () => {
    expect(await clean('<p>satu</div></div></p>liar</span></section><p>dua')).toBe('<p>satu</p>liar<p>dua</p>')
    expect(await clean('<a href="https://x.test">tidak ditutup')).toBe(`<a href="https://x.test/" ${EXTERNAL}>tidak ditutup</a>`)
    expect(await clean('<ul><li>a<li>b</ul>')).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(await clean('<p>a<p>b')).toBe('<p>a</p><p>b</p>')
    expect(await clean('<a href="/a">1<a href="/b">2</a></a>')).toBe('<a href="/a">1</a><a href="/b">2</a>')
    expect(await clean('<table><tr><td>a')).toBe('<table><tr><td>a</td></tr></table>')
  })

  it('escapes text and drops comments', async () => {
    expect(await clean('<p>a < b &amp; c > d</p><!-- rahasia --><!DOCTYPE html>')).toBe('<p>a &lt; b &amp; c &gt; d</p>')
    expect(await clean('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(await clean('<img src="/media/a.jpg" alt="&quot; onerror=&quot;x">')).toBe('<img src="/media/a.jpg" alt="&quot; onerror=&quot;x" loading="lazy">')
  })

  it('returns sanitized content unchanged', async () => {
    const inputs = [
      '<h1 style="text-align:center">T</h1><p>a<p>b<ul><li>x<li>y</ul></div><a href="https://x.test/?a=1&amp;b=2">l</a><img src="/media/a.jpg" alt="&lt;x&gt;">',
      '<table style="border-collapse:collapse"><tr><td style="padding: 4px 8px">a<td>b</table><p style="color:rgb(1,2,3)">a < b</p>',
    ]
    for (const input of inputs) {
      const once = await clean(input)
      expect(await clean(once)).toBe(once)
    }
  })

  it('tells whether sanitized HTML shows something', () => {
    expect(hasContent('<p> </p><p>&nbsp;</p><br>')).toBe(false)
    expect(hasContent('<p>a</p>')).toBe(true)
    expect(hasContent('<img src="/media/a.jpg" alt="" loading="lazy">')).toBe(true)
  })
})
