// Menus and the home page (docs/cms/SPEC.md §7.3, CMS-18): what the owner saves, what visitors see of it, and what a
// site upgraded from 0.4.0 shows before anything is saved.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import { clearPageCache } from '@/features/cms/pages/cache'
import type { MenuItem, SiteSettings } from '@/features/cms/site/contract'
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
const create = async (type: string, slug: string, data: Record<string, unknown>, parent: number | null = null) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent, data }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const unpublish = (entry: Entry) => api(`entries/${entry.id}/unpublish`, 'POST', { expectedRevision: entry.revision })
const remove = (entry: Entry) => api(`entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE')
const page = async (slug: string, judul: string, parent: number | null = null) => publish(await create('halaman', slug, { judul, isi: `Isi ${judul}` }, parent))
const article = async (slug: string, judul: string) => publish(await create('artikel', slug, { judul, isi: 'Isi' }))
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

/** What an anonymous visitor gets. */
const visit = async (path: string, status = 200) => {
  const response = await call(path)
  expect(response.status).toBe(status)
  return response.text()
}
/** The links of one navigation of the public frame, as `[label, href]`. */
const links = (html: string, label: string) => {
  const nav = new RegExp(`<nav[^>]*aria-label="${label}"[^>]*>(.*?)</nav>`, 's').exec(html)?.[1] ?? ''
  return [...nav.matchAll(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gs)].map(match => [match[2]!.replace(/<[^>]*>/g, ''), match[1]!])
}
const header = async (path = '/') => links(await visit(path), 'Navigasi utama').filter(([label]) => !label!.startsWith('Kelola konten'))
const footer = async (path = '/') => links(await visit(path), 'Menu bawah')

const site = async () => json<SiteSettings>(await api('site'))
const saveMenus = (header: MenuItem[], footerItems: MenuItem[] = []) => api('site/menus', 'PUT', { header, footer: footerItems })
const saveHome = (home: unknown) => api('site/home', 'PUT', { home })
const toEntry = (label: string, entry: Entry, children?: MenuItem[]): MenuItem => ({ label, target: { kind: 'entry', id: entry.id }, ...(children ? { children } : {}) })
const toList = (label: string, type = 'artikel'): MenuItem => ({ label, target: { kind: 'list', type } })
const toUrl = (label: string, url: string): MenuItem => ({ label, target: { kind: 'url', url } })

describe('a site that saved nothing', () => {
  it('shows what it showed before: one header link to the articles and no footer menu', async () => {
    expect(await header()).toEqual([['Catatan', '/']])
    expect(await footer()).toEqual([])
    const settings = await site()
    expect(settings.menus).toEqual({ header: [toList('Catatan')], footer: [] })
    expect(settings.home).toEqual({ kind: 'list', type: 'artikel' })
  })

  it('still shows it after upgrading from 0.4.0', async () => {
    await article('a', 'Artikel A')
    const before = await visit('/')
    await inDb((sql) => {
      sql.exec('DROP TABLE cms_site')
      sql.exec("DELETE FROM _migrations WHERE name = 'cms_0016_site'")
      invalidatePublicSettings(sql)
    })
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => applyMigrations(state.storage))
    clearPageCache()
    expect(await visit('/')).toBe(before)
    await visit('/posts', 404)
  })
})

describe('menus', () => {
  it('lead to entries, lists, and other addresses, with one level of sub-items', async () => {
    const about = await page('tentang', 'Tentang kami')
    const team = await page('tim', 'Tim', about.id)
    const post = await article('halo', 'Halo')
    await json(await saveMenus(
      [toEntry('Tentang', about, [toEntry('Tim kami', team)]), toList('Tulisan'), toEntry('Sapaan', post), toUrl('Instagram', 'https://instagram.com/kami')],
      [toUrl('Surel', 'mailto:halo@contoh.id'), toUrl('Kontak', '/tentang#kontak')],
    ))
    for (const path of ['/', '/posts/halo', '/tentang', '/tidak-ada']) {
      const html = await (await call(path)).text()
      expect(links(html, 'Navigasi utama').slice(0, 5), path).toEqual([
        ['Tentang', '/tentang'], ['Tim kami', '/tentang/tim'], ['Tulisan', '/'], ['Sapaan', '/posts/halo'], ['Instagram', 'https://instagram.com/kami'],
      ])
      expect(links(html, 'Menu bawah'), path).toEqual([['Surel', 'mailto:halo@contoh.id'], ['Kontak', '/tentang#kontak']])
    }
  })

  it('change on the public pages at once, and only when saved', async () => {
    expect(await header()).toEqual([['Catatan', '/']])
    await json(await saveMenus([toUrl('Toko', 'https://toko.contoh.id')]))
    expect(await header()).toEqual([['Toko', 'https://toko.contoh.id']])
    await json(await saveMenus([]))
    expect(await header()).toEqual([])
  })

  it('leave out what is not published, with its sub-items, until it is', async () => {
    const draft = await create('halaman', 'rahasia', { judul: 'Rahasia', isi: 'Isi' })
    const open = await page('buka', 'Buka')
    await json(await saveMenus([toEntry('Rahasia', draft, [toEntry('Anak', open)]), toEntry('Buka', open, [toEntry('Draf anak', draft)])]))
    const html = await visit('/')
    expect(links(html, 'Navigasi utama').filter(([label]) => label !== 'Kelola konten ↗')).toEqual([['Buka', '/buka']])
    expect(html).not.toContain('Rahasia')
    expect(html).not.toContain('Draf anak')

    const published = await publish(draft)
    expect((await header()).map(([label]) => label)).toEqual(['Rahasia', 'Anak', 'Buka', 'Draf anak'])
    await json(await unpublish(published))
    expect((await header()).map(([label]) => label)).toEqual(['Buka'])
  })

  it('follow a published entry to its new address', async () => {
    const about = await page('tentang', 'Tentang')
    await json(await saveMenus([toEntry('Tentang', about)]))
    expect(await header()).toEqual([['Tentang', '/tentang']])
    const moved = await json<Entry>(await api(`entries/${about.id}`, 'PUT', { expectedRevision: about.revision, slug: 'profil', parent: null, data: about.draft.data }))
    expect(await header()).toEqual([['Tentang', '/tentang']])
    await publish(moved)
    expect(await header()).toEqual([['Tentang', '/profil']])
  })

  it('lose the items of a deleted entry, keeping their sub-items', async () => {
    const about = await page('tentang', 'Tentang')
    const other = await page('lain', 'Lain')
    await json(await saveMenus([toEntry('Tentang', about, [toEntry('Lain', other)]), toList('Tulisan')], [toEntry('Bawah', about)]))
    expect((await remove(about)).status).toBe(200)
    expect((await site()).menus).toEqual({ header: [toEntry('Lain', other), toList('Tulisan')], footer: [] })
    expect(await header()).toEqual([['Lain', '/lain'], ['Tulisan', '/']])
  })

  it('tell the owner what each item points to', async () => {
    const draft = await create('halaman', 'draf', { judul: 'Masih draf', isi: 'Isi' })
    await json(await saveMenus([toEntry('Draf', draft)]))
    const settings = await site()
    expect(settings.entries[draft.id]).toEqual({ title: 'Masih draf', type: 'halaman', typeLabel: 'Halaman', live: false })
    expect(settings.lists).toEqual([{ type: 'artikel', label: 'Artikel' }])
    expect(settings.linkTypes.map(type => type.type)).toEqual(['artikel', 'halaman'])
    expect(settings.pageTypes.map(type => type.type)).toEqual(['halaman'])
  })

  it('refuse what they cannot show', async () => {
    const about = await page('tentang', 'Tentang')
    const deep = [toEntry('A', about, [toEntry('B', about, [toEntry('C', about)])])]
    const cases: [MenuItem[], string][] = [
      [[toUrl('X', 'javascript:alert(1)')], 'Alamat “X” harus diawali https://, mailto:, tel:, atau “/”.'],
      [[toUrl('X', '//jahat.example')], 'Alamat “X” harus diawali https://, mailto:, tel:, atau “/”.'],
      [[toUrl('  ', '/a')], 'Nama di menu wajib diisi.'],
      [[toUrl('x'.repeat(61), '/a')], 'Nama di menu paling panjang 60 karakter.'],
      [deep, 'Submenu hanya satu tingkat.'],
      [[{ label: 'X', target: { kind: 'entry', id: 999 } }], 'Konten yang dituju “X” sudah tidak ada.'],
      [[toList('X', 'kategori')], 'Daftar yang dituju “X” tidak ada di situs.'],
      [Array.from({ length: 31 }, (_, i) => toUrl(`T${i}`, '/a')), 'Satu menu paling banyak berisi 30 tautan.'],
    ]
    for (const [items, message] of cases) expect(await json(await saveMenus(items), 400)).toEqual({ error: message })
    expect((await api('site/menus', 'PUT', { header: [] })).status).toBe(400)
    expect((await site()).menus.header).toEqual([toList('Catatan')])
  })

  it('are for admins only', async () => {
    expect((await call('/api/admin/site')).status).toBe(401)
    expect((await call('/api/admin/site/menus', { method: 'PUT', body: { header: [], footer: [] } })).status).toBe(401)
  })
})

const REFUSED = 'Halaman ini dipakai sebagai beranda. Pilih beranda lain dulu.'

describe('the home page', () => {
  it('can be a published page, while the articles stay at /posts', async () => {
    await article('halo', 'Artikel pertama')
    const about = await page('tentang', 'Tentang kami')
    await json(await saveHome({ kind: 'page', id: about.id }))

    const home = await visit('/')
    expect(home).toContain('Isi Tentang kami')
    expect(home).not.toContain('Artikel pertama')
    expect(home).toContain('<title>Ruang</title>')
    const list = await visit('/posts')
    expect(list).toContain('Artikel pertama')
    expect(list).toContain('<title>Artikel · Ruang</title>')
    // The link that led to the articles still does.
    expect(await header()).toEqual([['Catatan', '/posts']])
    await json(await saveMenus([toEntry('Tentang', about), toList('Tulisan')]))
    expect(await header()).toEqual([['Tentang', '/'], ['Tulisan', '/posts']])

    await json(await saveHome({ kind: 'list', type: 'artikel' }))
    expect(await visit('/')).toContain('Artikel pertama')
    expect(await header()).toEqual([['Tentang', '/tentang'], ['Tulisan', '/']])
  })

  it('cannot be unpublished or deleted until another one is chosen', async () => {
    const about = await page('tentang', 'Tentang')
    await json(await saveHome({ kind: 'page', id: about.id }))
    expect(await json(await unpublish(about), 409)).toEqual({ error: REFUSED })
    expect(await json(await remove(about), 409)).toEqual({ error: REFUSED })
    expect(await visit('/')).toContain('Isi Tentang')

    await json(await saveHome({ kind: 'list', type: 'artikel' }))
    const taken = await json<Entry>(await unpublish(about))
    expect((await remove(taken)).status).toBe(200)
  })

  it('shows the published version of the page, never a newer draft', async () => {
    const about = await page('tentang', 'Tentang')
    await json(await saveHome({ kind: 'page', id: about.id }))
    await json(await api(`entries/${about.id}`, 'PUT', { expectedRevision: about.revision, slug: 'tentang', parent: null, data: { judul: 'Tentang', isi: 'Rahasia draf' } }))
    expect(await visit('/')).not.toContain('Rahasia draf')
  })

  it('refuses a draft, an entry that is not a page, and a list the site does not have', async () => {
    const draft = await create('halaman', 'draf', { judul: 'Draf', isi: 'Isi' })
    const post = await article('halo', 'Halo')
    const cases: [unknown, string][] = [
      [{ kind: 'page', id: draft.id }, 'Terbitkan halaman itu dulu.'],
      [{ kind: 'page', id: post.id }, 'Pilih halaman yang ada.'],
      [{ kind: 'page', id: 999 }, 'Pilih halaman yang ada.'],
      [{ kind: 'list', type: 'kategori' }, 'Daftar itu tidak ada di situs.'],
      [null, 'Pilih isi beranda.'],
    ]
    for (const [home, message] of cases) expect(await json(await saveHome(home), 400)).toEqual({ error: message })
    expect((await site()).home).toEqual({ kind: 'list', type: 'artikel' })
  })

  it('leaves an address the owner already uses alone', async () => {
    // A page at /posts can only be left from before that address was reserved.
    const old = await page('lama', 'Halaman bernama posts')
    await inDb(sql => sql.exec("UPDATE cms_entries SET slug = 'posts', published_slug = 'posts' WHERE id = ?", old.id))
    const about = await page('tentang', 'Tentang')
    await article('halo', 'Artikel pertama')
    await json(await saveHome({ kind: 'page', id: about.id }))
    expect(await visit('/posts')).toContain('Isi Halaman bernama posts')
    // The articles have no address of their own: their link is left out rather than pointing elsewhere.
    await json(await saveMenus([toList('Tulisan'), toUrl('Lain', '/lain')]))
    expect(await header()).toEqual([['Lain', '/lain']])
  })
})

describe('the preview', () => {
  it('shows unsaved menus and home page, to admins, without changing the site', async () => {
    const about = await page('tentang', 'Tentang kami')
    const response = await api('site/preview', 'POST', { menus: { header: [toUrl('Calon', '/calon')], footer: [] }, home: { kind: 'page', id: about.id } })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const html = await response.text()
    expect(links(html, 'Navigasi utama')[0]).toEqual(['Calon', '/calon'])
    expect(html).toContain('Isi Tentang kami')
    expect(html).toContain('<base target="_blank"')
    expect(await header()).toEqual([['Catatan', '/']])
    expect(await visit('/')).not.toContain('Isi Tentang kami')
    expect((await call('/api/admin/site/preview', { method: 'POST', body: {} })).status).toBe(401)
  })
})

describe('reading', () => {
  it('reads the menus from memory until something is written', async () => {
    const about = await page('tentang', 'Tentang')
    await json(await saveMenus([toEntry('Tentang', about), toList('Tulisan')], [toEntry('Bawah', about)]))
    const rowsOfFrame = async () => {
      const cursors: { rowsRead: number; query: string }[] = []
      let restore = () => {}
      await inDb((sql) => {
        const exec = sql.exec
        sql.exec = ((query: string, ...params: unknown[]) => {
          const cursor = exec.call(sql, query, ...params)
          cursors.push(Object.assign(cursor, { query }))
          return cursor
        }) as typeof sql.exec
        restore = () => { sql.exec = exec }
      })
      await visit('/tidak-ada', 404)
      return inDb(() => { restore(); return cursors.filter(cursor => cursor.query.includes('cms_site')).length })
    }
    await rowsOfFrame()
    expect(await rowsOfFrame()).toBe(0)
  })
})
