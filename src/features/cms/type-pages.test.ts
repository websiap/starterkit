// The pages of a type made in the form (SPEC §7.6, step 9.4): standard list and detail pages that follow the fields
// until the advanced screens change them, a changed address that redirects, and turning the pages off.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Definition, Field } from '@/features/cms/content-types/contract'
import type { TypeInfo, TypePlan } from '@/features/cms/content-types/form'
import type { Entry } from '@/features/cms/entries/contract'
import type { SiteSettings } from '@/features/cms/site/contract'
import type { Binding, Template } from '@/features/cms/templates/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}

const produk: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', singular: 'produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'harga', type: 'integer', label: 'Harga', public: true, format: 'rupiah' },
    { name: 'tersedia', type: 'boolean', label: 'Tersedia', public: true },
    { name: 'catatan', type: 'text', label: 'Catatan gudang' },
  ],
}
const asal: Field = { name: 'asal', type: 'text', label: 'Asal', public: true }

type Pages = { address: string } | null | undefined
const preview = async (definition: Definition, schemaVersion: number, pages?: Pages) =>
  json<TypePlan>(await api('type-editor/preview', 'POST', { definition, schemaVersion, pages }))
async function save(definition: Definition, schemaVersion: number, pages?: Pages) {
  const plan = await preview(definition, schemaVersion, pages)
  expect(plan.blocked).toEqual([])
  await json(await api('type-editor', 'POST', { definition, schemaVersion, pages, token: plan.token }), schemaVersion ? 200 : 201)
  return plan
}
const lines = (plan: TypePlan) => plan.lines.map(line => line.text).join('\n')
const entry = async (type: string, slug: string, data: Record<string, unknown>) => {
  const created = await json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent: null, data }), 201)
  return json<Entry>(await api(`entries/${created.id}/publish`, 'POST', { expectedRevision: created.revision }))
}
const page = async (path: string) => {
  const response = await call(path)
  return { status: response.status, location: response.headers.get('location'), html: await response.text() }
}
const bindings = async () => (await json<Binding[]>(await api('bindings'))).map(binding => `${binding.pattern} ${binding.template}`)
const info = async (id: string) => json<TypeInfo>(await api(`type-editor/${id}`))
const toraja = { nama: 'Toraja', harga: 85000, tersedia: true, catatan: 'rak tiga' }

describe('a new type with pages', () => {
  it('gets a list and a page per entry that show the public fields', async () => {
    const plan = await save(produk, 0, { address: 'produk' })
    expect(lines(plan)).toContain('halaman daftar di /produk')
    expect(await bindings()).toEqual(expect.arrayContaining(['/produk produk-daftar', '/produk/:slug produk-detail']))
    await entry('produk', 'toraja', toraja)

    const list = await page('/produk')
    expect(list.html).toContain('href="/produk/toraja"')
    const detail = await page('/produk/toraja')
    expect(detail.html).toContain('<h1 class="cms-heading level-1">Toraja</h1>')
    expect(detail.html).toContain('Rp 85.000')
    expect(detail.html).toMatch(/cms-badge[^>]*>Tersedia</)
    expect(detail.html).toContain('href="/produk">← Semua produk</a>')
    expect(list.html + detail.html).not.toContain('rak tiga')
    expect((await info('produk')).pages).toEqual({ on: true, address: 'produk', editable: true, custom: false })
  })

  it('can be made without pages', async () => {
    await save(produk, 0, null)
    expect((await bindings()).join()).not.toContain('produk')
    expect((await info('produk')).pages).toMatchObject({ on: false, editable: true })
  })

  it('refuses an address that is taken or reserved', async () => {
    await entry('halaman', 'tentang', { judul: 'Tentang', isi: 'x' })
    for (const [address, message] of [['api', 'dipakai aplikasi'], ['posts', 'sudah dipakai'], ['kategori', 'sudah dipakai'], ['tentang', 'halaman “Tentang”'], ['Produk Kami', 'huruf kecil']]) {
      const body = await json<{ errors: { path: string; message: string }[] }>(await api('type-editor/preview', 'POST', { definition: produk, schemaVersion: 0, pages: { address } }), 400)
      expect(body.errors, address).toEqual([{ path: 'address', message: expect.stringContaining(message!) }])
    }
  })

  it('puts the pages of nested entries under their parents, beside the site’s own pages', async () => {
    await save({ ...produk, hierarchical: true }, 0, { address: 'produk' })
    expect(await bindings()).toEqual(expect.arrayContaining(['/produk/*path produk-detail', '/*path halaman-detail']))
    const parent = await entry('produk', 'kopi', { nama: 'Kopi' })
    const child = await json<Entry>(await api('types/produk/entries', 'POST', { slug: 'arabika', parent: parent.id, data: { nama: 'Arabika' } }), 201)
    await json(await api(`entries/${child.id}/publish`, 'POST', { expectedRevision: child.revision }))
    expect((await page('/produk/kopi/arabika')).status).toBe(200)
    await entry('halaman', 'tentang', { judul: 'Tentang', isi: 'x' })
    expect((await page('/tentang')).status).toBe(200)
  })
})

