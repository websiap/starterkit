// The optional definition properties of 0.6.0 (SPEC §1): `singular`, `help`, `showIf`, and rupiah. Old files omit them;
// a value hidden by `showIf` is not required and never reaches visitors.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDefinition, type ContentType, type DefinitionError } from '@/features/cms/content-types/contract'
import type { Entry } from '@/features/cms/entries/contract'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}

const layanan = () => ({
  formatVersion: 1, id: 'layanan', label: 'Layanan', singular: 'layanan', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true, help: 'Nama yang dilihat pengunjung.' },
    { name: 'cara', type: 'select', label: 'Cara harga', required: true, public: false, options: ['Harga tetap', 'Tanya dulu'] },
    { name: 'harga', type: 'integer', label: 'Harga', required: true, public: true, format: 'rupiah', showIf: { field: 'cara', value: 'Harga tetap' } },
    { name: 'promo', type: 'boolean', label: 'Promo', public: false },
    { name: 'catatan', type: 'textarea', label: 'Catatan promo', public: true, showIf: { field: 'promo', value: true } },
    { name: 'foto', type: 'image', label: 'Foto', public: true, showIf: { field: 'promo', value: true } },
  ],
})

const errorsOf = (value: unknown): DefinitionError[] => {
  const result = parseDefinition(value)
  return 'errors' in result ? result.errors : []
}
const withField = (name: string, change: Record<string, unknown>) => {
  const definition = layanan()
  return { ...definition, fields: definition.fields.map(field => field.name === name ? { ...field, ...change } : field) }
}

describe('definition contract', () => {
  it('accepts the new properties and stores them in one order', () => {
    const result = parseDefinition(layanan())
    expect(result).toEqual({ definition: layanan() })
    const reordered = { fields: layanan().fields, titleField: 'nama', singular: 'layanan', label: 'Layanan', id: 'layanan', formatVersion: 1 }
    expect(JSON.stringify((parseDefinition(reordered) as { definition: unknown }).definition)).toBe(JSON.stringify((result as { definition: unknown }).definition))
  })

  it.each([
    ['a long help text', withField('nama', { help: 'x'.repeat(301) }), 'fields[0].help'],
    ['a help that is not text', withField('nama', { help: 5 }), 'fields[0].help'],
    ['a format on a text field', withField('nama', { format: 'rupiah' }), 'fields[0].format'],
    ['another format', withField('harga', { format: 'dollar' }), 'fields[2].format'],
    ['an empty singular name', { ...layanan(), singular: '  ' }, 'singular'],
    ['a condition on the title', withField('nama', { showIf: { field: 'promo', value: true } }), 'fields[0].showIf'],
    ['a condition on a missing field', withField('harga', { showIf: { field: 'lain', value: 'x' } }), 'fields[2].showIf'],
    ['a condition on a later field', withField('harga', { showIf: { field: 'promo', value: true } }), 'fields[2].showIf'],
    ['a condition on a text field', withField('harga', { showIf: { field: 'nama', value: 'x' } }), 'fields[2].showIf'],
    ['a condition on a conditional field', withField('foto', { showIf: { field: 'catatan', value: true } }), 'fields[5].showIf'],
    ['a value that is not an option', withField('harga', { showIf: { field: 'cara', value: 'Gratis' } }), 'fields[2].showIf'],
    ['a text value for a yes-or-no field', withField('catatan', { showIf: { field: 'promo', value: 'ya' } }), 'fields[4].showIf'],
    ['an unknown key in the condition', withField('catatan', { showIf: { field: 'promo', value: true, not: 1 } }), 'fields[4].showIf'],
  ])('refuses %s', (_, definition, path) => {
    expect(errorsOf(definition).map(error => error.path)).toContain(path)
  })
})

