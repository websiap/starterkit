// Templates: the layout contract, revisions, route bindings, public rendering, preview, and the product catalog
// example (Steps 2.1 to 2.3).
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DryRun } from '@/features/cms/content-types/contract'
import type { Entry } from '@/features/cms/entries/contract'
import type { Template, TemplateError } from '@/features/cms/templates/contract'
import { renderMarkdown } from '@/features/cms/templates/render'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { PNG, uploadFile } from './media/testing'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
async function activate(definition: Record<string, unknown>) {
  const { dryRun } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', definition))
  return api('types', 'POST', { definition, expectedSchemaVersion: dryRun.baseVersion })
}
const produk = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'harga', type: 'integer', label: 'Harga', public: true },
    { name: 'foto', type: 'image', label: 'Foto', public: true },
    { name: 'deskripsi', type: 'markdown', label: 'Deskripsi', public: true },
    { name: 'stok', type: 'integer', label: 'Stok gudang' },
  ],
}
const detailLayout = (columns = 2) => ({
  type: 'section', props: { width: 'lg' }, children: [{ type: 'grid', props: { columns, gap: 'lg' }, children: [
    { type: 'image', bind: { image: 'entry.foto' }, props: { ratio: '4:3', rounded: true } },
    { type: 'stack', children: [
      { type: 'heading', props: { level: 1 }, bind: { text: 'entry.nama' } },
      { type: 'text', props: { format: 'rupiah', size: 'lg' }, bind: { text: 'entry.harga' }, when: 'entry.harga' },
      { type: 'markdown', bind: { source: 'entry.deskripsi' } },
    ] },
  ] }],
})
const listLayout = {
  type: 'section', props: { width: 'lg' }, children: [
    { type: 'heading', props: { level: 1, text: 'Katalog' } },
    { type: 'list', props: { limit: 12, columns: 3, order: 'title' }, bind: { items: 'items' }, children: [
      { type: 'link', bind: { href: 'item.url' }, children: [{ type: 'heading', props: { level: 3 }, bind: { text: 'item.nama' } }] },
      { type: 'text', props: { format: 'rupiah' }, bind: { text: 'item.harga' } },
    ] },
  ],
}
const doc = (id: string, view: 'list' | 'detail', layout: unknown) => ({ formatVersion: 1, id, source: { type: 'produk', view }, layout })

async function template(id: string, view: 'list' | 'detail', layout: unknown) {
  const created = await json<Template>(await api('templates', 'POST', doc(id, view, layout)), 201)
  return json<Template>(await api(`templates/${id}/publish`, 'POST', { expectedRevision: created.revision }))
}
async function entry(data: Record<string, unknown>, slug: string, publish = true) {
  const created = await json<Entry>(await api('types/produk/entries', 'POST', { slug, parent: null, data }), 201)
  return publish ? json<Entry>(await api(`entries/${created.id}/publish`, 'POST', { expectedRevision: created.revision })) : created
}

