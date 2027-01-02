// The built-in article, category, and page types (Phase 3, CMS-07): seeded on a fresh database, served on `/`,
// `/posts/:slug`, and page paths, with the legacy feature gone.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DryRun } from '@/features/cms/content-types/contract'
import type { Entry } from '@/features/cms/entries/contract'
import type { TemplateSummary } from '@/features/cms/templates/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { BUILTIN_TYPES } from './builtin'
import plugin from './plugin'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const html = async (path: string) => (await call(path)).text()
const status = async (path: string) => (await call(path)).status

async function create(type: string, slug: string, data: Record<string, unknown>, parent: number | null = null) {
  return json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent, data }), 201)
}
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))

describe('fresh installation', () => {
  it('starts with the built-in types, published templates, and bindings, and no legacy tables or routes', async () => {
    const types = await json<{ id: string }[]>(await api('types'))
    expect(types.map(type => type.id).sort()).toEqual(['artikel', 'halaman', 'kategori'])
    const templates = await json<TemplateSummary[]>(await api('templates'))
    expect(templates.map(template => [template.id, template.status]).sort()).toEqual([['artikel-daftar', 'published'], ['artikel-detail', 'published'], ['halaman-detail', 'published'], ['kategori-detail', 'published']])
    expect((await json<{ pattern: string }[]>(await api('bindings'))).map(binding => binding.pattern).sort()).toEqual(['/', '/*path', '/kategori/:slug', '/posts/:slug'])

    // The seeded definitions are what activation would store, and the templates fit them: a dry run changes nothing.
    for (const type of BUILTIN_TYPES) {
      const { dryRun } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', type))
      expect(dryRun).toMatchObject({ changes: [], conflicts: [], baseVersion: 1 })
    }

    const tables = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      state.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('posts', 'pages', 'categories')").toArray())
    expect(tables).toEqual([])
    for (const path of ['posts', 'pages', 'categories']) expect((await api(path)).status).toBe(404)
    expect(Object.keys(plugin.rpc ?? {}).filter(name => /Post|Categor|Page\b|PublishedPage/.test(name))).toEqual([])
    expect(await html('/')).toContain('Belum ada isi.')
  })
})

describe('articles and categories', () => {
  it('lists published articles on /, serves /posts/:slug, keeps drafts off the site, and clears a deleted category', async () => {
    const category = await publish(await create('kategori', 'kopi', { nama: 'Kopi & Teh' }))
    const article = await publish(await create('artikel', 'cerita', { judul: 'Judul Uji QX', ringkasan: 'Ringkas', isi: 'Isi <script>alert(1)</script> **tebal**', kategori: category.id }))
    await create('artikel', 'rahasia', { judul: 'Draf QY', isi: 'x' })

    const home = await html('/')
    expect(home).toContain('Judul Uji QX')
    expect(home).toContain('href="/posts/cerita"')
    expect(home).toContain('Kopi &amp; Teh')
    expect(home).not.toContain('Draf QY')
    const detail = await html('/posts/cerita')
    expect(detail).toContain('<h1 class="cms-heading level-1">Judul Uji QX</h1>')
    expect(detail).toContain('&lt;script&gt;')
    expect(detail).not.toContain('<script>alert(')
    expect(await status('/posts/rahasia')).toBe(404)
    expect(await status('/posts/tidak-ada')).toBe(404)

    // A later draft does not reach the site until it is published; unpublishing removes the page.
    const draft = await json<Entry>(await api(`entries/${article.id}`, 'PUT', { expectedRevision: article.revision, slug: 'cerita', parent: null, data: { judul: 'Judul Baru QZ', isi: 'y', kategori: category.id } }))
    expect(await html('/posts/cerita')).not.toContain('Judul Baru QZ')
    const renamed = await publish(draft)
    expect(await html('/posts/cerita')).toContain('Judul Baru QZ')

    // Deleting a category leaves its articles uncategorized (onDelete: clear).
    const deleted = await json<{ cleared: number[] }>(await api(`entries/${category.id}?expectedRevision=${category.revision}`, 'DELETE'))
    expect(deleted.cleared).toEqual([article.id])
    const after = await html('/posts/cerita')
    expect(after).toContain('Judul Baru QZ')
    expect(after).not.toContain('Kopi')
    const current = await json<Entry>(await api(`entries/${article.id}`))
    expect(current.revision).toBeGreaterThan(renamed.revision)
    await json(await api(`entries/${article.id}/unpublish`, 'POST', { expectedRevision: current.revision }))
    expect(await status('/posts/cerita')).toBe(404)
  })
})

describe('pages', () => {
  it('serves the page tree with breadcrumbs, hides pages under a draft ancestor, and refuses taken root slugs', async () => {
    const about = await publish(await create('halaman', 'about', { judul: 'About & company', isi: 'Tentang kami' }))
    const history = await publish(await create('halaman', 'history', { judul: 'Sejarah', isi: '<script>unsafe()</script>' }, about.id))

    const body = await html('/about/history')
    expect(body).toContain('<h1 class="cms-heading level-1">Sejarah</h1>')
    expect(body).toContain('&lt;script&gt;unsafe()&lt;/script&gt;')
    expect(body).toMatch(/cms-breadcrumb[\s\S]*href="\/about">About &amp; company</)
    expect(await html('/about')).toContain('href="/about/history"')
    expect(await status('/history')).toBe(404)
    expect(await status('/about/history/x')).toBe(404)

    // A draft ancestor hides its descendants.
    const aboutNow = await json<Entry>(await api(`entries/${about.id}`))
    await json(await api(`entries/${about.id}/unpublish`, 'POST', { expectedRevision: aboutNow.revision }))
    expect(await status('/about')).toBe(404)
    expect(await status('/about/history')).toBe(404)

    // A page with children cannot be deleted; reserved and taken root slugs are refused.
    const blocked = await api(`entries/${about.id}?expectedRevision=${aboutNow.revision}`, 'DELETE')
    expect(blocked.status).toBe(409)
    expect((await blocked.json<{ blocked: { children: number[] } }>()).blocked.children).toEqual([history.id])
    for (const slug of ['posts', 'admin', 'media']) {
      const refused = await api('types/halaman/entries', 'POST', { slug, parent: null, data: { judul: 'X', isi: 'x' } })
      expect(refused.status).toBe(400)
    }
    expect((await api('types/halaman/entries', 'POST', { slug: 'posts', parent: about.id, data: { judul: 'X', isi: 'x' } })).status).toBe(201)
  })
})
