// What 0.6.0 drew, it still draws (PLAN 10, release A): the standard layouts of types with the kinds of 0.6.0, every
// node of its catalog, and its stylesheet rules. The expected values in standard-0.6.0.json were made by the 0.6.0 code.
// Newer props and classes are for the newer kinds only.
import { describe, expect, it } from 'vitest'
import { BUILTIN_TYPES } from '@/features/cms/builtin'
import type { Definition, Field } from '@/features/cms/content-types/contract'
import type { Node } from '@/features/cms/templates/contract'
import { RenderNode } from '@/features/cms/templates/render'
import { standardDetail, standardList } from '@/features/cms/templates/standard'
import css from '../../project/cms-templates.css?raw'
import made from './standard-0.6.0.json'

const acara: Definition = {
  formatVersion: 1, id: 'acara', label: 'Acara', singular: 'acara', titleField: 'nama', hierarchical: true,
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'ringkas', type: 'textarea', label: 'Ringkas', public: true },
    { name: 'isi', type: 'markdown', label: 'Isi', public: true },
    { name: 'kursi', type: 'integer', label: 'Kursi', public: true },
    { name: 'online', type: 'boolean', label: 'Online', public: true },
    { name: 'tanggal', type: 'date', label: 'Tanggal', public: true },
    { name: 'biaya', type: 'select', label: 'Biaya', public: true, options: ['Gratis', 'Berbayar'] },
    { name: 'tiket', type: 'integer', label: 'Tiket', public: true, format: 'rupiah', showIf: { field: 'biaya', value: 'Berbayar' } },
    { name: 'foto', type: 'image', label: 'Foto', public: true },
    { name: 'kategori', type: 'relation', label: 'Kategori', public: true, target: 'kategori' },
    { name: 'catatan', type: 'text', label: 'Catatan' },
  ],
}
const grown = (id: string, field: Field) => { const type = BUILTIN_TYPES.find(found => found.id === id)!; return { ...type, fields: [...type.fields, field] } }
const definitions: Definition[] = [acara,
  grown('artikel', { name: 'sumber', type: 'text', label: 'Sumber', public: true }),
  grown('halaman', { name: 'gambar_kepala', type: 'image', label: 'Gambar kepala', public: true })]

const record = {
  url: '/acara/pameran', published_at: '2026-03-04', title: 'Pameran', nama: 'Pameran', judul: 'Judul', ringkas: 'Ringkasan.', ringkasan: 'Ringkasan.',
  isi: 'Teks **tebal**', kursi: 40, online: true, tanggal: '2026-03-04', biaya: 'Berbayar', tiket: 25000, sumber: 'Arsip', deskripsi: 'Deskripsi',
  foto: { url: '/media/1', alt: 'Pameran' }, gambar_kepala: { url: '/media/2', alt: 'Judul' }, kategori: { text: 'Jenis', url: '/kategori/jenis' },
}
const context = {
  entry: { ...record, ancestors: [{ title: 'Induk', url: '/acara' }], children: [{ title: 'Sesi', url: '/acara/pameran/sesi' }] },
  items: [record, { ...record, nama: 'Lain', foto: undefined }], list: { url: '/acara' }, related: { artikel: { kategori: [record] } },
}
/** Every node of the 0.6.0 catalog with its props. */
const catalog: Node = { type: 'section', props: { width: 'sm' }, children: [
  { type: 'stack', props: { gap: 'lg' }, when: 'entry.nama', children: [
    { type: 'heading', props: { level: 3, text: 'Tetap' } },
    { type: 'text', props: { tone: 'accent', size: 'lg', format: 'date' }, bind: { text: 'entry.tanggal' } },
    { type: 'badge', props: { text: 'Baru', tone: 'accent' }, bind: { show: 'entry.online' } },
    { type: 'button', props: { text: 'Daftar', href: '/daftar' } },
  ] },
  { type: 'grid', props: { columns: 3, gap: 'md' }, children: [
    { type: 'image', props: { ratio: '1:1', rounded: true }, bind: { image: 'entry.foto' } },
    { type: 'image', props: { ratio: '4:3' }, bind: { image: 'entry.tidak_ada' } },
    { type: 'link', props: { text: 'Surat', href: 'mailto:a@b.id', tone: 'accent' } },
    { type: 'link', bind: { href: 'entry.url' }, children: [{ type: 'markdown', bind: { source: 'entry.isi' } }] },
  ] },
  { type: 'list', props: { limit: 1, columns: 2, gap: 'sm', order: 'title' }, bind: { items: 'items' }, children: [{ type: 'link', bind: { href: 'item.url', text: 'item.nama' } }] },
  { type: 'breadcrumb', bind: { items: 'entry.ancestors' } },
] }

const html = (layout: Node) => String(RenderNode({ node: layout, context }))
const layouts = () => [...definitions.flatMap(definition => [standardDetail(definition), standardList(definition)]), catalog]

describe('a page or template made by 0.6.0', () => {
  it('gets the same standard layouts, and draws the same', () => {
    expect(layouts()).toEqual(made.layouts)
    // A layout is compared as text when a save looks for a change: the order of its keys counts too.
    expect(JSON.stringify(layouts())).toBe(JSON.stringify(made.layouts))
    expect(layouts().map(html)).toEqual(made.html)
  })

  it('keeps every style rule it had; what is added names newer classes only', () => {
    const before = made.css.split('\n')
    const now = css.split('\n')
    for (const line of before) expect(now).toContain(line)
    const added = now.filter(line => !before.includes(line) && line.includes('{'))
    for (const line of added) {
      for (const selector of line.slice(0, line.indexOf('{')).split(',')) expect(selector).toMatch(/\.cms-(cards|card|frame|link-button)\b/)
    }
  })
})