describe('layout contract', () => {
  beforeEach(async () => { await activate(produk) })
  const errorsOf = async (layout: unknown, view: 'list' | 'detail' = 'detail') =>
    (await json<{ errors: TemplateError[] }>(await api('templates', 'POST', doc('uji', view, layout)), 400)).errors

  it('accepts only catalog nodes, props, and bindings to public fields of a matching kind', async () => {
    expect(await errorsOf({ type: 'script', props: {} })).toMatchObject([{ path: 'layout.type' }])
    expect(await errorsOf({ type: 'section', html: '<b>x</b>' })).toMatchObject([{ path: 'layout.html', message: expect.stringContaining('HTML') }])
    expect(await errorsOf({ type: 'section', props: { style: 'color:red' } })).toMatchObject([{ path: 'layout.props.style' }])
    expect(await errorsOf({ type: 'heading', bind: { text: 'entry.stok' } })).toMatchObject([{ message: expect.stringContaining('privat') }])
    expect(await errorsOf({ type: 'heading', bind: { text: 'entry.tidak_ada' } })).toMatchObject([{ path: 'layout.bind.text' }])
    expect(await errorsOf({ type: 'image', bind: { image: 'entry.nama' } })).toMatchObject([{ message: expect.stringContaining('butuh image') }])
    expect(await errorsOf({ type: 'heading', bind: { text: 'item.nama' } })).toMatchObject([{ message: expect.stringContaining('di dalam list') }])
    expect(await errorsOf({ type: 'heading', bind: { text: '{{ entry.nama }}' } })).toHaveLength(1)
    expect(await errorsOf({ type: 'heading', bind: { text: { expr: 'x' } } })).toMatchObject([{ message: expect.stringContaining('Ekspresi') }])
    expect(await errorsOf({ type: 'button', props: { text: 'X', href: 'javascript:alert(1)' } })).toMatchObject([{ path: 'layout.props.href' }])
    expect(await errorsOf({ type: 'button', props: { text: 'X', href: '//evil.example' } })).toHaveLength(1)
    expect(await errorsOf({ type: 'list', props: { limit: 49 }, bind: { items: 'items' } }, 'list')).toMatchObject([{ path: 'layout.props.limit' }])
    expect(await errorsOf({ type: 'list', bind: { items: 'items' }, children: [{ type: 'text', bind: { text: 'item.stok' } }] }, 'list')).toHaveLength(1)
    expect(await errorsOf({ type: 'section', children: Array.from({ length: 201 }, () => ({ type: 'text', props: { text: 'x' } })) })).toMatchObject([{ message: expect.stringContaining('200 node') }])
    let deep: Record<string, unknown> = { type: 'text', props: { text: 'x' } }
    for (let i = 0; i < 8; i++) deep = { type: 'stack', children: [deep] }
    expect(await errorsOf(deep)).toMatchObject([{ message: expect.stringContaining('Kedalaman') }])
    expect((await api('templates', 'POST', doc('uji', 'detail', detailLayout()))).status).toBe(201)
  })

  it('renders Markdown without raw HTML or unsafe links', () => {
    const html = renderMarkdown('**tebal** <script>alert(1)</script> [x](javascript:alert(1)) [y](/produk) ![i](https://evil.example/a.png)')
    expect(html).toContain('<strong>tebal</strong>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('href="javascript')
    expect(html).toContain('href="/produk"')
    expect(html).not.toContain('<img')
  })
})

describe('bindings and public pages', () => {
  beforeEach(async () => { await activate(produk) })

  it('serves a catalog and detail pages from published data only', async () => {
    const photo = await json<{ id: number }>(await uploadFile(admin, PNG), 201)
    await template('produk-daftar', 'list', listLayout)
    await template('produk-detail', 'detail', detailLayout())
    expect(await json(await api('bindings', 'POST', { pattern: '/produk', template: 'produk-daftar' }), 201)).toMatchObject({ pattern: '/produk', view: 'list' })
    await json(await api('bindings', 'POST', { pattern: '/produk/:slug', template: 'produk-detail' }), 201)

    await entry({ nama: 'Toraja', harga: 92000, stok: 7, deskripsi: 'Body **tebal**. <img src=x onerror=alert(1)>', foto: photo.id }, 'toraja')
    await entry({ nama: 'Gayo', harga: 85000 }, 'gayo')
    await entry({ nama: 'Rahasia', harga: 1 }, 'rahasia', false)

    const list = await (await call('/produk')).text()
    expect(list).toContain('Katalog')
    expect(list.indexOf('Gayo')).toBeLessThan(list.indexOf('Toraja'))
    expect(list).toContain('href="/produk/toraja"')
    expect(list).toContain('Rp 92.000')
    expect(list).not.toContain('Rahasia')

    const detail = await (await call('/produk/toraja')).text()
    expect(detail).toContain('<h1 class="cms-heading level-1">Toraja</h1>')
    expect(detail).toContain('<strong>tebal</strong>')
    expect(detail).not.toContain('<img src=x')
    expect(detail).toContain(`src="/media/${photo.id}"`)
    expect(detail).not.toContain('Stok')
    expect(detail).not.toMatch(/>7</)
    expect((await call('/produk/rahasia')).status).toBe(404)
    expect((await call('/produk/tidak-ada')).status).toBe(404)
    // A missing optional field: the price node has `when`, the image falls back to a placeholder.
    const gayo = await (await call('/produk/gayo')).text()
    expect(gayo).toContain('Tanpa gambar')
  })

  it('refuses bindings that a file route shadows, that overlap, or that do not fit the template', async () => {
    await template('produk-daftar', 'list', listLayout)
    await template('produk-detail', 'detail', detailLayout())
    const created = await json<Template>(await api('templates', 'POST', doc('draf-saja', 'list', listLayout)), 201)
    expect(created.status).toBe('draft')
    const refuse = async (pattern: string, template: string, message: RegExp) =>
      expect((await json<{ error: string }>(await api('bindings', 'POST', { pattern, template }), 409)).error).toMatch(message)

    await refuse('/notes/:slug', 'produk-detail', /dilayani route \/notes/)
    await refuse('/admin/produk', 'produk-daftar', /dilayani route \/admin/)
    // The built-in bindings hold / and /posts/:slug.
    await refuse('/', 'produk-daftar', /Bertabrakan dengan binding \/ → artikel-daftar/)
    await refuse('/posts/:slug', 'produk-detail', /Bertabrakan/)
    await refuse('/produk', 'draf-saja', /harus sudah terbit/)
    await refuse('/produk/:slug', 'produk-daftar', /path tetap/)
    await refuse('/produk', 'produk-detail', /butuh :slug/)
    await refuse('/produk/*path', 'produk-detail', /berjenjang/)
    await refuse('/Produk', 'produk-daftar', /Pola harus/)
    await json(await api('bindings', 'POST', { pattern: '/katalog/:slug', template: 'produk-detail' }), 201)
    await refuse('/katalog/:slug', 'produk-detail', /Bertabrakan/)
  })
})

describe('routes that would cover a page', () => {
  beforeEach(async () => {
    await activate(produk)
    await template('produk-daftar', 'list', listLayout)
    await template('produk-detail', 'detail', detailLayout())
  })

  const page = async (slug: string, judul: string, options: { parent?: number; publish?: boolean } = {}) => {
    const created = await json<Entry>(await api('types/halaman/entries', 'POST', { slug, parent: options.parent ?? null, data: { judul, isi: 'Isi halaman' } }), 201)
    return options.publish === false ? created : json<Entry>(await api(`entries/${created.id}/publish`, 'POST', { expectedRevision: created.revision }))
  }
  const bind = (pattern: string, template = pattern.includes(':') || pattern.includes('*') ? 'produk-detail' : 'produk-daftar') =>
    api('bindings', 'POST', { pattern, template })
  const refused = async (pattern: string, title: string, template?: string) => {
    expect(await json(await bind(pattern, template), 409), pattern).toEqual({ error: `Alamat ini sudah dipakai halaman “${title}”. Pilih alamat lain.` })
  }
  const unbindPages = async () => {
    const all = await json<{ id: number; pattern: string }[]>(await api('bindings'))
    await json(await api(`bindings/${all.find(binding => binding.pattern === '/*path')!.id}`, 'DELETE'))
  }

  it('refuses a route whose first segment is the slug of a root page, draft or published', async () => {
    const about = await page('tentang', 'Tentang Kami')
    await page('kontak', 'Kontak', { publish: false })
    await page('tim', 'Tim', { parent: about.id })
    // The published page still answers /profil after its draft moved to /riwayat: both are taken.
    const profile = await page('profil', 'Profil')
    await json(await api(`entries/${profile.id}`, 'PUT', { expectedRevision: profile.revision, slug: 'riwayat', parent: null, data: { judul: 'Riwayat', isi: 'x' } }))

    await refused('/tentang', 'Tentang Kami')
    await refused('/tentang/:slug', 'Tentang Kami')
    await refused('/tentang/daftar', 'Tentang Kami')
    await refused('/kontak', 'Kontak')
    await refused('/profil', 'Profil')
    await refused('/riwayat', 'Riwayat')
    expect(await (await call('/tentang')).text()).toContain('Tentang Kami')
    // A page below another does not take a root address.
    await json(await bind('/tim'), 201)
  })

  it('refuses the page route while another route would cover a page', async () => {
    await unbindPages()
    await json(await bind('/katalog'), 201)
    const covered = await page('katalog', 'Katalog Lama', { publish: false })
    await refused('/*path', 'Katalog Lama', 'halaman-detail')
    await json(await api(`entries/${covered.id}?expectedRevision=${covered.revision}`, 'DELETE'))
    await json(await bind('/*path', 'halaman-detail'), 201)
  })

  const ROOT_SLUG = { error: 'Route /:slug di akar situs bentrok dengan alamat halaman. Pakai awalan, misalnya /produk/:slug.' }

  it('refuses a root /:slug beside /*path in both directions, also when no address collides', async () => {
    // The built-in `/*path` is bound.
    expect(await json(await bind('/:slug'), 409)).toEqual(ROOT_SLUG)
    await json(await bind('/produk/:slug'), 201)

    await unbindPages()
    await json(await bind('/:slug'), 201)
    expect(await json(await bind('/*path', 'halaman-detail'), 409)).toEqual(ROOT_SLUG)
  })

  it('leaves a route made before this rule answering', async () => {
    await page('tentang', 'Tentang Kami')
    await page('kontak', 'Kontak')
    await entry({ nama: 'Kopi' }, 'kopi')
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      state.storage.sql.exec(`INSERT INTO cms_bindings (pattern, template_id, created_at) VALUES
        ('/tentang', 'produk-daftar', '2026-01-01T00:00:00.000Z'), ('/:slug', 'produk-detail', '2026-01-01T00:00:00.000Z')`))
    expect(await (await call('/tentang')).text()).toContain('Katalog')
    expect(await (await call('/kopi')).text()).toContain('Kopi')
    // A path no product has goes on to the page of that address.
    expect(await (await call('/kontak')).text()).toContain('Isi halaman')
    await json(await bind('/katalog'), 201)
  })
})

