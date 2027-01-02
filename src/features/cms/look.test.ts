// Appearance, footer, contacts, and the time zone (docs/cms/SPEC.md §7.3, CMS-18).
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import type { SiteSettings } from '@/features/cms/site/contract'
import { contrast, inkOn, onColor, type Look } from '@/features/cms/site/look'
import { invalidatePublicSettings } from '@/features/settings/read'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const publish = async (type: string, slug: string, data: Record<string, unknown>) => {
  const entry = await json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent: null, data }), 201)
  return json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
}
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
const visit = async (path = '/') => (await call(path)).text()
const footerOf = (html: string) => /<footer[\s\S]*?<\/footer>/.exec(html)![0]
const headerOf = (html: string) => /<header[\s\S]*?<\/header>/.exec(html)![0]

const look = async () => (await json<SiteSettings>(await api('site'))).look
const save = async (changes: Partial<Look>) => api('site/look', 'PUT', { ...await look(), ...changes })

describe('a site that saved nothing', () => {
  it('looks as it did, without the link to the admin', async () => {
    const html = await visit()
    expect(headerOf(html)).toContain('ruang<span>.</span>')
    expect(html).not.toContain('Kelola konten')
    expect(footerOf(html)).toContain('<span>Sebuah ruang untuk berbagi cerita.</span>')
    expect(html).toContain('<div class="public-shell">')
    expect(await look()).toEqual({
      name: 'Ruang', accent: '', font: '', footerText: 'Sebuah ruang untuk berbagi cerita.',
      whatsapp: '', email: '', address: '', instagram: '', facebook: '', tiktok: '',
    })
  })
})

describe('the appearance', () => {
  it('shows on every public page at once: name, color, font, text, contacts, and social links', async () => {
    await publish('artikel', 'halo', { judul: 'Halo', isi: 'Isi' })
    await visit('/posts/halo')
    await json(await save({
      name: 'Kopi Lereng', accent: '#8a4b2a', font: 'serif', footerText: 'Disangrai di Sleman.\nSejak 2019.', whatsapp: '6281200000000',
      email: 'halo@kopilereng.example', address: 'Jl. Kaliurang Km 7', instagram: 'https://instagram.com/kopi', tiktok: 'https://tiktok.com/@kopi',
    }))
    for (const path of ['/', '/posts/halo', '/tidak-ada']) {
      const html = await visit(path)
      expect(headerOf(html), path).toContain('kopi lereng')
      expect(html, path).toContain('data-font="serif"')
      expect(html, path).toContain(`--accent:#8a4b2a;--on-accent:#ffffff;--accent-ink:#8a4b2a`)
      const footer = footerOf(html)
      expect(footer, path).toContain('Disangrai di Sleman.')
      expect(footer).toContain('Sejak 2019.')
      expect(footer).toContain('Jl. Kaliurang Km 7')
      expect(footer).toContain('href="mailto:halo@kopilereng.example"')
      expect(footer).toContain('href="https://wa.me/6281200000000"')
      expect(footer).toContain('href="https://instagram.com/kopi"')
      expect(footer).toContain('href="https://tiktok.com/@kopi"')
      expect(footer).not.toContain('Facebook')
    }
    await json(await save({ footerText: '', instagram: '', tiktok: '' }))
    const footer = footerOf(await visit())
    expect(footer).not.toContain('Disangrai')
    expect(footer).not.toContain('Instagram')
  })

  it('keeps text readable on and in the accent color', async () => {
    for (const color of ['#f2c14e', '#ffffff', '#000000', '#296c4e', '#777777', '#ff0000']) {
      expect(contrast(onColor(color), color), color).toBeGreaterThanOrEqual(4.5)
      expect(contrast(inkOn(color), '#fafbf9'), color).toBeGreaterThanOrEqual(4.5)
    }
    await json(await save({ accent: '#f2c14e' }))
    const html = await visit()
    expect(html).toContain('--on-accent:#000000')
    expect(html).toContain(`--accent-ink:${inkOn('#f2c14e')}`)
  })

  it('shows the logo of "Logo & aplikasi" instead of the name', async () => {
    await inDb((sql) => {
      sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('brand.logoVersion', '3', '2027-01-01T00:00:00.000Z')")
      invalidatePublicSettings(sql)
    })
    const html = await visit()
    expect(headerOf(html)).toContain('src="/brand/logo?v=3"')
    expect(headerOf(html)).toContain('alt="Ruang"')
    expect(headerOf(html)).not.toContain('ruang<span>')
  })

  it('writes text as text', async () => {
    await json(await save({ name: '<b>Toko</b>', footerText: '<script>alert(1)</script>', address: '"><img src=x>' }))
    const html = await visit()
    expect(html).not.toContain('<script>alert')
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('<img src=x>')
  })

  it('refuses what would not be safe in the page, and saves nothing', async () => {
    const cases: [Partial<Look>, string, string][] = [
      [{ name: ' ' }, 'name', 'Nama situs wajib diisi.'],
      [{ accent: '#fff;}body{display:none' }, 'accent', 'Pilih warna yang tersedia.'],
      [{ accent: 'red' }, 'accent', 'Pilih warna yang tersedia.'],
      [{ whatsapp: '0812-000' }, 'whatsapp', 'Tulis angka saja, dengan kode negara.'],
      [{ email: 'halo@' }, 'email', 'Alamat email belum lengkap.'],
      [{ instagram: 'javascript:alert(1)' }, 'instagram', 'Alamat harus diawali https://'],
      [{ facebook: 'http://facebook.com/x' }, 'facebook', 'Alamat harus diawali https://'],
    ]
    for (const [changes, field, message] of cases) {
      const body = await json<{ error: string; fields: Record<string, string> }>(await save({ footerText: 'Baru', ...changes }), 400)
      expect(body).toEqual({ error: 'Belum disimpan. Periksa isian yang ditandai.', fields: { [field]: message } })
    }
    expect((await json<{ fields: Record<string, string> }>(await save({ font: 'x' as Look['font'] }), 400)).fields).toHaveProperty('font')
    expect((await look()).footerText).toBe('Sebuah ruang untuk berbagi cerita.')
  })

  it('is previewed before it is saved', async () => {
    const response = await api('site/preview', 'POST', { look: { ...await look(), name: 'Calon', accent: '#1d4ed8', font: 'mono' } })
    const html = await response.text()
    expect(response.status, html).toBe(200)
    expect(html).toContain('calon')
    expect(html).toContain('--accent:#1d4ed8')
    expect(html).toContain('data-font="mono"')
    expect(await visit()).not.toContain('calon')
    expect((await api('site/preview', 'POST', { look: { ...await look(), accent: 'red;}' } })).status).toBe(400)
  })

  it('is for admins only', async () => {
    expect((await call('/api/admin/site/look', { method: 'PUT', body: {} })).status).toBe(401)
  })
})