describe('the standard pages follow the fields', () => {
  it('remakes them when the type is saved, and leaves a changed one alone', async () => {
    await save(produk, 0, { address: 'produk' })
    await entry('produk', 'toraja', toraja)
    const grown: Definition = { ...produk, fields: [...produk.fields, asal] }
    await save(grown, 1, { address: 'produk' })
    const remade = await json<Entry>(await api('types/produk/entries', 'POST', { slug: 'gayo', parent: null, data: { nama: 'Gayo', asal: 'Aceh' } }), 201)
    await json(await api(`entries/${remade.id}/publish`, 'POST', { expectedRevision: remade.revision }))
    expect((await page('/produk/gayo')).html).toContain('Aceh')

    // The admin changes the detail page: from now on it is theirs.
    const template = await json<Template>(await api('templates/produk-detail'))
    const mine = { type: 'section', children: [{ type: 'heading', props: { level: 1 }, bind: { text: 'entry.nama' } }, { type: 'text', bind: { text: 'entry.harga' } }] }
    const saved = await json<Template>(await api('templates/produk-detail', 'PUT', { expectedRevision: template.revision, document: { formatVersion: 1, id: 'produk-detail', source: { type: 'produk', view: 'detail' }, layout: mine } }))
    await json(await api('templates/produk-detail/publish', 'POST', { expectedRevision: saved.revision }))
    expect((await info('produk')).pages).toMatchObject({ custom: true })

    const more: Definition = { ...grown, fields: [...grown.fields, { name: 'berat', type: 'text', label: 'Berat', public: true }] }
    expect(lines(await save(more, 2, { address: 'produk' }))).toContain('tidak ikut tampil')
    expect((await json<Template>(await api('templates/produk-detail'))).revision).toBe(saved.revision)
    // A field the changed page shows cannot go.
    const without: Definition = { ...more, fields: more.fields.filter(field => field.name !== 'harga') }
    expect((await preview(without, 3, { address: 'produk' })).blocked.join()).toContain('/produk/:slug')
  })

  it('drops a field that goes, or stops being public, from the pages it made', async () => {
    await save(produk, 0, { address: 'produk' })
    await entry('produk', 'toraja', toraja)
    const hidden: Definition = { ...produk, fields: produk.fields.map(field => field.name === 'harga' ? { ...field, public: false } : field) }
    await save(hidden, 1, { address: 'produk' })
    expect((await page('/produk/toraja')).html).not.toContain('85.000')
    const gone: Definition = { ...hidden, fields: hidden.fields.filter(field => field.name !== 'tersedia') }
    await save(gone, 2, { address: 'produk' })
    const detail = await page('/produk/toraja')
    expect([detail.status, detail.html.includes('Tersedia')]).toEqual([200, false])
  })

  it('adds new fields of a built-in type below what it shipped with', async () => {
    const artikel = (await info('artikel')).definition
    const grown: Definition = { ...artikel, fields: [...artikel.fields, { name: 'penulis', type: 'text', label: 'Penulis', public: true }] }
    await save(grown, 1)
    await entry('artikel', 'halo', { judul: 'Halo', isi: 'Isi tulisan', penulis: 'Sari' })
    const detail = await page('/posts/halo')
    expect(detail.html).toContain('Isi tulisan')
    expect(detail.html.indexOf('Sari')).toBeGreaterThan(detail.html.indexOf('Isi tulisan'))
  })
})

describe('“← Semua catatan”', () => {
  it('goes to the article list on the shipped page, also when the home page is a page', async () => {
    await entry('artikel', 'halo', { judul: 'Halo', isi: 'x' })
    expect((await page('/posts/halo')).html).toContain('href="/">← Semua catatan</a>')
    const about = await entry('halaman', 'tentang', { judul: 'Tentang', isi: 'x' })
    await json(await api('site/home', 'PUT', { home: { kind: 'page', id: about.id } }))
    expect((await page('/posts/halo')).html).toContain('href="/posts">← Semua catatan</a>')
    expect((await json<Template>(await api('templates/artikel-detail'))).revision).toBe(1)
  })
})