describe('template revisions and preview', () => {
  beforeEach(async () => { await activate(produk) })

  it('restyles without touching the schema or entries, previews drafts for admins only, and restores', async () => {
    const live = await template('produk-detail', 'detail', detailLayout(2))
    await json(await api('bindings', 'POST', { pattern: '/produk/:slug', template: 'produk-detail' }), 201)
    const kopi = await entry({ nama: 'Kopi', harga: 5000 }, 'kopi')
    const draftEntry = await json<Entry>(await api(`entries/${kopi.id}`, 'PUT', { expectedRevision: kopi.revision, slug: 'kopi', parent: null, data: { nama: 'Kopi draf', harga: 6000 } }))

    // A new draft layout: the public page keeps the published one.
    const draft = await json<Template>(await api('templates/produk-detail', 'PUT', { expectedRevision: live.revision, document: doc('produk-detail', 'detail', detailLayout(3)) }))
    expect(await (await call('/produk/kopi')).text()).toContain('cms-grid cols-2')

    // Preview: the draft layout with draft entry values, for admins only.
    expect((await call(`/api/admin/templates/produk-detail/preview?entry=${kopi.id}`)).status).toBe(401)
    const preview = await call(`/api/admin/templates/produk-detail/preview?entry=${kopi.id}`, { cookie: admin })
    expect(preview.headers.get('Cache-Control')).toBe('no-store')
    const previewHtml = await preview.text()
    expect(previewHtml).toContain('cms-grid cols-3')
    expect(previewHtml).toContain('Kopi draf')
    expect(previewHtml).toContain('Pratinjau draf')
    expect(await (await call('/produk/kopi?preview=1')).text()).not.toContain('Kopi draf')

    // Stale saves are refused; publishing restyles the live page; restoring brings the old layout back as a draft.
    expect((await api('templates/produk-detail', 'PUT', { expectedRevision: live.revision, document: doc('produk-detail', 'detail', detailLayout(1)) })).status).toBe(409)
    const published = await json<Template>(await api('templates/produk-detail/publish', 'POST', { expectedRevision: draft.revision }))
    expect(await (await call('/produk/kopi')).text()).toContain('cms-grid cols-3')
    const restored = await json<Template>(await api('templates/produk-detail/restore', 'POST', { expectedRevision: published.revision, revision: 1 }))
    expect(restored).toMatchObject({ status: 'changed', revision: 3, publishedRevision: 2, draft: { action: 'restore' } })
    await json(await api('templates/produk-detail/publish', 'POST', { expectedRevision: restored.revision }))
    expect(await (await call('/produk/kopi')).text()).toContain('cms-grid cols-2')
    expect((await json<Entry>(await api(`entries/${kopi.id}`))).revision).toBe(draftEntry.revision)
    expect((await json<{ schemaVersion: number }>(await api('types/produk'))).schemaVersion).toBe(1)
  })

  it('keeps the last good published revision when the schema would break it', async () => {
    await template('produk-detail', 'detail', detailLayout())
    const next = { ...produk, fields: produk.fields.map(field => field.name === 'harga' ? { ...field, public: false } : field) }
    const { dryRun } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', next))
    expect(dryRun.conflicts).toMatchObject([{ templates: ['produk-detail'], message: expect.stringContaining('privat') }])
    expect((await api('types', 'POST', { definition: next, expectedSchemaVersion: 1 })).status).toBe(409)
    expect((await api('templates/produk-detail/restore', 'POST', { expectedRevision: 1, revision: 99 })).status).toBe(404)
  })
})