async function setup() {
  await json(await api('types', 'POST', { definition: layanan(), expectedSchemaVersion: 0 }), 201)
  const template = await json<{ revision: number }>(await api('templates', 'POST', {
    formatVersion: 1, id: 'layanan-detail', source: { type: 'layanan', view: 'detail' },
    layout: { type: 'section', children: [
      { type: 'heading', props: { level: 1 }, bind: { text: 'entry.nama' } },
      { type: 'text', props: { format: 'rupiah' }, bind: { text: 'entry.harga' }, when: 'entry.harga' },
      { type: 'text', bind: { text: 'entry.catatan' }, when: 'entry.catatan' },
      { type: 'image', bind: { image: 'entry.foto' }, when: 'entry.foto' },
    ] },
  }), 201)
  await json(await api('templates/layanan-detail/publish', 'POST', { expectedRevision: template.revision }))
  await json(await api('bindings', 'POST', { pattern: '/layanan/:slug', template: 'layanan-detail' }), 201)
  // A media record without an R2 object is enough to ask whether visitors may read it.
  const db = database(env)
  return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
    state.storage.sql.exec<{ id: number }>("INSERT INTO cms_media (object_key, file_name, content_type, size, created_at) VALUES ('k', 'a.png', 'image/png', 1, '2027-01-01') RETURNING id").one().id)
    .then(media => ({ db, media }))
}

const create = (data: Record<string, unknown>, slug = 'sangrai') => api('types/layanan/entries', 'POST', { slug, parent: null, data })
const publish = (entry: Entry) => api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision })

describe('hidden values', () => {
  it('requires a conditional field only while it shows, and keeps a hidden value', async () => {
    await setup()
    const missing = await json<{ fields: Record<string, string> }>(await create({ nama: 'Sangrai', cara: 'Harga tetap' }), 400)
    expect(missing.fields).toEqual({ harga: 'Harga wajib diisi.' })
    const entry = await json<Entry>(await create({ nama: 'Sangrai', cara: 'Tanya dulu', harga: 85000 }), 201)
    expect(entry.draft.data.harga).toBe(85000)
  })

  it('leaves hidden values out of the page, the preview, the API, the feed text, and media access', async () => {
    const { db, media } = await setup()
    const entry = await json<Entry>(await create({ nama: 'Sangrai', cara: 'Tanya dulu', harga: 85000, promo: false, catatan: 'Diskon rahasia', foto: media }), 201)
    await json(await publish(entry))

    const page = await (await call('/layanan/sangrai')).text()
    expect(page).toContain('Sangrai')
    expect(page).not.toContain('Rp 85.000')
    expect(page).not.toContain('Diskon rahasia')
    expect(page).not.toContain(`/media/${media}`)
    const preview = await (await call(`/api/admin/entries/${entry.id}/preview`, { cookie: admin })).text()
    expect(preview).not.toContain('Rp 85.000')
    expect(preview).not.toContain('Diskon rahasia')
    expect((await db.cmsFindPublishedEntry('layanan', 'sangrai'))!.data).toEqual({ nama: 'Sangrai' })
    expect(await db.cmsPublicMediaObject(media)).toBeNull()

    // Shown again, with the values that were kept.
    const saved = await json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision + 0, slug: 'sangrai', parent: null, data: { nama: 'Sangrai', cara: 'Harga tetap', harga: 85000, promo: true, catatan: 'Diskon rahasia', foto: media } }))
    await json(await publish(saved))
    const shown = await (await call('/layanan/sangrai', { cookie: admin })).text()
    expect(shown).toContain('Rp 85.000')
    expect(shown).toContain('Diskon rahasia')
    expect(shown).toContain(`/media/${media}`)
    expect(await db.cmsPublicMediaObject(media)).not.toBeNull()
  })

  it('drops the access of a file when a new condition hides it', async () => {
    const { db, media } = await setup()
    const entry = await json<Entry>(await create({ nama: 'Sangrai', cara: 'Tanya dulu', promo: false, foto: media }), 201)
    const open = { ...layanan(), fields: layanan().fields.map(({ showIf, ...field }) => field.name === 'foto' ? field : { ...field, ...(showIf ? { showIf } : {}) }) }
    await json(await api('types', 'POST', { definition: open, expectedSchemaVersion: 1 }))
    await json(await publish(await json<Entry>(await api(`entries/${entry.id}`))))
    expect(await db.cmsPublicMediaObject(media)).not.toBeNull()

    const changed = await json<ContentType>(await api('types', 'POST', { definition: layanan(), expectedSchemaVersion: 2 }))
    expect(changed.schemaVersion).toBe(3)
    expect(await db.cmsPublicMediaObject(media)).toBeNull()
  })
})
