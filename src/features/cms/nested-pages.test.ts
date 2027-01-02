// Nested values shown (PLAN 10.4): standard pages and lists, template bindings, and the type form's preview show groups,
// rows, and galleries, public sub-fields only.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Definition, DryRun, Field } from '@/features/cms/content-types/contract'
import type { TypePlan } from '@/features/cms/content-types/form'
import type { Entry } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { clearPageCache } from '@/features/cms/pages/cache'
import { checkLayout, type Node } from '@/features/cms/templates/contract'
import { standardDetail, standardList } from '@/features/cms/templates/standard'
import { renameBindings } from '@/features/cms/migrations/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { PNG, uploadFile } from './media/testing'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const media = async () => (await json<MediaItem>(await uploadFile(admin, PNG), 201)).id
const html = async (path: string) => { clearPageCache(); return (await call(path)).text() }

const text = (name: string, label: string, extra: object = {}) => ({ name, type: 'text', label, public: true, ...extra }) as Field
const produk: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    text('nama', 'Nama'),
    { name: 'foto', type: 'gallery', label: 'Foto produk', public: true },
    { name: 'ukuran', type: 'group', label: 'Ukuran kemasan', public: true, fields: [
      { name: 'lebar', type: 'integer', label: 'Lebar cm', public: true }, { name: 'rak', type: 'text', label: 'Rak gudang' },
    ] },
    { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [
      text('isi', 'Isi'), { name: 'harga', type: 'integer', label: 'Harga', public: true, format: 'rupiah' },
      { name: 'modal', type: 'integer', label: 'Harga modal' }, { name: 'gambar', type: 'gallery', label: 'Gambar varian', public: true },
    ] },
  ],
}

