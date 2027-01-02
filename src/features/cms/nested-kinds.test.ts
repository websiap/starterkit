// Multiple relations, links, and email addresses (PLAN 10.7): checked on the server, by the same rules in rows as at top
// level, never on the site when private or unpublished, and changed from the older kinds without losing a value.
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Definition, DryRun, Field } from '@/features/cms/content-types/contract'
import type { TypePlan } from '@/features/cms/content-types/form'
import type { Entry } from '@/features/cms/entries/contract'
import { clearPageCache } from '@/features/cms/pages/cache'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const html = async (path: string) => { clearPageCache(); return (await call(path)).text() }

const text = (name: string, label: string, extra: object = {}) => ({ name, type: 'text', label, public: true, ...extra }) as Field
const merek: Definition = { formatVersion: 1, id: 'merek', label: 'Merek', titleField: 'nama', fields: [text('nama', 'Nama', { required: true })] }
const toko: Field[] = [
  { name: 'toko', type: 'link', label: 'Toko online', public: true },
  { name: 'surel', type: 'email', label: 'Email toko', public: true },
]
const produk: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    text('nama', 'Nama', { required: true }), ...toko,
    { name: 'pemasok', type: 'link', label: 'Alamat pemasok' },
    { name: 'kontak_pemasok', type: 'email', label: 'Email pemasok' },
    { name: 'mitra', type: 'relations', label: 'Merek terkait', public: true, target: 'merek', onDelete: 'clear' },
    { name: 'asal', type: 'relations', label: 'Asal bahan', target: 'merek' },
    { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [
      text('isi', 'Isi'), ...toko, { name: 'merek', type: 'relations', label: 'Merek', public: true, target: 'merek', onDelete: 'restrict' },
    ] },
  ],
}