describe('a changed address', () => {
  it('redirects the list and every published entry, without chains', async () => {
    await save(produk, 0, { address: 'produk' })
    await entry('produk', 'toraja', toraja)
    expect(lines(await save(produk, 1, { address: 'barang' }))).toContain('dari /produk ke /barang')
    for (const [from, to] of [['/produk', '/barang'], ['/produk/toraja', '/barang/toraja']]) {
      expect(await page(from!)).toMatchObject({ status: 301, location: to })
    }
    expect((await page('/barang/toraja')).status).toBe(200)
    await save(produk, 1, { address: 'toko' })
    expect(await page('/produk')).toMatchObject({ status: 301, location: '/toko' })
    expect(await page('/produk/toraja')).toMatchObject({ status: 301, location: '/toko/toraja' })
    // Going back: the old address answers again, and redirects nowhere.
    await save(produk, 1, { address: 'produk' })
    expect((await page('/produk/toraja')).status).toBe(200)
    expect(await page('/toko/toraja')).toMatchObject({ status: 301, location: '/produk/toraja' })
  })
})

describe('the summary', () => {
  const send = (body: unknown) => api('type-editor', 'POST', body)

  it('is only good for the pages it was made for', async () => {
    const shown = await preview(produk, 0, null)
    expect((await send({ definition: produk, schemaVersion: 0, pages: { address: 'produk' }, token: shown.token })).status).toBe(409)
    expect((await api('types/produk')).status).toBe(404)
    await save(produk, 0, { address: 'produk' })

    const move = await preview(produk, 1, { address: 'barang' })
    for (const pages of [{ address: 'toko' }, null, undefined]) {
      expect((await send({ definition: produk, schemaVersion: 1, pages, token: move.token })).status, JSON.stringify(pages)).toBe(409)
    }
    expect(await bindings()).toEqual(expect.arrayContaining(['/produk produk-daftar']))
    await json(await send({ definition: produk, schemaVersion: 1, pages: { address: 'barang' }, token: move.token }))
    expect(await bindings()).toEqual(expect.arrayContaining(['/barang produk-daftar']))
  })
})

describe('old addresses after a move', () => {
  const rename = async (id: number, slug: string) => {
    const now = await json<Entry>(await api(`entries/${id}`))
    const saved = await json<Entry>(await api(`entries/${id}`, 'PUT', { expectedRevision: now.revision, slug, parent: now.draft.parent, data: now.draft.data }))
    await json(await api(`entries/${id}/publish`, 'POST', { expectedRevision: saved.revision }))
  }
  /** Each old address answers one redirect, straight to a live page. */
  const leads = async (pairs: [string, string][]) => {
    for (const [from, to] of pairs) {
      expect(await page(from), from).toMatchObject({ status: 301, location: to })
      expect((await page(to)).status, to).toBe(200)
    }
  }
  const renames = () => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
    state.storage.sql.exec<{ path: string }>('SELECT path FROM cms_redirects ORDER BY path').toArray().map(row => row.path))

  it('follow slug changes, a second move, and a move back, without a row per entry', async () => {
    await save(produk, 0, { address: 'produk' })
    const first = await entry('produk', 'toraja', toraja)
    const second = await entry('produk', 'gayo', { ...toraja, nama: 'Gayo' })
    await rename(second.id, 'aceh')

    await save(produk, 1, { address: 'barang' })
    await leads([['/produk/toraja', '/barang/toraja'], ['/produk/aceh', '/barang/aceh'], ['/produk/gayo', '/barang/aceh']])
    // Only the rename was written: the move is one row for the whole type.
    expect(await renames()).toEqual(['/produk/gayo'])

    await rename(first.id, 'sapan')
    await leads([['/produk/toraja', '/barang/sapan'], ['/barang/toraja', '/barang/sapan']])

    await save(produk, 1, { address: 'toko' })
    await leads([
      ['/produk', '/toko'], ['/barang', '/toko'], ['/produk/toraja', '/toko/sapan'], ['/barang/toraja', '/toko/sapan'],
      ['/barang/sapan', '/toko/sapan'], ['/produk/gayo', '/toko/aceh'], ['/produk/aceh', '/toko/aceh'],
    ])

    await save(produk, 1, { address: 'produk' })
    for (const path of ['/produk/sapan', '/produk/aceh']) expect((await page(path)).status).toBe(200)
    await leads([['/toko', '/produk'], ['/toko/sapan', '/produk/sapan'], ['/barang/toraja', '/produk/sapan'], ['/produk/toraja', '/produk/sapan']])

    // Another entry takes the freed slug: it answers under its own address, and under the older ones.
    await entry('produk', 'toraja', { ...toraja, nama: 'Toraja baru' })
    await save(produk, 1, { address: 'barang' })
    await leads([['/produk/toraja', '/barang/toraja'], ['/toko/toraja', '/barang/toraja'], ['/produk/sapan', '/barang/sapan']])
    for (const path of ['/produk/tidak-ada', '/toko/tidak-ada', '/lain/sapan']) expect((await page(path)).status, path).toBe(404)
  })

  it('follow the pages under another page, renamed after the move', async () => {
    const nested = { ...produk, hierarchical: true }
    await save(nested, 0, { address: 'produk' })
    const parent = await entry('produk', 'kopi', { ...toraja, nama: 'Kopi' })
    const child = await json<Entry>(await api('types/produk/entries', 'POST', { slug: 'toraja', parent: parent.id, data: toraja }), 201)
    await json(await api(`entries/${child.id}/publish`, 'POST', { expectedRevision: child.revision }))

    await save(nested, 1, { address: 'barang' })
    await leads([['/produk/kopi', '/barang/kopi'], ['/produk/kopi/toraja', '/barang/kopi/toraja']])
    await rename(parent.id, 'biji')
    await leads([['/produk/kopi/toraja', '/barang/biji/toraja'], ['/produk/kopi', '/barang/biji'], ['/barang/kopi/toraja', '/barang/biji/toraja']])
    await save(nested, 1, { address: 'toko' })
    await leads([['/produk/kopi/toraja', '/toko/biji/toraja'], ['/barang/kopi', '/toko/biji']])
    expect((await page('/produk/biji/tidak-ada')).status).toBe(404)
  })
})