describe('the time zone', () => {
  /** The publication day the public pages get for an article first published at `instant`. */
  const dayAt = async (id: number, instant: string) => {
    await inDb(sql => sql.exec('UPDATE cms_entries SET first_published_at = ? WHERE id = ?', instant, id))
    const page = await env.DB.get(env.DB.idFromName('main')).cmsResolvePath('/posts/halo') as unknown as { data: { entry: { published_at: string } } }
    return page.data.entry.published_at
  }
  const zone = (value: string) => api('settings/cms-time', 'PUT', { changes: { 'cms.timeZone': value } })

  it('decides the publication day: WIB unless the owner chose WITA or WIT', async () => {
    const { id } = await publish('artikel', 'halo', { judul: 'Halo', isi: 'Isi' })
    // 23.30 WIB is past midnight in the east.
    expect(await dayAt(id, '2027-01-01T16:30:00.000Z')).toBe('2027-01-01')
    await json(await zone('Asia/Makassar'))
    expect(await dayAt(id, '2027-01-01T16:30:00.000Z')).toBe('2027-01-02')
    expect(await dayAt(id, '2027-01-01T15:30:00.000Z')).toBe('2027-01-01')
    await json(await zone('Asia/Jayapura'))
    expect(await dayAt(id, '2027-01-01T15:30:00.000Z')).toBe('2027-01-02')
    expect(await dayAt(id, '2027-01-01T14:59:59.000Z')).toBe('2027-01-01')
    await json(await zone('Asia/Jakarta'))
    expect(await dayAt(id, '2027-01-01T17:00:00.000Z')).toBe('2027-01-02')
    expect(await dayAt(id, '2027-01-01T16:59:59.000Z')).toBe('2027-01-01')
  })
})