async function activate(definition: object) {
  const { dryRun } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', definition))
  const response = await api('types', 'POST', { definition, expectedSchemaVersion: dryRun.baseVersion })
  expect(response.ok, await response.clone().text()).toBe(true)
}
async function withPages(definition: Definition, address: string) {
  const body = { definition, schemaVersion: 0, pages: { address } }
  const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', body))
  await json(await api('type-editor', 'POST', { ...body, token: plan.token }), 201)
}
const create = async (type: string, slug: string, data: Record<string, unknown>) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent: null, data }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const read = async (id: number) => json<Entry>(await api(`entries/${id}`))
const remove = (entry: Entry) => api(`entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE')
const brand = async (name: string, shown = true) => {
  const entry = await create('merek', name.toLowerCase(), { nama: name })
  return shown ? publish(entry) : entry
}

describe('links, email addresses, and multiple relations', () => {
  it('are checked on the server, in rows too, and the message names the row', async () => {
    await activate(merek)
    await activate(produk)
    const alfa = await brand('Alfa')
    const refused = async (data: Record<string, unknown>) =>
      (await json<{ fields: Record<string, string> }>(await api('types/produk/entries', 'POST', { slug: 'x', parent: null, data: { nama: 'x', ...data } }), 400)).fields

    for (const link of ['javascript:alert(1)', 'data:text/html,x', '//jahat.id', 'toko saya', '/a b', `https://a.id/${'x'.repeat(2000)}`]) {
      expect(await refused({ toko: link })).toEqual({ toko: 'Toko online: alamat harus diawali https:// atau “/”.' })
    }
    for (const email of ['halo', 'halo@usaha', 'a b@usaha.id', `${'x'.repeat(250)}@a.id`]) {
      expect(await refused({ surel: email })).toEqual({ surel: 'Email toko: alamat email belum lengkap.' })
    }
    expect(await refused({ varian: [{ isi: 'a' }, { isi: 'b', toko: 'x', surel: 'y', merek: [999] }] })).toEqual({
      'varian.1.toko': 'Varian 2: Toko online: alamat harus diawali https:// atau “/”.',
      'varian.1.surel': 'Varian 2: Email toko: alamat email belum lengkap.',
    })
    expect(await refused({ varian: [{ merek: [alfa.id, 999] }] })).toEqual({ 'varian.0.merek': 'Varian 1: Merek: pilihan 2 sudah tidak ada.' })
    expect(await refused({ mitra: [alfa.id, alfa.id] })).toEqual({ mitra: 'Merek terkait: satu isi dipilih dua kali.' })
    expect(await refused({ mitra: alfa.id })).toEqual({ mitra: 'Merek terkait harus berupa daftar ID entri.' })
    expect(await refused({ mitra: ['1'] })).toEqual({ mitra: 'Merek terkait harus berupa daftar ID entri.' })
    expect(await refused({ mitra: Array.from({ length: 101 }, (_, i) => i + 1) })).toEqual({ mitra: 'Merek terkait paling banyak 100 pilihan (sekarang 101).' })

    // Spaces around a pasted address are not part of it, and an empty list is no value.
    const entry = await create('produk', 'gayo', { nama: 'Gayo', toko: ' https://toko.id/gayo ', surel: ' halo@usaha.id ', mitra: [] })
    expect(entry.draft.data).toEqual({ nama: 'Gayo', toko: 'https://toko.id/gayo', surel: 'halo@usaha.id' })
  })

  it('reach a visitor only when public, and a related entry only when published', async () => {
    await withPages(merek, 'merek')
    await withPages(produk, 'katalog')
    const [alfa, beta, rahasia] = [await brand('Alfa'), await brand('Beta-draf', false), await brand('Gudang')]
    await publish(await create('produk', 'gayo', {
      nama: 'Gayo', toko: 'https://toko.id/gayo', surel: 'halo@usaha.id', pemasok: 'https://pemasok.rahasia.id', kontak_pemasok: 'gudang@rahasia.id',
      mitra: [alfa.id, beta.id], asal: [rahasia.id], varian: [{ isi: '200 g', toko: '/beli', surel: 'baris@usaha.id', merek: [alfa.id, beta.id] }],
    }))

    const page = await html('/katalog/gayo')
    for (const shown of ['href="https://toko.id/gayo"', 'Toko online', 'href="mailto:halo@usaha.id"', 'halo@usaha.id', 'href="/beli"', 'href="mailto:baris@usaha.id"', 'href="/merek/alfa"', 'Alfa']) {
      expect(page).toContain(shown)
    }
    // An address is not written as a small capital tag, as a category is.
    expect(page).not.toContain('tone-accent')
    for (const hidden of ['rahasia', 'Beta-draf', 'beta-draf', 'Gudang', 'Alamat pemasok', 'Asal bahan']) expect(page).not.toContain(hidden)

    const data = (await database(env).cmsFindPublishedEntry('produk', 'gayo'))!.data
    expect(data).toEqual({
      nama: 'Gayo', toko: 'https://toko.id/gayo', surel: 'halo@usaha.id', mitra: [alfa.id],
      varian: [{ isi: '200 g', toko: '/beli', surel: 'baris@usaha.id', merek: [alfa.id] }],
    })
    // The brand's page can list the entries that chose it.
    const template = await json<{ revision: number; draft: { layout: { children: unknown[] } } }>(await api('templates/merek-detail'))
    const archive = { type: 'list', bind: { items: 'related.produk.mitra' }, children: [{ type: 'link', bind: { href: 'item.url', text: 'item.nama' } }] }
    const saved = await json<{ revision: number }>(await api('templates/merek-detail', 'PUT', {
      expectedRevision: template.revision,
      document: { formatVersion: 1, id: 'merek-detail', source: { type: 'merek', view: 'detail' }, layout: { ...template.draft.layout, children: [...template.draft.layout.children, archive] } },
    }))
    await json(await api('templates/merek-detail/publish', 'POST', { expectedRevision: saved.revision }))
    expect(await html('/merek/alfa')).toContain('href="/katalog/gayo"')
    expect(await html('/merek/gudang')).not.toContain('href="/katalog/gayo"')
  })

  it('keep a target that is chosen, or clear it from the list and the rows', async () => {
    await activate(merek)
    await activate(produk)
    const [a, b, c] = [await brand('Alfa'), await brand('Beta'), await brand('Gama')]
    let entry = await publish(await create('produk', 'gayo', { nama: 'Gayo', mitra: [a.id, b.id], varian: [{ merek: [c.id] }] }))

    const blocked = await remove(c)
    expect(blocked.status).toBe(409)
    expect((await blocked.json<{ error: string }>()).error).toContain('Produk “Gayo” (Varian › Merek)')

    await json(await remove(a))
    entry = await read(entry.id)
    expect(entry.draft.data.mitra).toEqual([b.id])
    expect(entry.published!.data.mitra).toEqual([b.id])
    await json(await remove(b))
    expect((await read(entry.id)).draft.data).not.toHaveProperty('mitra')
    // The target type cannot go while a field takes from it.
    expect((await api('type-editor/merek', 'DELETE')).status).toBe(409)
  })
})

