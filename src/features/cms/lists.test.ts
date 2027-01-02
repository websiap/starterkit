// List pages and relation archives (docs/cms/SPEC.md §7.3): `?halaman=N`, 404 past the last page, and the category page
// that `cms_0018_category_pages` adds to new and upgraded sites.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import { clearPageCache } from '@/features/cms/pages/cache'
import { invalidatePublicSettings } from '@/features/settings/read'
import { applyMigrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const create = async (type: string, slug: string, data: Record<string, unknown>) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent: null, data }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const article = async (slug: string, data: Record<string, unknown> = {}) =>
  publish(await create('artikel', slug, { judul: `Judul ${slug}.`, isi: 'Isi.', ...data }))
const category = async (slug: string, data: Record<string, unknown> = {}) => publish(await create('kategori', slug, { nama: `Nama ${slug}`, ...data }))
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

const visit = async (path: string, status = 200) => {
  const response = await call(path)
  expect(response.status, path).toBe(status)
  return response.text()
}
const titles = (html: string) => [...html.matchAll(/Judul ([a-z0-9-]+)\.</g)].map(match => match[1]!)
const pager = (html: string) => /<nav class="cms-pager"[^>]*>(.*?)<\/nav>/.exec(html)?.[1] ?? ''
const links = (html: string) => [...pager(html).matchAll(/href="([^"]*)"/g)].map(match => match[1])
const canonical = (html: string) => /<link rel="canonical" href="http:\/\/example.com([^"]*)"/.exec(html)?.[1]
const names = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, index) => `a${from - index}`)

