// The installable app (SPEC "Phase 5", PWA): which answers are kept offline, the dynamic manifest, and the company
// logo (upload, serving, removal) that becomes the app icon.
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { call, ORIGIN } from '../../../tests/helpers'
import { evicted, groupOf } from './app/offline-keys'
import { LOGO_SIZES } from './contract'
import { manifestOf, pngSize } from './logo'
import { api, company, type Session } from './test-kit'

/** The first 24 bytes of a PNG of `width`×`height` (all the route reads), padded. */
function png(width: number, height = width): Uint8Array {
  const bytes = new Uint8Array(64)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

function uploadLogo(session: Session, sizes: Record<string, number> = LOGO_SIZES) {
  const form = new FormData()
  for (const [name, size] of Object.entries(sizes)) form.set(name, new File([png(size) as Uint8Array<ArrayBuffer>], `${name}.png`, { type: 'image/png' }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/ruangtim/logo/upload`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: session.cookie }, body: form }))
}

type Manifest = ReturnType<typeof manifestOf>
const manifest = async () => {
  const response = await call('/manifest.webmanifest')
  expect(response.headers.get('content-type')).toContain('application/manifest+json')
  return response.json<Manifest>()
}

describe('offline copy', () => {
  it('keeps the layout, the boards, and the chats, and nothing else', () => {
    expect(groupOf('/api/ruangtim/me')).toEqual({ group: '/api/ruangtim/me', max: 1 })
    expect(groupOf('/api/ruangtim/rooms/4/board')).toEqual({ group: 'board', max: 3 })
    expect(groupOf('/api/ruangtim/conversations/9/messages')).toEqual({ group: 'messages', max: 10 })
    expect(groupOf('/api/ruangtim/rooms/4')).toMatchObject({ group: 'room' })
    for (const key of ['/api/ruangtim/cards/3', '/api/ruangtim/rooms/4/board?x=1', '/api/ruangtim/reports', '/api/auth/me', '/api/ruangtim/rooms?tab=all']) {
      expect(groupOf(key)).toBeNull()
    }
  })

  it('evicts the oldest of a group beyond its limit, never the one just saved', () => {
    const entries = [{ key: 'a', at: 1 }, { key: 'b', at: 3 }, { key: 'c', at: 2 }, { key: 'new', at: 0 }]
    expect(evicted(entries, 'new', 3)).toEqual(['a'])
    expect(evicted(entries, 'new', 1)).toEqual(['b', 'c', 'a'])
    expect(evicted(entries, 'new', 10)).toEqual([])
  })
})

describe('app identity', () => {
  it('reads PNG sizes and refuses other bytes', () => {
    expect(pngSize(png(192))).toEqual({ width: 192, height: 192 })
    expect(pngSize(new TextEncoder().encode('GIF89a not a png at all, padded out'))).toBeNull()
  })

  it('names the app after the company, or its short name, with the default icons until a logo is uploaded', async () => {
    const people = await company()
    expect(manifestOf({}).name).toBe('Ruang Tim')
    expect((await api(people.owner, '/api/admin/ruangtim/company', 'POST', { name: 'CV Karya Bangun Nusantara', timeZone: 'Asia/Jakarta' })).status).toBe(200)
    let app = await manifest()
    expect(app).toMatchObject({ name: 'CV Karya Bangun Nusantara', short_name: 'CV Karya Bangun Nusantara', start_url: '/app', display: 'standalone' })
    expect(app.icons.map(icon => icon.src)).toEqual(['/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png'])
    expect((await api(people.owner, '/api/admin/settings/ruangtim-app', 'PUT', { changes: { 'ruangtim.appShortName': 'Karya' } })).status).toBe(200)
    app = await manifest()
    expect(app.short_name).toBe('Karya')
    expect((await api(people.owner, '/api/admin/settings/ruangtim-app', 'PUT', { changes: { 'ruangtim.appShortName': 'Terlalu panjang sekali' } })).status).toBe(422)
  })

  it('lets admins upload the logo as checked PNGs, serves it publicly, and removes it', async () => {
    const people = await company()
    expect((await uploadLogo(people.manager)).status).toBe(403)
    expect((await uploadLogo(people.owner, { ...LOGO_SIZES, 'icon-512': 256 })).status).toBe(400)
    const { 'apple-180': _, ...missing } = LOGO_SIZES
    expect((await uploadLogo(people.owner, missing)).status).toBe(400)

    const uploaded = await uploadLogo(people.admin)
    expect(uploaded.status).toBe(200)
    const { version } = await uploaded.json<{ version: number }>()
    expect(version).toBeGreaterThan(0)
    const app = await manifest()
    expect(app.icons.map(icon => icon.src)).toEqual([192, 512].map(size => `/logo/icon-${size}.png?v=${version}`).concat(`/logo/maskable-512.png?v=${version}`))
    const served = await call(`/logo/icon-192.png?v=${version}`)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(pngSize(new Uint8Array(await served.arrayBuffer()))).toEqual({ width: 192, height: 192 })
    expect((await call('/logo/other.png')).status).toBe(404)

    // The /app shell carries the marker for the service worker, the manifest, and the logo as the apple icon.
    const shell = await (await call('/app', { cookie: people.member.cookie })).text()
    expect(shell).toContain('<meta name="ruangtim-shell" content="app"')
    expect(shell).toContain('<link rel="manifest" href="/manifest.webmanifest"')
    expect(shell).toContain(`/logo/apple-180.png?v=${version}`)
    expect(shell).not.toContain(people.member.name)

    expect((await api(people.manager, '/api/admin/ruangtim/logo', 'DELETE')).status).toBe(403)
    expect((await api(people.owner, '/api/admin/ruangtim/logo', 'DELETE')).status).toBe(200)
    expect((await manifest()).icons[0]!.src).toBe('/icons/icon-192.png')
    expect((await call('/logo/icon-192.png')).status).toBe(404)
  })
})
