import { env, exports } from 'cloudflare:workers'
import { env as testEnv, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateStorefront } from './cache'
import type { Block, Editor } from './contract'
import { breakLines, plainText, plainToHtml, typedHtml } from './description'
import { PRODUCT_MESSAGES, type Product } from './product'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

// Phase 13: formatted descriptions. TC-57 (sanitised, too long), TC-58 (plain text of version 1 and without tags shows
// as typed), TC-59 (plain meta description; images removed only when unused).
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(testEnv.DB.get(testEnv.DB.idFromName('main')), (_, state) => {
  const value = fn(state.storage.sql); invalidateStorefront(state.storage.sql); return value
})
let admin = ''
let home = 0
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
})

const body = (description: string) => ({ title: 'E-Book', description, priceType: 'fixed', price: 49000, files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }] })
const add = (description: string) => call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId: home, ...body(description) } })
async function product(description: string) {
  const r = await add(description)
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<{ product: Product; block: Block }>()
}
const read = async (id: number) => (await call(`/api/admin/kios/produk/${id}`, { cookie: admin })).json<Product & { blockId: number }>()
const save = async (id: number, description: string) => { const r = await call(`/api/admin/kios/produk/${id}`, { method: 'PUT', cookie: admin, body: body(description) }); expect(r.status).toBe(200); return r.json<Product>() }
const page = async (code: string) => { forgetStorefront(); return (await call(`/p/${code}`)).text() }
const shown = (html: string) => /<div class="k-text k-description">([^]*?)<\/div><\/div><\/article>/.exec(html)?.[1]
const meta = (html: string) => /<meta name="description" content="([^"]*)"/.exec(html)?.[1]
async function upload(byte: number) {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, byte, 0, 0, 0, 0])
  const form = new FormData(); form.append('file', new File([png], 'a.png', { type: 'image/png' }))
  const r = await exports.default.fetch(new Request(`${ORIGIN}/api/admin/kios/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: admin }, body: form }))
  expect(r.status, await r.clone().text()).toBeLessThan(300)
  return (await r.json<{ key: string }>()).key
}

describe('formatted descriptions', () => {
  it('keeps formatting and images, and drops what could run (TC-57)', async () => {
    const { product: p } = await product(`<h3>Isi</h3><p onclick="x()">Resep <strong>hemat</strong></p><ul><li>Sup</li></ul><img src="https://gambar.example.com/a.jpg" onerror="x()">
<script>alert(1)</script><iframe src="https://jahat.example"></iframe><form><input></form><a href="javascript:alert(2)">klik</a>`)
    const html = shown(await page(p.code))!
    for (const kept of ['<h3>Isi</h3>', '<strong>hemat</strong>', '<ul><li>Sup</li></ul>', '<img src="https://gambar.example.com/a.jpg"', 'klik']) expect(html).toContain(kept)
    for (const gone of ['onclick', 'onerror', 'script', 'iframe', 'form', 'input', 'javascript:', 'alert']) expect(html).not.toContain(gone)
  })

  it('refuses one that is too long, also only after escaping (TC-57)', async () => {
    for (const long of ['x'.repeat(100_001), '<'.repeat(30_000)]) {
      const r = await add(long)
      expect(r.status).toBe(422)
      expect((await r.json<{ error: string }>()).error).toBe(PRODUCT_MESSAGES.descriptionTooLong)
    }
    expect((await product('<p> </p>')).product.description).toBe('')
  })

  it('shows text typed without a tag as typed, and saving again changes nothing (TC-58)', async () => {
    const { product: p } = await product('Harga < 50rb & hemat\nTulis &amp; atau x<3\n\nSelesai')
    const html = '<p>Harga &lt; 50rb &amp; hemat<br>\nTulis &amp;amp; atau x&lt;3<br>\n<br>\nSelesai</p>'
    expect(p.description).toBe(html)
    expect(shown(await page(p.code))).toBe(html)
    expect((await save(p.id, p.description)).description).toBe(html)
    // One line with a special character stays stable too.
    const one = (await save(p.id, 'Budi & Sari')).description
    expect((await save(p.id, one)).description).toBe('<p>Budi &amp; Sari</p>')
  })

  it('never reads a description of version 1 as HTML, on the page, in the form, or duplicated (TC-58)', async () => {
    const { product: p } = await product('x')
    const old = 'Baris satu\nPakai tag <b>tebal</b> & <script>alert(1)</script>'
    await sqlOf((sql) => sql.exec('UPDATE kios_products SET description = ?, description_html = NULL WHERE id = ?', old, p.id))
    const html = '<p>Baris satu<br>\nPakai tag &lt;b&gt;tebal&lt;/b&gt; &amp; &lt;script&gt;alert(1)&lt;/script&gt;</p>'
    expect(shown(await page(p.code))).toBe(html)
    const { description, blockId } = await read(p.id)
    expect(description).toBe(html)
    const copy = await (await call(`/api/admin/kios/blok/${blockId}/aksi`, { method: 'POST', cookie: admin, body: { kind: 'duplicate' } })).json<{ productId: number }>()
    expect((await read(copy.productId)).description).toBe(html)
    await save(p.id, description)
    expect(shown(await page(p.code))).toBe(html)
  })

  it('keeps typed line breaks next to formatted text, and leaves tidy HTML alone', () => {
    expect(typedHtml('Satu <b>dua</b>\r\ntiga\n<ul>\n  <li>a</li>\n</ul>\nakhir')).toBe('Satu <b>dua</b><br>\ntiga\n<ul>\n<li>a</li>\n</ul>\nakhir')
    expect(breakLines('a<br>\nb')).toBe('a<br>\nb')
    expect(breakLines('<pre>a\nb</pre>')).toBe('<pre>a\nb</pre>')
    expect(plainToHtml('')).toBe('')
  })

  it('has a plain meta description (TC-59)', async () => {
    const { product: p } = await product('<h3>Isi "lengkap"</h3><p>Re<b>sep</b> &amp; menu &lt;5 menit</p>')
    expect(meta(await page(p.code))).toBe('Isi &quot;lengkap&quot; Resep &amp; menu &lt;5 menit')
    expect(plainText('a<br>b&#x41;&#0;&unknown;')).toBe('a bA &unknown;')
  })

  it('removes an uploaded image only when no description or text block shows it (TC-59)', async () => {
    const [a, b] = [await upload(1), await upload(2)]
    const img = (key: string) => `<img src="/media/${key}" alt="">`
    const { product: p } = await product(`<p>Lihat</p>${img(a)}${img(b)}`)
    const text = await call('/api/admin/kios/blok', { method: 'POST', cookie: admin, body: { pageId: home, type: 'text', data: { html: img(b) } } })
    expect(text.status, await text.clone().text()).toBe(201)
    await save(p.id, 'Tanpa gambar')
    await vi.waitFor(async () => expect(await env.FILES.head(a)).toBeNull())
    expect(await env.FILES.head(b)).not.toBeNull()
    expect((await call(`/api/admin/kios/blok/${(await text.json<Block>()).id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    await vi.waitFor(async () => expect(await env.FILES.head(b)).toBeNull())
  })
})