/** `count` published articles, oldest first, written straight into the tables the way publishing writes them. */
async function fill(count: number, category?: number) {
  await inDb((sql) => {
    sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO cms_entries (id, type_id, revision, slug, published_revision, published_slug, published_at, first_published_at, created_at, updated_at)
      SELECT i + 100, 'artikel', 1, 'a' || i, 1, 'a' || i, strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', i || ' seconds'), strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', i || ' seconds'), '2026-01-01', '2026-01-01' FROM n`, count)
    sql.exec(`INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, data, action, created_at)
      SELECT id, 1, 1, slug, json_object('judul', 'Judul ' || slug || '.', 'isi', 'Isi'), 'save', created_at FROM cms_entries WHERE id > 100`)
    if (category !== undefined) {
      sql.exec(`UPDATE cms_entry_revisions SET data = json_set(data, '$.kategori', ?) WHERE entry_id > 100`, category)
      sql.exec(`INSERT INTO cms_references (entry_id, side, field, target_kind, target_id, public)
        SELECT id, 'published', 'kategori', 'entry', ?, 1 FROM cms_entries WHERE id > 100`, category)
    }
    invalidatePublicSettings(sql)
  })
}
/** Rows the Durable Object reads for one visit of a page that is not in the isolate cache. */
async function rowsRead(path: string, status = 200) {
  const cursors: { rowsRead: number }[] = []
  let restore = () => {}
  await inDb((sql) => {
    const exec = sql.exec
    sql.exec = ((query: string, ...params: unknown[]) => { const cursor = exec.call(sql, query, ...params); cursors.push(cursor); return cursor }) as typeof sql.exec
    restore = () => { sql.exec = exec }
  })
  clearPageCache()
  await visit(path, status)
  return inDb(() => { restore(); return cursors.reduce((total, cursor) => total + cursor.rowsRead, 0) })
}

describe('list pages', () => {
  it('splits a list into pages with links between them', async () => {
    await fill(50)
    const first = await visit('/')
    expect(titles(first)).toEqual(names(50, 27))
    expect(links(first)).toEqual(['/?halaman=2'])
    expect(pager(first)).toContain('Halaman 1')
    const second = await visit('/?halaman=2')
    expect(titles(second)).toEqual(names(26, 3))
    expect(links(second)).toEqual(['/', '/?halaman=3'])
    expect(canonical(second)).toBe('/?halaman=2')
    expect(titles(await visit('/?halaman=3'))).toEqual(['a2', 'a1'])
    expect(titles(await visit('/?halaman=1'))).toEqual(names(50, 27))
    expect(canonical(await visit('/?halaman=1'))).toBe('/')
  })

  it('has no pager when everything fits on one page', async () => {
    await fill(24)
    expect(pager(await visit('/'))).toBe('')
    await visit('/?halaman=2', 404)
  })

  it('answers 404 past the last page, for anything that is not a page number, and on a page that is no list', async () => {
    await fill(30)
    await article('satu')
    for (const query of ['3', '9999', '0', '02', '-1', 'dua', '', '1.5', '10000']) await visit(`/?halaman=${query}`, 404)
    await visit('/posts/satu?halaman=2', 404)
    await visit('/posts/satu?halaman=1')
    await visit('/tidak-ada?halaman=2', 404)
  })

  it('keeps one cached copy per page, whatever else the query says', async () => {
    await fill(30)
    await visit('/?halaman=2')
    await visit('/')
    await inDb((sql) => {
      sql.exec("UPDATE cms_entry_revisions SET data = json_set(data, '$.judul', 'Judul berubah.') WHERE entry_id IN (101, 130)")
      invalidatePublicSettings(sql)
    })
    for (const path of ['/?halaman=2&utm=x', '/?x=1&halaman=2', '/?utm=y', '/?halaman=1']) expect(titles(await visit(path)), path).not.toContain('berubah')
    // A second request for a page past the end reads no entries.
    await rowsRead('/?halaman=500', 404)
    expect(await rowsRead('/?halaman=501', 404)).toBeLessThanOrEqual(10)
  })

  it('pages the list on the chosen home page too', async () => {
    const about = await publish(await create('halaman', 'tentang', { judul: 'Tentang', isi: 'Isi' }))
    await fill(30)
    await json(await api('site/home', 'PUT', { home: { kind: 'page', id: about.id } }))
    expect(titles(await visit('/posts?halaman=2'))).toEqual(names(6, 1))
    await visit('/?halaman=2', 404)
    await json(await api('site/home', 'PUT', { home: { kind: 'list', type: 'artikel' } }))
    const second = await visit('/?halaman=2')
    expect(titles(second)).toEqual(names(6, 1))
    expect(canonical(second)).toBe('/?halaman=2')
    await visit('/?halaman=3', 404)
  })
})

describe('category pages', () => {
  it('lists the published articles of one category, newest first', async () => {
    const kopi = await category('kopi', { deskripsi: 'Semua tentang kopi.' })
    const teh = await category('teh')
    await article('lama', { kategori: kopi.id })
    await article('teh', { kategori: teh.id })
    const newest = await article('baru', { kategori: kopi.id })
    await create('artikel', 'draf', { judul: 'Judul draf.', isi: 'Isi', kategori: kopi.id })
    await article('tanpa')

    const page = await visit('/kategori/kopi')
    expect(page).toContain('Nama kopi</h1>')
    expect(page).toContain('Semua tentang kopi.')
    expect(titles(page)).toEqual(['baru', 'lama'])
    expect(page).toContain('href="/posts/baru"')
    expect(canonical(page)).toBe('/kategori/kopi')
    // The category on an article now leads to its page.
    expect(await visit('/posts/baru')).toContain('href="/kategori/kopi"')
    expect(await visit('/sitemap.xml')).toContain('/kategori/kopi</loc>')

    await json(await api(`entries/${newest.id}/unpublish`, 'POST', { expectedRevision: newest.revision }))
    expect(titles(await visit('/kategori/kopi'))).toEqual(['lama'])
    expect(await visit('/kategori/teh')).toContain('Judul teh.')
    await visit('/kategori/tidak-ada', 404)
  })

  it('says so when a category has no articles, and hides a draft category', async () => {
    await category('kosong')
    expect(await visit('/kategori/kosong')).toContain('Belum ada isi.')
    await create('kategori', 'draf', { nama: 'Draf' })
    await visit('/kategori/draf', 404)
    await visit('/kategori/kosong?halaman=2', 404)
  })

  it('pages a large category, reading it once until a write', async () => {
    const kopi = await category('kopi')
    await fill(1000, kopi.id)
    expect(titles(await visit('/kategori/kopi'))).toEqual(names(1000, 977))
    const second = await visit('/kategori/kopi?halaman=2')
    expect(titles(second)).toEqual(names(976, 953))
    expect(links(second)).toEqual(['/kategori/kopi', '/kategori/kopi?halaman=3'])
    expect(titles(await visit('/kategori/kopi?halaman=42'))).toEqual(names(16, 1))
    await visit('/kategori/kopi?halaman=43', 404)
    await inDb(sql => invalidatePublicSettings(sql))
    expect(await rowsRead('/kategori/kopi')).toBeLessThanOrEqual(3200)
    expect(await rowsRead('/kategori/kopi')).toBeLessThanOrEqual(130)
    expect(await rowsRead('/kategori/kopi?halaman=42')).toBeLessThanOrEqual(130)
    expect(await rowsRead('/kategori/kopi?halaman=999', 404)).toBeLessThanOrEqual(15)
  })

  it('stays right when the article type changes', async () => {
    const { definition, schemaVersion } = await json<{ definition: { fields: { name: string; public?: boolean }[] }; schemaVersion: number }>(await api('types/artikel'))
    const hidden = { ...definition, fields: definition.fields.map(field => field.name === 'ringkasan' ? { ...field, public: false } : field) }
    const { dryRun } = await json<{ dryRun: { baseVersion: number; conflicts: { templates: string[] }[] } }>(await api('types/dry-run', 'POST', hidden))
    expect(dryRun.baseVersion).toBe(schemaVersion)
    expect(dryRun.conflicts.flatMap(conflict => conflict.templates)).toContain('kategori-detail')
  })

  it('follows renamed fields of the article through a schema migration', async () => {
    const kopi = await category('kopi')
    await article('satu', { kategori: kopi.id })
    const { definition, schemaVersion } = await json<{ definition: { titleField: string; fields: { name: string }[] }; schemaVersion: number }>(await api('types/artikel'))
    const renames: Record<string, string> = { judul: 'nama', kategori: 'topik' }
    const migration = await json<{ id: number; revision: number }>(await api('migrations', 'POST', {
      formatVersion: 1, type: 'artikel', baseSchemaVersion: schemaVersion,
      definition: { ...definition, titleField: 'nama', fields: definition.fields.map(field => ({ ...field, name: renames[field.name] ?? field.name })) },
      operations: Object.entries(renames).map(([from, to]) => ({ op: 'rename', from, to })),
    }), 201)
    const dryRun = await json<{ failures: unknown[]; token: string; revision: number; baseVersion: number }>(await api(`migrations/${migration.id}/dry-run`, 'POST', {}))
    expect(dryRun.failures).toEqual([])
    await json(await api(`migrations/${migration.id}/activate`, 'POST', { revision: dryRun.revision, expectedSchemaVersion: dryRun.baseVersion, token: dryRun.token }))
    const template = await json<{ published: { layout: unknown } }>(await api('templates/kategori-detail'))
    expect(JSON.stringify(template.published.layout)).toContain('related.artikel.topik')
    expect(titles(await visit('/kategori/kopi'))).toEqual(['satu'])
  })
})

describe('upgrading from 0.4.0', () => {
  /** Takes away what `cms_0018_category_pages` added, changes the site with `prepare`, and upgrades it again. */
  async function upgrade(prepare: (sql: SqlStorage) => void = () => {}) {
    await inDb((sql) => {
      sql.exec("DELETE FROM cms_bindings WHERE pattern = '/kategori/:slug'")
      sql.exec("DELETE FROM cms_template_revisions WHERE template_id = 'kategori-detail'")
      sql.exec("DELETE FROM cms_templates WHERE id = 'kategori-detail'")
      sql.exec("DELETE FROM _migrations WHERE name = 'cms_0018_category_pages'")
      prepare(sql)
      invalidatePublicSettings(sql)
    })
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => applyMigrations(state.storage))
    clearPageCache()
    return inDb(sql => ({
      templates: sql.exec<{ id: string }>("SELECT id FROM cms_templates WHERE type_id = 'kategori'").toArray().map(row => row.id),
      bindings: sql.exec<{ pattern: string }>("SELECT pattern FROM cms_bindings WHERE pattern LIKE '/kategori%'").toArray().map(row => row.pattern),
    }))
  }

  it('adds the category page', async () => {
    const kopi = await category('kopi')
    await article('satu', { kategori: kopi.id })
    expect(await upgrade()).toEqual({ templates: ['kategori-detail'], bindings: ['/kategori/:slug'] })
    expect(titles(await visit('/kategori/kopi'))).toEqual(['satu'])
    // The added template passes the same check as one saved by hand.
    const template = await json<{ revision: number; draft: { layout: unknown } }>(await api('templates/kategori-detail'))
    await json(await api('templates/kategori-detail', 'PUT', {
      document: { formatVersion: 1, id: 'kategori-detail', source: { type: 'kategori', view: 'detail' }, layout: template.draft.layout }, expectedRevision: template.revision,
    }))
  })

  it('leaves an address that is taken', async () => {
    await publish(await create('halaman', 'tentang', { judul: 'T', isi: 'Isi' }))
    await inDb(sql => sql.exec("DELETE FROM cms_bindings WHERE pattern = '/kategori/:slug'"))
    const result = await upgrade((sql) => {
      sql.exec("UPDATE cms_entries SET slug = 'kategori', published_slug = 'kategori' WHERE type_id = 'halaman'")
    })
    expect(result).toEqual({ templates: [], bindings: [] })
    expect(await visit('/kategori')).toContain('Isi')
  })

  it('leaves a template of the owner', async () => {
    const own = async (id: string) => {
      const template = await json<{ revision: number }>(await api('templates', 'POST', { formatVersion: 1, id, source: { type: 'kategori', view: 'detail' }, layout: { type: 'section' } }), 201)
      await json(await api(`templates/${id}/publish`, 'POST', { expectedRevision: template.revision }))
    }
    // The owner's own category pages, on another address.
    expect(await upgrade()).toMatchObject({ bindings: ['/kategori/:slug'] })
    await inDb(sql => { sql.exec("DELETE FROM cms_bindings WHERE pattern = '/kategori/:slug'"); sql.exec("DELETE FROM cms_template_revisions WHERE template_id = 'kategori-detail'"); sql.exec("DELETE FROM cms_templates WHERE id = 'kategori-detail'") })
    await own('topik')
    await json(await api('bindings', 'POST', { pattern: '/topik/:slug', template: 'topik' }), 201)
    expect(await upgrade()).toEqual({ templates: ['topik'], bindings: [] })
  })

  it('leaves a changed category type alone', async () => {
    const result = await upgrade((sql) => {
      sql.exec(`UPDATE cms_schema_revisions SET definition = replace(definition, '"name":"deskripsi"', '"name":"catatan"') WHERE type_id = 'kategori'`)
    })
    expect(result).toEqual({ templates: [], bindings: [] })
  })
})
