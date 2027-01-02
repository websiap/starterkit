// What an owner reads never names an entry by number, a type by id, or a field by name (SPEC §7.2): messages use
// titles and labels. The numbers stay in the API data and in MCP messages, which tools work with.
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { entryOption, mediaDetail, unloadedOption } from '@/features/cms/admin/labels'
import type { Entry } from '@/features/cms/entries/contract'
import type { McpScope } from '@/features/mcp/contract'
import { BASE_URL, authenticate, issue, saveMcp } from '@/features/mcp/testing'
import { database } from '@/server/db'
import { callTool, tools } from '@/server/tools'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { PNG, uploadFile } from './media/testing'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const activate = async (definition: Record<string, unknown>) => {
  const { dryRun } = await (await api('types/dry-run', 'POST', definition)).json<{ dryRun: { baseVersion: number } }>()
  expect((await api('types', 'POST', { definition, expectedSchemaVersion: dryRun.baseVersion })).ok).toBe(true)
}
const produk = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', public: true },
    { name: 'foto', type: 'image', label: 'Foto sampul', public: true },
    { name: 'rubrik', type: 'relation', label: 'Rak toko', target: 'kategori', public: true },
    { name: 'cerita', type: 'markdown', label: 'Cerita produk', public: true },
  ],
}
const create = (type: string, slug: string, data: Record<string, unknown>, parent: number | null = null) =>
  api(`types/${type}/entries`, 'POST', { slug, parent, data })
const add = async (type: string, slug: string, data: Record<string, unknown>, parent: number | null = null) => {
  const response = await create(type, slug, data, parent)
  expect(response.status, await response.clone().text()).toBe(201)
  return response.json<Entry>()
}
type Refusal = { error: string; fields?: Record<string, string> }
const refused = async (response: Response, status: number) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<Refusal & Record<string, unknown>>()
}
const remove = (entry: Entry) => api(`entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE')

describe('a blocked deletion', () => {
  it('names the content that links to it by type, title, and field label, five at most', async () => {
    await activate(produk)
    const rubrik = await add('kategori', 'seduh', { nama: 'Seduh' })
    const linked: Entry[] = []
    for (let n = 1; n <= 7; n++) linked.push(await add('produk', `p-${n}`, n === 2 ? { rubrik: rubrik.id } : { nama: `Barang ${n}`, rubrik: rubrik.id }))
    const answer = await refused(await remove(rubrik), 409)
    expect(answer.error).toBe('Konten ini masih ditautkan oleh konten lain. Ditautkan dari: Produk “Barang 1” (Rak toko), Produk “p-2” (Rak toko), '
      + 'Produk “Barang 3” (Rak toko), Produk “Barang 4” (Rak toko), Produk “Barang 5” (Rak toko), dan 2 lainnya.')
    expect(answer.blocked).toMatchObject({ references: linked.map(entry => ({ entry: entry.id, type: 'produk', field: 'rubrik' })) })
  })

  it('names the subpages by title', async () => {
    const top = await add('halaman', 'tentang', { judul: 'Tentang', isi: 'x' })
    await add('halaman', 'tim', { judul: 'Tim kami', isi: 'x' }, top.id)
    await add('halaman', 'sejarah', { judul: 'Sejarah', isi: 'x' }, top.id)
    expect((await refused(await remove(top), 409)).error)
      .toBe('Halaman ini masih punya subhalaman. Pindahkan atau hapus subhalamannya dulu. Subhalaman: “Tim kami” dan “Sejarah”.')
  })
})

describe('an address that is taken', () => {
  it('names the content that has it, and keeps the number for tools', async () => {
    const first = await add('kategori', 'seduh', { nama: 'Cara seduh' })
    const answer = await refused(await create('kategori', 'seduh', { nama: 'Lain' }), 400)
    expect(answer.fields).toEqual({ slug: 'Alamat halaman “seduh” sudah dipakai Kategori “Cara seduh”.' })
    expect(answer.clash).toBe(first.id)

    expect((await saveMcp(admin, { 'mcp.enabled': true, 'mcp.baseUrl': BASE_URL, 'mcp.allowedClients': ['claude'] })).status).toBe(200)
    const issued = await issue(1, ['mcp:read', 'mcp:write'] as McpScope[])
    const auth = await authenticate(issued.accessToken)
    if (!auth.ok) throw new Error(auth.reason)
    const outcome = await callTool(tools, database(env), { user: auth.user, grantId: auth.grantId, scopes: auth.scopes }, 'cms.entries_create', { type: 'kategori', slug: 'seduh', data: { nama: 'Agen' } })
    expect(outcome).toMatchObject({ ok: false, message: expect.stringContaining(`(entri #${first.id})`) })
  })
})

describe('an image in use', () => {
  it('names where it is used by type, title, and field label', async () => {
    await activate(produk)
    const photo = await (await uploadFile(admin, PNG)).json<{ id: number }>()
    const cover = await add('produk', 'kopi', { nama: 'Kopi', foto: photo.id })
    await add('produk', 'teh', { nama: 'Teh', cerita: `Daun ![daun](/media/${photo.id}) muda.` })
    const answer = await refused(await api(`media/${photo.id}`, 'DELETE'), 409)
    expect(answer.error).toBe('Gambar ini masih dipakai. Ganti gambarnya di konten yang memakainya dulu. Dipakai di Produk “Teh” (Cerita produk) dan Produk “Kopi” (Foto sampul).')
    expect(answer.usedBy).toContainEqual(expect.objectContaining({ entry: cover.id, type: 'produk', field: 'foto' }))
  })
})

describe('the other words', () => {
  it('says "alamat halaman" and "isian", not "slug", "route", or a field name', async () => {
    expect((await refused(await create('kategori', 'admin', { nama: 'A' }), 400)).fields).toEqual({ slug: 'Alamat “admin” dipakai aplikasi. Pilih alamat halaman lain.' })
    expect((await refused(await create('halaman', 'posts', { judul: 'A', isi: 'x' }), 400)).fields).toEqual({ slug: 'Alamat “posts” dipakai halaman lain di situs. Pilih alamat halaman lain.' })
    expect((await refused(await create('kategori', 'a', { nama: 'A', warna: 'merah' }), 400)).fields)
      .toEqual({ warna: 'Ada isian yang sudah tidak dipakai di Kategori. Muat ulang halaman ini, lalu coba lagi.' })
    expect(await refused(await create('tidak-ada', 'a', {}), 404)).toEqual({ error: 'Jenis konten tidak ditemukan.' })
  })

  it('shows numbers in pickers and the media library only in advanced mode', () => {
    const entry = { id: 12, title: 'Seduh', slug: 'seduh-manual' }
    expect(entryOption(entry, false)).toEqual({ value: '12', label: 'Seduh', hint: 'seduh-manual' })
    expect(entryOption({ ...entry, title: null }, false)).toEqual({ value: '12', label: 'seduh-manual', hint: undefined })
    expect(entryOption(entry, true)).toEqual({ value: '12', label: 'Seduh', hint: '#12' })

    expect(unloadedOption(12, false, false)).toEqual({ value: '12', label: 'Memuat…' })
    expect(unloadedOption(12, true, false)).toEqual({ value: '12', label: 'Konten tidak ditemukan' })
    expect(unloadedOption(12, false, true)).toEqual({ value: '12', label: '#12' })

    const item = { id: 7, size: 2048, uses: 2 }
    expect(mediaDetail(item, false)).toBe('2 KB · dipakai 2 konten')
    expect(mediaDetail({ ...item, uses: 0 }, true)).toBe('#7 · 2 KB · belum dipakai')
  })
})
