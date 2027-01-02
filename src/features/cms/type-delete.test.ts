// Deleting (SPEC §7.6, step 9.5): a type goes with its pages, migrations, and history in one write, or not at all with
// every reason named. In advanced mode, an unused template and a migration draft that never ran can go too.
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Definition } from '@/features/cms/content-types/contract'
import type { TypeInfo, TypePlan } from '@/features/cms/content-types/form'
import type { Entry } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import type { SiteSettings } from '@/features/cms/site/contract'
import type { Template } from '@/features/cms/templates/contract'
import { PNG, uploadFile } from '@/features/cms/media/testing'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}

const produk: Definition = { formatVersion: 1, id: 'produk', label: 'Produk', singular: 'produk', titleField: 'nama', fields: [{ name: 'nama', type: 'text', label: 'Nama', required: true, public: true }] }
async function save(definition: Definition, schemaVersion: number, pages?: { address: string }) {
  const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', { definition, schemaVersion, pages }))
  return json(await api('type-editor', 'POST', { definition, schemaVersion, pages, token: plan.token }), schemaVersion ? 200 : 201)
}
const info = async (id: string) => json<TypeInfo>(await api(`type-editor/${id}`))
const remove = (id: string) => api(`type-editor/${id}`, 'DELETE')
const reasons = async (id: string) => (await json<{ reasons: string[] }>(await remove(id), 409)).reasons

describe('deleting a content type', () => {
  it('takes its routes, templates, migrations, and history with it, and no media file', async () => {
    await save(produk, 0, { address: 'produk' })
    const grown: Definition = { ...produk, fields: [...produk.fields, { name: 'kode', type: 'text', label: 'Kode', required: true, default: 'A' }] }
    await save(grown, 1)
    const media = await json<MediaItem>(await uploadFile(admin, PNG), 201)
    expect((await info('produk')).deletion).toEqual({ blocked: [], removes: ['Halaman daftar di /produk dan halaman tiap produk.'] })

    await json(await remove('produk'))
    expect((await api('types/produk')).status).toBe(404)
    expect((await api('templates/produk-detail')).status).toBe(404)
    expect((await call('/produk')).status).toBe(404)
    expect(await (await api('migrations')).json()).toEqual([])
    expect((await api(`media/${media.id}`)).status).toBe(200)
    expect((await env.MEDIA.list()).objects.length).toBeGreaterThan(0)
    // The name is free again.
    await save(produk, 0, { address: 'produk' })
  })

  it('is refused for a built-in type', async () => {
    expect(await reasons('artikel')).toEqual(['Jenis bawaan tidak bisa dihapus.'])
    expect((await api('types/artikel')).status).toBe(200)
  })

  it('names every reason, and changes nothing', async () => {
    await save(produk, 0, { address: 'produk' })
    const created = await json<Entry>(await api('types/produk/entries', 'POST', { slug: 'kopi', parent: null, data: { nama: 'Kopi' } }), 201)
    const { menus } = await json<SiteSettings>(await api('site'))
    await json(await api('site/menus', 'PUT', { header: [...menus.header, { label: 'Produk', target: { kind: 'list', type: 'produk' } }], footer: [] }))
    await json(await api('site/home', 'PUT', { home: { kind: 'list', type: 'produk' } }))
    await save({ ...produk, id: 'paket', label: 'Paket', singular: 'paket', fields: [...produk.fields, { name: 'isi', type: 'relation', label: 'Isi paket', target: 'produk', onDelete: 'restrict' }] }, 0)
    const template = await json<Template>(await api('templates/produk-detail'))
    const saved = await json<Template>(await api('templates/produk-detail', 'PUT', { expectedRevision: template.revision, document: { formatVersion: 1, id: 'produk-detail', source: { type: 'produk', view: 'detail' }, layout: { type: 'section' } } }))
    await json(await api('templates/produk-detail/publish', 'POST', { expectedRevision: saved.revision }))

    const said = await reasons('produk')
    expect(said).toHaveLength(5)
    expect(said.join(' ')).toMatch(/1 produk.*[Mm]enu.*beranda.*“Paket”.*\/produk\/:slug/)
    expect((await info('produk')).deletion.blocked).toEqual(said)
    expect((await api(`entries/${created.id}`)).status).toBe(200)
    expect((await call('/produk')).status).toBe(200)
  })

  it('is refused while another type’s page lists its entries', async () => {
    await save({ ...produk, fields: [...produk.fields, { name: 'kategori', type: 'relation', label: 'Kategori', target: 'kategori', onDelete: 'restrict', public: true }] }, 0)
    const template = await json<Template>(await api('templates/kategori-detail'))
    const layout = { type: 'section', children: [{ type: 'list', bind: { items: 'related.produk.kategori' }, children: [{ type: 'text', bind: { text: 'item.nama' } }] }] }
    await json(await api('templates/kategori-detail', 'PUT', { expectedRevision: template.revision, document: { formatVersion: 1, id: 'kategori-detail', source: { type: 'kategori', view: 'detail' }, layout } }))
    expect((await reasons('produk')).join()).toContain('/kategori/:slug')
  })
})

describe('designs no address shows', () => {
  it('are named before the type goes', async () => {
    await save(produk, 0)
    await json(await api('templates', 'POST', { formatVersion: 1, id: 'cadangan', source: { type: 'produk', view: 'detail' }, layout: { type: 'section' } }), 201)
    expect((await info('produk')).deletion.removes.join()).toContain('cadangan')
    await json(await remove('produk'))
    expect((await api('templates/cadangan')).status).toBe(404)
  })
})

describe('in advanced mode', () => {
  it('deletes a template only when no route and no home page uses it', async () => {
    await save(produk, 0, { address: 'produk' })
    const bound = await json<{ error: string }>(await api('templates/produk-daftar', 'DELETE'), 409)
    expect(bound.error).toContain('/produk')
    const spare = await json<Template>(await api('templates', 'POST', { formatVersion: 1, id: 'cadangan', source: { type: 'produk', view: 'detail' }, layout: { type: 'section' } }), 201)
    expect(spare.id).toBe('cadangan')
    await json(await api('templates/cadangan', 'DELETE'))
    expect((await api('templates/cadangan')).status).toBe(404)
    expect((await api('templates/cadangan', 'DELETE')).status).toBe(404)
  })

  it('deletes a migration draft, not one that ran', async () => {
    await save(produk, 0)
    const document = { formatVersion: 1, type: 'produk', baseSchemaVersion: 1, definition: produk, operations: [] }
    const draft = await json<{ id: number }>(await api('migrations', 'POST', document), 201)
    await json(await api(`migrations/${draft.id}`, 'DELETE'))
    expect((await api(`migrations/${draft.id}`)).status).toBe(404)
    // An entry that needs the new value makes the next change a migration that runs.
    await json(await api('types/produk/entries', 'POST', { slug: 'kopi', parent: null, data: { nama: 'Kopi' } }), 201)
    await save({ ...produk, fields: [...produk.fields, { name: 'kode', type: 'text', label: 'Kode', required: true, default: 'A' }] }, 1)
    const [ran] = await json<{ id: number }[]>(await api('migrations'))
    expect((await api(`migrations/${ran!.id}`, 'DELETE')).status).toBe(409)
  })
})
