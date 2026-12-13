import { exports } from 'cloudflare:workers'
import { describe, expect, it, beforeEach } from 'vitest'
import { renderPage } from './markdown'
import { PAGE_SAMPLES, pageImages, parsePage, type PageSummary, type StaticPage } from './page'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const API = '/api/admin/shopkit/pages'
const KEY = `m-${'a'.repeat(32)}.webp`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('halaman tambahan', () => {
  it('renders store links and uploaded images only, and no HTML', () => {
    expect(renderPage('[Produk](/produk)')).toContain('<a href="/produk">Produk</a>')
    expect(renderPage('[Luar](https://example.com)')).toContain('target="_blank"')
    expect(renderPage('[x](javascript:alert(1))')).not.toContain('href')
    expect(renderPage('[x](//jahat.example)')).not.toContain('href')
    expect(renderPage(`![Toko "kami"](/media/${KEY})`)).toContain(`<img src="/media/${KEY}" alt="Toko &quot;kami&quot;" loading="lazy">`)
    expect(renderPage('![pelacak](https://example.com/x.png)')).not.toContain('<img')
    expect(renderPage('<script>alert(1)</script>')).not.toContain('<script')
    expect(pageImages(`![a](/media/${KEY}) ![b](/media/${KEY}) /media/m-123.webp`)).toEqual([KEY])
  })

  it('checks the form; every sample passes it', () => {
    expect(parsePage({ title: ' ', slug: 'Salah Slug', body: '', visibility: 'public' })).toMatchObject({ errors: { title: expect.any(String), slug: expect.any(String), body: expect.any(String) } })
    expect(parsePage({ title: 'A', slug: '', body: 'x', visibility: 'semua' })).toBeNull()
    for (const sample of PAGE_SAMPLES) expect(parsePage({ ...sample, slug: '', visibility: 'public' })).toHaveProperty('value')
  })

  describe('in the store', () => {
    let cookie = ''
    beforeEach(async () => { cookie = (await bootstrapAdmin()).cookie })
    const save = (body: Record<string, unknown>, id?: number) => call(id ? `${API}/${id}` : API, { method: id ? 'PUT' : 'POST', cookie, body: { slug: '', visibility: 'public', body: 'Isi.', ...body } })
    const html = async (path: string) => (await call(path)).text()

    it('links public pages in the footer in order; link pages open unlisted and hidden ones are missing', async () => {
      const about = await (await save({ title: 'Tentang Kami', body: '## Halo\n\nKami **toko** kaos.' })).json<StaticPage>()
      const order = await (await save({ title: 'Cara Order' })).json<StaticPage>()
      await save({ title: 'Khusus Agen', visibility: 'link' })
      await save({ title: 'Rahasia', visibility: 'hidden' })
      expect(about.slug).toBe('tentang-kami')
      expect((await save({ title: 'Lain', slug: 'tentang-kami' })).status).toBe(422)

      const page = await html('/halaman/tentang-kami')
      expect(page).toContain('<strong>toko</strong>')
      expect(page).toContain('content="Halo Kami toko kaos."')
      expect(page).not.toContain('noindex')
      expect(await html('/halaman/khusus-agen')).toContain('noindex')
      expect((await call('/halaman/rahasia')).status).toBe(404)

      const links = async () => [...(await html('/produk')).matchAll(/href="\/halaman\/([\w-]+)"/g)].map((m) => m[1])
      expect(await links()).toEqual(['tentang-kami', 'cara-order'])
      const sorted = await (await call(`${API}/order`, { method: 'POST', cookie, body: { ids: [order.id, about.id] } })).json<PageSummary[]>()
      expect(sorted.slice(0, 2).map((p) => p.id)).toEqual([order.id, about.id])
      expect(await links()).toEqual(['cara-order', 'tentang-kami'])

      expect((await call(`${API}/${about.id}`, { method: 'DELETE', cookie })).status).toBe(200)
      expect((await call('/halaman/tentang-kami')).status).toBe(404)
      expect((await save({ title: 'X' }, about.id)).status).toBe(404)
      expect((await call(API)).status).toBe(401)
    })

    it('deletes an image when the last page showing it drops it', async () => {
      const form = new FormData()
      form.append('file', new File([PNG], 'a.png', { type: 'image/png' }))
      const { key: uploaded } = await (await exports.default.fetch(new Request(`${ORIGIN}/api/admin/shopkit/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))).json<{ key: string }>()
      const body = `![Toko](/media/${uploaded})`
      const first = await (await save({ title: 'Satu', body })).json<StaticPage>()
      const second = await (await save({ title: 'Dua', body })).json<StaticPage>()
      await save({ title: 'Satu', body: 'Tanpa gambar.' }, first.id)
      expect((await call(`/media/${uploaded}`)).status).toBe(200)
      await call(`${API}/${second.id}`, { method: 'DELETE', cookie })
      expect((await call(`/media/${uploaded}`)).status).toBe(404)
    })
  })
})
