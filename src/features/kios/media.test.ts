import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { MESSAGES } from './contract'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

// Copied from shopkit's foundation.test.ts, with GIF added.
const bytes = (text: string, size = 24) => new Uint8Array([...text].map((c) => c.charCodeAt(0)).concat(Array(size).fill(1)))
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0)), Array(16).fill(1)))
const GIF = bytes('GIF89a')
const PNG = new Uint8Array([0x89, ...'PNG'].map((c) => (typeof c === 'number' ? c : c.charCodeAt(0))).concat(Array(24).fill(1)))
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(24).fill(1)])

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

function upload(data: Uint8Array, cookie = admin, type = 'image/webp') {
  const form = new FormData()
  form.append('file', new File([data as Uint8Array<ArrayBuffer>], 'x', { type }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/kios/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}

describe('image upload', () => {
  it('stores JPG, PNG, WebP, and GIF under a random key and serves them with a long cache', async () => {
    for (const [data, kind, type] of [[WEBP, 'webp', 'image/webp'], [GIF, 'gif', 'image/gif'], [PNG, 'png', 'image/png'], [JPG, 'jpg', 'image/jpeg']] as const) {
      // The declared type is ignored: the bytes decide.
      const response = await upload(data, admin, 'application/octet-stream')
      expect(response.status, kind).toBe(201)
      const { key } = await response.json<{ key: string }>()
      expect(key).toMatch(new RegExp(`^m-[0-9a-f]{32}\\.${kind}$`))
      const served = await call(`/media/${key}`)
      expect(served.status).toBe(200)
      expect(served.headers.get('content-type')).toBe(type)
      expect(served.headers.get('cache-control')).toContain('immutable')
      expect(served.headers.get('x-content-type-options')).toBe('nosniff')
      expect(new Uint8Array(await served.arrayBuffer())).toEqual(data)
      await env.FILES.delete(key)
    }
  })

  it('refuses what is not an image, too large, or not multipart, with its message', async () => {
    const svg = await upload(new TextEncoder().encode('<svg onload=alert(1)>'), admin, 'image/png')
    expect(svg.status).toBe(415)
    expect(await svg.json()).toEqual({ error: MESSAGES.imageType })
    const large = await upload(new Uint8Array(2 * 1024 * 1024 + 10).fill(0xff))
    expect(large.status).toBe(413)
    expect(await large.json()).toEqual({ error: MESSAGES.imageTooLarge })
    expect((await call('/api/admin/kios/media', { method: 'POST', cookie: admin, body: {} })).status).toBe(415)
  })

  it('takes uploads from admins only (TC-20)', async () => {
    expect((await upload(WEBP, '')).status).toBe(401)
    expect((await upload(WEBP, await accountSession(admin, 'anggota'))).status).toBe(403)
  })

  it('answers 404 for an unknown or malformed key', async () => {
    expect((await call('/media/m-00000000000000000000000000000000.webp')).status).toBe(404)
    expect((await call('/media/..%2Fsecret')).status).toBe(404)
    expect((await call('/media/d-00000000000000000000000000000000')).status).toBe(404)
  })
})