async function withPages(definition: Definition) {
  const body = { definition, schemaVersion: 0, pages: { address: 'katalog' } }
  const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', body))
  await json(await api('type-editor', 'POST', { ...body, token: plan.token }), 201)
}
async function publishEntry(data: Record<string, unknown>) {
  const entry = await json<Entry>(await api('types/produk/entries', 'POST', { slug: 'gayo', parent: null, data }), 201)
  await json(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
}

describe('standard pages of a type with nested fields', () => {
  it('show the gallery, the group, and every row, without what is private', async () => {
    await withPages(produk)
    const [first, second, third] = [await media(), await media(), await media()]
    const rows = Array.from({ length: 60 }, (_, i) => ({ isi: `Isi ${i + 1}`, harga: 1000 + i, modal: 987654, ...(i === 59 ? { gambar: [third] } : {}) }))
    await publishEntry({ nama: 'Gayo', foto: [first, second], ukuran: { lebar: 12, rak: 'RAK-RAHASIA' }, varian: rows })

    const page = await html('/katalog/gayo')
    for (const shown of ['Foto produk', `/media/${first}`, `/media/${second}`, 'Ukuran kemasan', 'Lebar cm', 'Varian', 'Isi 60', `/media/${third}`, 'Rp']) expect(page).toContain(shown)
    for (const hidden of ['RAK-RAHASIA', '987', 'Rak gudang', 'Harga modal']) expect(page).not.toContain(hidden)
    // The card of the list shows the first picture of the gallery.
    const list = await html('/katalog')
    expect(list).toContain(`/media/${first}`)
    expect(list).not.toContain(`/media/${second}`)
  })

  it('draw each row as a card, a group in a frame, and a link as a button', async () => {
    const withLink: Definition = { ...produk, fields: [...produk.fields, { name: 'beli', type: 'link', label: 'Beli di sini', public: true }] }
    await withPages(withLink)
    const picture = await media()
    await publishEntry({ nama: 'Gayo', beli: 'https://toko.id', ukuran: { lebar: 12 }, varian: [{ isi: '200 g', gambar: [picture] }, { isi: '1 kg' }] })
    const page = await html('/katalog/gayo')

    expect(page.match(/class="cms-list cms-cards gap-md"/g)).toHaveLength(1)
    expect(page.match(/class="cms-item cms-card"/g)).toHaveLength(2)
    expect(page).toContain('class="cms-stack gap-sm cms-frame"')
    expect(page).toContain('<a class="cms-button cms-link-button" href="https://toko.id">Beli di sini</a>')
  })

  it('keep a picture in a row and a gallery in a row to the size of a card', () => {
    const find = (node: Node, test: (node: Node) => boolean): Node | undefined => test(node) ? node : node.children?.map(child => find(child, test)).find(Boolean)
    const photos: Definition = { ...produk, fields: [text('nama', 'Nama'), { name: 'foto', type: 'gallery', label: 'Foto', public: true },
      { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [{ name: 'gambar', type: 'image', label: 'Gambar', public: true }, { name: 'lain', type: 'gallery', label: 'Lain', public: true }] }] }
    const layout = standardDetail(photos)
    expect(find(layout, node => node.bind?.image === 'item.gambar')!.props!.ratio).toBe('4:3')
    expect(find(layout, node => node.bind?.items === 'item.lain')!.props!.columns).toBe(2)
    expect(find(layout, node => node.bind?.items === 'entry.foto')!.props!.columns).toBe(3)
  })

  it('take the card, frame, and button props in a template of one’s own, and nothing else there', () => {
    const layout = (props: Record<string, unknown>[]): Node => ({ type: 'section', children: [
      { type: 'stack', props: props[0] as Node['props'], children: [] },
      { type: 'list', props: props[1] as Node['props'], bind: { items: 'entry.varian' }, children: [] },
      { type: 'link', props: props[2] as Node['props'] },
    ] })
    expect(checkLayout(layout([{ frame: true }, { cards: true }, { look: 'button', href: '/x', text: 'X' }]), produk, 'detail')).toEqual([])
    expect(checkLayout(layout([{ frame: 'ya' }, { cards: 1 }, { look: 'besar' }]), produk, 'detail').map(error => error.path.split('.').at(-1))).toEqual(['frame', 'cards', 'look'])
  })

  it('leave out what an entry does not have', async () => {
    await withPages(produk)
    await publishEntry({ nama: 'Gayo' })
    const page = await html('/katalog/gayo')
    for (const label of ['Foto produk', 'Ukuran kemasan', 'Varian', 'Belum ada isi']) expect(page).not.toContain(label)
  })

  it('stay within what a template may hold, however much is nested', () => {
    const leaves = Array.from({ length: 20 }, (_, i) => text(`f${i}`, `Isian ${i}`))
    const inner: Field = { name: 'c', type: 'repeater', label: 'C', public: true, fields: [text('x', 'X')] }
    const deep: Definition = { ...produk, fields: [text('nama', 'Nama'),
      { name: 'a', type: 'group', label: 'A', public: true, fields: [{ name: 'b', type: 'repeater', label: 'B', public: true, fields: [inner] }] },
      ...Array.from({ length: 20 }, (_, i): Field => ({ name: `r${i}`, type: 'repeater', label: `Daftar ${i}`, public: true, fields: leaves })),
    ] }
    expect(checkLayout(standardDetail(deep), deep, 'detail', [deep])).toEqual([])
    expect(checkLayout(standardList(deep), deep, 'list', [deep])).toEqual([])
    expect(checkLayout(standardDetail(produk), produk, 'detail', [produk])).toEqual([])
  })
})

describe('bindings to nested fields', () => {
  const list = (items: string, children: Node[]): Node => ({ type: 'list', bind: { items }, children })
  const say = (path: string): Node => ({ type: 'text', bind: { text: path } })
  const errors = (layout: Node) => checkLayout({ type: 'section', children: [layout] }, produk, 'detail', [produk]).map(error => error.message)

  it('reach groups, rows, and galleries, and name what is private or wrong', () => {
    expect(errors(say('entry.ukuran.lebar'))).toEqual([])
    expect(errors(list('entry.varian', [say('item.harga'), list('item.gambar', [{ type: 'image', bind: { image: 'item.image' } }])]))).toEqual([])
    expect(errors({ type: 'image', bind: { image: 'entry.foto.0.image' }, when: 'entry.foto' })).toEqual([])
    expect(errors(say('entry.ukuran.rak'))[0]).toContain('Field “ukuran.rak” privat')
    expect(errors(list('entry.varian', [say('item.modal')]))[0]).toContain('Field “modal” privat')
    expect(errors(list('entry.varian', [say('item.nama')]))[0]).toContain('“item.nama” tidak ada')
    expect(errors(say('entry.varian'))[0]).toContain('bertipe list')
  })

  it('follow a renamed sub-field, inside its list and outside', () => {
    const layout: Node = { type: 'section', children: [say('entry.ukuran.lebar'), list('entry.varian', [say('item.harga'), list('item.gambar', [say('item.image')])])] }
    const renamed = renameBindings(layout, { varian: 'jenis', 'varian.harga': 'jenis.banderol', 'varian.gambar': 'jenis.gambar', 'ukuran.lebar': 'ukuran.panjang' })
    expect(renamed).toEqual({ type: 'section', children: [say('entry.ukuran.panjang'), list('entry.jenis', [say('item.banderol'), list('item.gambar', [say('item.image')])])] })
  })
})

describe('the preview of a type being edited', () => {
  it('draws typed rows and sample ones, never a private sub-field', async () => {
    const sample = async (values: object) => {
      const response = await api('type-editor/page', 'POST', { definition: produk, view: 'detail', values })
      expect(response.status).toBe(200)
      return response.text()
    }
    const typed = await sample({ nama: 'Contoh', varian: [{ isi: 'Bungkus besar', modal: 987654 }], ukuran: { rak: 'RAK-RAHASIA' } })
    expect(typed).toContain('Bungkus besar')
    expect(typed).not.toContain('987')
    expect(typed).not.toContain('RAK-RAHASIA')
    expect(await sample({})).toContain('Contoh isi.')
  })
})