describe('changing a kind to a link, an email address, or a list of relations', () => {
  const before: Definition = {
    formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
    fields: [
      text('nama', 'Nama', { required: true }), text('toko', 'Toko online'), text('surel', 'Email toko'),
      { name: 'mitra', type: 'relation', label: 'Merek terkait', public: true, target: 'merek' },
      { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [text('isi', 'Isi'), text('toko', 'Toko')] },
    ],
  }
  const after: Definition = {
    ...before,
    fields: [
      before.fields[0]!, { name: 'toko', type: 'link', label: 'Toko online', public: true }, { name: 'surel', type: 'email', label: 'Email toko', public: true },
      { name: 'mitra', type: 'relations', label: 'Merek terkait', public: true, target: 'merek' },
      { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [text('isi', 'Isi'), { name: 'toko', type: 'link', label: 'Toko', public: true }] },
    ],
  }

  it('asks only about what does not fit, per row, and keeps the rest in draft and published', async () => {
    await activate(merek)
    await activate(before)
    const alfa = await brand('Alfa')
    const entry = await publish(await create('produk', 'gayo', {
      nama: 'Gayo', toko: ' https://toko.id ', surel: 'halo@usaha.id', mitra: alfa.id,
      varian: [{ isi: 'a', toko: '/beli' }, { isi: 'b', toko: 'toko kami' }],
    }))

    const preview = async (definition: Definition, values?: unknown) =>
      json<TypePlan>(await api('type-editor/preview', 'POST', { definition, schemaVersion: 1, ...(values ? { values } : {}) }))
    const plan = await preview(after)
    expect(plan.blocked).toEqual([])
    expect(plan.questions.map(question => [question.title, question.field, question.which])).toEqual([['Gayo, Varian 2', 'varian.1.toko', 'both']])
    const values = { [entry.id]: { both: { 'varian.1.toko': 'https://kami.id' } } }
    const answered = await preview(after, values)
    await json(await api('type-editor', 'POST', { definition: after, schemaVersion: 1, token: answered.token, values }))

    const now = await read(entry.id)
    const expected = { nama: 'Gayo', toko: 'https://toko.id', surel: 'halo@usaha.id', mitra: [alfa.id], varian: [{ isi: 'a', toko: '/beli' }, { isi: 'b', toko: 'https://kami.id' }] }
    expect(now.draft.data).toEqual(expected)
    expect(now.published!.data).toEqual(expected)
    // The related entry is still in use.
    expect((await remove(alfa)).status).toBe(409)
  })

  it('goes back to text without asking', async () => {
    await activate(merek)
    await activate(after)
    const entry = await create('produk', 'gayo', { nama: 'Gayo', toko: 'https://toko.id', surel: 'halo@usaha.id' })
    const back: Definition = { ...after, fields: after.fields.map(field => field.name === 'toko' ? text('toko', 'Toko online') : field.name === 'surel' ? text('surel', 'Email toko') : field) }
    const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', { definition: back, schemaVersion: 1 }))
    expect([plan.blocked, plan.questions]).toEqual([[], []])
    await json(await api('type-editor', 'POST', { definition: back, schemaVersion: 1, token: plan.token }))
    expect((await read(entry.id)).draft.data).toEqual({ nama: 'Gayo', toko: 'https://toko.id', surel: 'halo@usaha.id' })
  })
})