describe('pages changed by somebody else', () => {
  it('are not saved over, though the definition did not change', async () => {
    await save(produk, 0, { address: 'produk' })
    await save(produk, 1, { address: 'barang' })
    const body = await json<{ error: string }>(await api('type-editor/preview', 'POST', { definition: produk, schemaVersion: 1, pages: { address: 'toko' }, pagesWere: 'true produk' }), 409)
    expect(body.error).toContain('diubah orang lain')
  })
})

describe('turning the pages off', () => {
  const menuWithProducts = async () => {
    const { menus } = await json<SiteSettings>(await api('site'))
    await json(await api('site/menus', 'PUT', { header: [...menus.header, { label: 'Produk', target: { kind: 'list', type: 'produk' } }], footer: [] }))
  }

  it('removes the routes, Ruang’s templates, and the menu link, and keeps the entries', async () => {
    await save(produk, 0, { address: 'produk' })
    await menuWithProducts()
    await entry('produk', 'toraja', toraja)
    const plan = await save(produk, 1, null)
    expect(lines(plan)).toContain('Tautan di menu')
    expect((await bindings()).join()).not.toContain('produk')
    expect((await api('templates/produk-detail')).status).toBe(404)
    expect((await page('/produk/toraja')).status).toBe(404)
    expect((await json<SiteSettings>(await api('site'))).menus.header.map(item => item.label)).not.toContain('Produk')
    expect((await json<{ total: number }>(await api('types/produk/entries'))).total).toBe(1)
    // And back on again.
    await save(produk, 1, { address: 'produk' })
    expect((await page('/produk/toraja')).status).toBe(200)
  })

  it('is refused while the home page shows the type', async () => {
    await save(produk, 0, { address: 'produk' })
    await json(await api('site/home', 'PUT', { home: { kind: 'list', type: 'produk' } }))
    expect((await preview(produk, 1, null)).blocked.join()).toContain('beranda')
    expect(await bindings()).toContain('/produk produk-daftar')
  })
})

describe('the page preview of the form', () => {
  it('draws the standard page from what is in the form, without hidden or private values', async () => {
    const hidden: Definition = { ...produk, fields: [...produk.fields, { name: 'promo', type: 'text', label: 'Promo', public: true, showIf: { field: 'tersedia', value: true } }] }
    const response = await call('/api/admin/type-editor/page', { method: 'POST', cookie: admin, body: { definition: hidden, view: 'detail', values: { nama: 'Contoh Toraja', harga: 99000, tersedia: false, promo: 'diskon rahasia', catatan: 'rak tiga' } } })
    expect(response.status, await response.clone().text()).toBe(200)
    const html = await response.text()
    expect(html).toContain('Contoh Toraja')
    expect(html).toContain('Rp 99.000')
    expect(html).not.toMatch(/diskon rahasia|rak tiga|<script/)
    expect((await bindings()).join()).not.toContain('produk')
  })
})
