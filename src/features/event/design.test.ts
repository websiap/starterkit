import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EventDesign, EventDetail, OrganizerDesign } from './contract'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

/** The smallest bytes each kind is recognised by. */
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0)), Array(16).fill(1)))
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(16).fill(2)])

function upload(path: string, bytes: Uint8Array, cookie = admin, type = 'image/webp') {
  const form = new FormData()
  form.append('file', new File([bytes as Uint8Array<ArrayBuffer>], 'x', { type }))
  return exports.default.fetch(new Request(ORIGIN + path, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
/** R2 keeps files between tests (the database does not): tests look at what changed since they began. */
let before = new Set<string>()
beforeEach(async () => { before = new Set((await env.FILES.list()).objects.map((o) => o.key)) })
const keys = async () => (await env.FILES.list()).objects.map((o) => o.key).filter((k) => !before.has(k)).sort()
const design = async (id: number) => (await (await call(`/api/acara/${id}`, { cookie: admin })).json<EventDetail>())

async function setUp(title = 'Pameran') {
  const event = await (await call('/api/admin/acara', { method: 'POST', cookie: admin, body: { title, kind: 'single', timezone: 'Asia/Jakarta', starts_at: '2030-05-01T19:00' } })).json<EventDetail>()
  await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { description: 'Pameran karya.\n\nGratis untuk umum.' } })
  await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'live' } })
  return event
}

describe('event images', () => {
  it('stores covers and gallery photos in R2, serves them, and deletes what nothing uses', async () => {
    const event = await setUp()
    const first = await (await upload(`/api/admin/acara/${event.id}/sampul`, WEBP)).json<{ key: string }>()
    expect(first.key).toMatch(/^m-[0-9a-f]{32}\.webp$/)
    const served = await call(`/media/${first.key}`)
    expect(served.headers.get('content-type')).toBe('image/webp')
    expect(served.headers.get('cache-control')).toContain('immutable')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(WEBP)

    // A new cover replaces the old file.
    const second = await (await upload(`/api/admin/acara/${event.id}/sampul`, PNG)).json<{ key: string }>()
    expect(second.key.endsWith('.png')).toBe(true)
    expect(await keys()).toEqual([second.key])
    expect((await design(event.id)).cover_key).toBe(second.key)

    const a = await (await upload(`/api/admin/acara/${event.id}/galeri`, WEBP)).json<{ key: string }>()
    const b = await (await upload(`/api/admin/acara/${event.id}/galeri`, WEBP)).json<{ key: string }>()
    expect((await design(event.id)).design.gallery).toEqual([a.key, b.key])

    // A duplicate shares the images: deleting the original keeps them, deleting both removes them.
    const copy = await (await call(`/api/admin/acara/${event.id}/duplikat`, { method: 'POST', cookie: admin })).json<EventDetail>()
    expect(copy.cover_key).toBe(second.key)
    const saved = (await design(event.id)).design
    expect((await call(`/api/admin/acara/${event.id}/desain`, { method: 'PUT', cookie: admin, body: { ...saved, gallery: [b.key] } })).status).toBe(200)
    expect(await keys()).toContain(a.key) // the copy still shows it
    expect((await call(`/api/admin/acara/${copy.id}/media/${a.key}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await keys()).not.toContain(a.key)
    await call(`/api/admin/acara/${event.id}/status`, { method: 'POST', cookie: admin, body: { status: 'draft' } })
    expect((await call(`/api/admin/acara/${event.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await keys()).toEqual([b.key, second.key].sort())
    expect((await call(`/api/admin/acara/${copy.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await keys()).toEqual([])
  })

  it('refuses what is not an image, too large, or not multipart', async () => {
    const event = await setUp()
    expect((await upload(`/api/admin/acara/${event.id}/sampul`, new TextEncoder().encode('<svg onload=alert(1)>'), admin, 'image/png')).status).toBe(415)
    expect((await upload(`/api/admin/acara/${event.id}/sampul`, new Uint8Array(2 * 1024 * 1024 + 10).fill(0xff))).status).toBe(413)
    expect((await call(`/api/admin/acara/${event.id}/sampul`, { method: 'POST', cookie: admin, body: {} })).status).toBe(415)
    expect((await upload('/api/admin/acara/999/sampul', WEBP)).status).toBe(404)
    expect(await keys()).toEqual([])
    expect((await call('/media/m-00000000000000000000000000000000.webp')).status).toBe(404)
    expect((await call('/media/..%2Fsecret')).status).toBe(404)
  })
})

describe('event design', () => {
  it('validates and renders the design, with a draft for staff previews', async () => {
    const event = await setUp()
    const put = (body: unknown) => call(`/api/admin/acara/${event.id}/desain`, { method: 'PUT', cookie: admin, body })
    const sections = [{ id: 'faq', visible: true }, { id: 'description', visible: true }, { id: 'location', visible: false }, { id: 'gallery', visible: true }]
    const good: EventDesign = { accent: '#E11D48', layout: 'focus', sections: sections as EventDesign['sections'], faq: [{ question: 'Boleh bawa anak?', answer: 'Boleh.' }], gallery: [] }
    expect((await put({ ...good, accent: 'red' })).status).toBe(400)
    expect((await put({ ...good, sections: sections.slice(1) })).status).toBe(400)
    expect((await put({ ...good, faq: [{ question: '', answer: 'x' }] })).status).toBe(400)
    expect((await put({ ...good, gallery: ['m-11111111111111111111111111111111.webp'] })).status).toBe(409)
    expect((await put(good)).status).toBe(200)
    expect((await design(event.id)).design).toMatchObject({ accent: '#e11d48', layout: 'focus' })

    const html = await (await call(`/acara/${event.slug}`)).text()
    expect(html).toContain('--primary: #e11d48')
    expect(html.indexOf('Boleh bawa anak?')).toBeLessThan(html.indexOf('Tentang acara'))
    expect(html).not.toContain('Buka peta')
    expect(html).toContain('max-w-2xl')

    // A draft only changes the page for signed-in staff previewing.
    const draft = encodeURIComponent(JSON.stringify({ ...good, accent: '#1d4ed8', faq: [] }))
    expect(await (await call(`/acara/${event.slug}?pratinjau&desain=${draft}`)).text()).toContain('--primary: #e11d48')
    const staff = await (await call(`/acara/${event.slug}?pratinjau&desain=${draft}`, { cookie: admin })).text()
    expect(staff).toContain('--primary: #1d4ed8')
    expect(staff).not.toContain('Boleh bawa anak?')
  })

  it('sets SEO title, description, and indexing', async () => {
    const event = await setUp()
    await upload(`/api/admin/acara/${event.id}/sampul`, WEBP)
    let html = await (await call(`/acara/${event.slug}`)).text()
    expect(html).toContain('<title>Pameran · ')
    expect(html).toMatch(/og:image" content="http:\/\/example\.com\/media\/m-[0-9a-f]{32}\.webp"/)
    expect(await (await call('/sitemap.xml')).text()).toContain(`/acara/${event.slug}`)

    const detail = await design(event.id)
    await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...detail.settings, seo_title: 'Pameran Seni Jogja 2030', seo_description: 'Karya 40 seniman muda.', seo_index: false } } })
    html = await (await call(`/acara/${event.slug}`)).text()
    expect(html).toContain('<title>Pameran Seni Jogja 2030 · ')
    expect(html).toContain('content="Karya 40 seniman muda."')
    expect(html).toContain('name="robots" content="noindex"')
    expect(await (await call('/sitemap.xml')).text()).not.toContain(`/acara/${event.slug}`)
    expect((await call(`/api/admin/acara/${event.id}`, { method: 'PATCH', cookie: admin, body: { settings: { ...detail.settings, seo_title: 'x'.repeat(71) } } })).status).toBe(400)
  })
})

describe('organizer page', () => {
  it('shows the logo, cover, accent, and past events as set', async () => {
    const logo = await (await upload('/api/admin/penyelenggara/logo', PNG)).json<{ key: string }>()
    expect((await call('/api/admin/penyelenggara', { method: 'PUT', cookie: admin, body: { accent: '#7c3aed', show_past: false } })).status).toBe(200)
    expect(await (await call('/api/admin/penyelenggara', { cookie: admin })).json<OrganizerDesign>()).toEqual({ logo_key: logo.key, cover_key: null, accent: '#7c3aed', show_past: false })
    const html = await (await call('/')).text()
    expect(html).toContain(`/media/${logo.key}`)
    expect(html).toContain('--primary: #7c3aed')
    expect((await call('/api/admin/penyelenggara', { method: 'PUT', cookie: admin, body: { accent: 'blue' } })).status).toBe(400)

    // A second logo replaces the first file; removing it leaves nothing behind.
    const next = await (await upload('/api/admin/penyelenggara/logo', WEBP)).json<{ key: string }>()
    expect(await keys()).toEqual([next.key])
    expect((await call(`/api/admin/penyelenggara/media/${next.key}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await keys()).toEqual([])
    expect((await call('/api/admin/penyelenggara')).status).toBe(401)
  })
})
