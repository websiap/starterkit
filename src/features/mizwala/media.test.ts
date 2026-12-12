import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, cookieOf, ORIGIN } from '../../../tests/helpers'
import type { MediaList, Screen, SlideRow, Snapshot } from './contract'
import { PART_SIZE } from './lib/media'
import { parseRange } from './media-http'

const part = (cookie: string, id: string, n: number, bytes: Uint8Array) => {
  const form = new FormData()
  form.set('part', String(n))
  form.set('file', new File([bytes as Uint8Array<ArrayBuffer>], 'part.bin'))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/mizwala/media/${id}/parts`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
const bytes = (length: number, seed = 1) => Uint8Array.from({ length }, (_, i) => (i * 31 + seed) % 251)

/** Uploads `data` as `mime` through the whole protocol (parts sent in reverse order) and returns the media id. */
async function uploadFile(cookie: string, data: Uint8Array, mime = 'image/jpeg', name = 'poster.jpg') {
  const start = await call('/api/admin/mizwala/media', { method: 'POST', cookie, body: { name, mime, size: data.length } })
  expect(start.status).toBe(201)
  const { id, parts, partSize } = await start.json<{ id: string; parts: number; partSize: number }>()
  const etags = []
  for (let n = parts; n >= 1; n--) {
    const response = await part(cookie, id, n, data.slice((n - 1) * partSize, n * partSize))
    expect(response.status).toBe(200)
    etags.push(await response.json<{ part: number; etag: string }>())
  }
  const done = await call(`/api/admin/mizwala/media/${id}/complete`, { method: 'POST', cookie, body: { parts: etags } })
  expect(done.status).toBe(200)
  return id
}

async function pairedTv(cookie: string) {
  const pair = await call('/api/tv/pair', { method: 'POST', body: {} })
  const { code } = await pair.json<{ code: string }>()
  expect((await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code, name: 'TV' } })).status).toBe(201)
  return cookieOf(pair)
}

describe('media upload', () => {
  it('uploads a file in parts in any order, and serves it whole and by range', async () => {
    const { cookie } = await bootstrapAdmin()
    const data = bytes(PART_SIZE + 12_345)
    const id = await uploadFile(cookie, data, 'video/mp4', 'kajian.mp4')
    const list = await (await call('/api/admin/mizwala/media', { cookie })).json<MediaList>()
    expect(list.media).toMatchObject([{ id, kind: 'video', name: 'kajian.mp4', size: data.length, ready: true, slides: 0 }])
    expect(list.usedBytes).toBe(data.length)
    expect(list.budgetBytes).toBe(2000 * 1024 * 1024)

    const whole = await call(`/api/admin/mizwala/media/${id}/file`, { cookie })
    expect(whole.headers.get('Cache-Control')).toContain('immutable')
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(data)
    const ranged = await call(`/api/admin/mizwala/media/${id}/file`, { cookie, headers: { Range: `bytes=${PART_SIZE - 2}-${PART_SIZE + 1}` } })
    expect(ranged.status).toBe(206)
    expect(ranged.headers.get('Content-Range')).toBe(`bytes ${PART_SIZE - 2}-${PART_SIZE + 1}/${data.length}`)
    expect([...new Uint8Array(await ranged.arrayBuffer())]).toEqual([...data.slice(PART_SIZE - 2, PART_SIZE + 2)])
    expect((await call(`/api/admin/mizwala/media/${id}/file`, { cookie, headers: { Range: `bytes=${data.length}-` } })).status).toBe(416)
  }, 30_000) // moves more than 10 MB through the Worker: slow on a busy machine

  it('refuses unknown types, oversized files, wrong part sizes, and an incomplete list of parts', async () => {
    const { cookie } = await bootstrapAdmin()
    const start = (body: unknown) => call('/api/admin/mizwala/media', { method: 'POST', cookie, body })
    expect((await start({ name: 'a.gif', mime: 'image/gif', size: 10 })).status).toBe(400)
    expect((await start({ name: 'a.jpg', mime: 'image/jpeg', size: 16 * 1024 * 1024 })).status).toBe(400)
    const opened = await start({ name: 'v.mp4', mime: 'video/mp4', size: PART_SIZE + 10 })
    const { id } = await opened.json<{ id: string }>()
    expect((await part(cookie, id, 1, bytes(100))).status).toBe(400)
    expect((await part(cookie, id, 3, bytes(10))).status).toBe(400)
    const last = await (await part(cookie, id, 2, bytes(10))).json<{ part: number; etag: string }>()
    const incomplete = await call(`/api/admin/mizwala/media/${id}/complete`, { method: 'POST', cookie, body: { parts: [last] } })
    expect(incomplete.status).toBe(400)
    expect((await incomplete.json<{ error: string }>()).error).toBe('Bagian belum terunggah: 1.')
    expect((await call(`/api/admin/mizwala/media/${id}/file`, { cookie })).status).toBe(404)
  })

  it('cancels an unfinished upload and frees its room', async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await (await call('/api/admin/mizwala/media', { method: 'POST', cookie, body: { name: 'v.mp4', mime: 'video/mp4', size: 5000 } })).json<{ id: string }>()
    expect((await (await call('/api/admin/mizwala/media', { cookie })).json<MediaList>()).usedBytes).toBe(5000)
    expect((await call(`/api/admin/mizwala/media/${id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await (await call('/api/admin/mizwala/media', { cookie })).json<MediaList>()).usedBytes).toBe(0)
    expect((await part(cookie, id, 1, bytes(5000))).status).toBe(404)
  })

  it('keeps within the budget, counting unfinished uploads', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/settings/media', { method: 'PUT', cookie, body: { changes: { 'mizwala.mediaBudgetMb': 100 } } })).status).toBe(200)
    const start = (size: number) => call('/api/admin/mizwala/media', { method: 'POST', cookie, body: { name: 'v.mp4', mime: 'video/mp4', size } })
    expect((await start(90 * 1024 * 1024)).status).toBe(201)
    const refused = await start(20 * 1024 * 1024)
    expect(refused.status).toBe(413)
    expect((await refused.json<{ error: string }>()).error).toMatch(/tersisa 10 MB dari 100 MB/)
  })

  it('is for admins only', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie)
    expect((await call('/api/admin/mizwala/media', { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/mizwala/media', { method: 'POST', cookie: member, body: { name: 'a.jpg', mime: 'image/jpeg', size: 10 } })).status).toBe(403)
  })
})

describe('slides', () => {
  it('validates slides, checks media kinds, orders them, and blocks deleting used media', async () => {
    const { cookie } = await bootstrapAdmin()
    const image = await uploadFile(cookie, bytes(2048))
    const add = (body: Record<string, unknown>) => call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { durationS: 10, ...body } })
    const error = async (response: Response) => (await response.json<{ error: string }>()).error
    expect(await error(await add({ type: 'image' }))).toBe('Pilih gambar.')
    expect(await error(await add({ type: 'video', mediaId: image, durationS: null }))).toBe('Pilih file video.')
    expect(await error(await add({ type: 'youtube', url: 'https://example.com/x' }))).toBe('Tautan YouTube tidak dikenali.')
    expect(await error(await add({ type: 'text', title: 'Info', durationS: 3 }))).toBe('Durasi 5–600 detik.')
    expect(await error(await add({ type: 'text', title: 'Info', schedule: { start: '08:00' } }))).toMatch(/jam mulai dan jam selesai/)

    await add({ type: 'image', mediaId: image })
    await add({ type: 'text', title: 'Kerja bakti', body: 'Ahad pagi', schedule: { days: [0, 6], from: '2026-12-01', until: '2026-12-31' } })
    const { slides } = await (await add({ type: 'youtube', url: 'https://youtu.be/dQw4w9WgXcQ', enabled: false })).json<{ slides: SlideRow[] }>()
    expect(slides.map(slide => [slide.type, slide.mediaName, slide.enabled])).toEqual([['image', 'poster.jpg', true], ['text', null, true], ['youtube', null, false]])
    expect(slides[1].schedule).toEqual({ from: '2026-12-01', until: '2026-12-31', days: [0, 6], start: null, end: null })

    const ids = slides.map(slide => slide.id)
    const reordered = await call('/api/admin/mizwala/slides/order', { method: 'PUT', cookie, body: { ids: [ids[2], ids[0], ids[1]] } })
    expect((await reordered.json<{ slides: SlideRow[] }>()).slides.map(slide => slide.id)).toEqual([ids[2], ids[0], ids[1]])
    expect((await call('/api/admin/mizwala/slides/order', { method: 'PUT', cookie, body: { ids: [ids[0]] } })).status).toBe(409)

    expect((await call(`/api/admin/mizwala/media/${image}`, { method: 'DELETE', cookie })).status).toBe(409)
    expect((await call(`/api/admin/mizwala/slides/${ids[0]}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/mizwala/media/${image}`, { method: 'DELETE', cookie })).status).toBe(200)
  })

  it('reach screens with a manifest of the files they use, which the screen may download', async () => {
    const { cookie } = await bootstrapAdmin()
    const screen = await pairedTv(cookie)
    const image = await uploadFile(cookie, bytes(3000))
    await uploadFile(cookie, bytes(500), 'image/png', 'unused.png')
    await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'image', mediaId: image, durationS: 8 } })
    await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'text', title: 'Off', durationS: 8, enabled: false } })
    const snapshot = await (await call('/api/tv/snapshot', { cookie: screen })).json<Snapshot>()
    expect(snapshot.slides).toMatchObject([{ type: 'image', mediaId: image, durationS: 8 }])
    expect(snapshot.media).toEqual([{ id: image, kind: 'image', mime: 'image/jpeg', size: 3000, durationS: null }])
    const file = await call(`/api/tv/media/${image}`, { cookie: screen })
    expect(file.status).toBe(200)
    expect((await file.arrayBuffer()).byteLength).toBe(3000)
    expect((await call(`/api/tv/media/${image}`)).status).toBe(404)
    expect((await call(`/api/tv/media/${image}`, { cookie })).status).toBe(200)
    const { screens } = await (await call('/api/admin/mizwala/screens', { cookie })).json<{ screens: Screen[] }>()
    await call(`/api/admin/mizwala/screens/${screens[0].id}`, { method: 'PATCH', cookie, body: { revoked: true } })
    expect((await call(`/api/tv/media/${image}`, { cookie: screen })).status).toBe(404)
  })
})

describe('range header', () => {
  it('reads the forms video elements send', () => {
    expect(parseRange(null, 100)).toBeNull()
    expect(parseRange('bytes=0-', 100)).toEqual({ offset: 0, length: 100 })
    expect(parseRange('bytes=10-19', 100)).toEqual({ offset: 10, length: 10 })
    expect(parseRange('bytes=90-200', 100)).toEqual({ offset: 90, length: 10 })
    expect(parseRange('bytes=-30', 100)).toEqual({ offset: 70, length: 30 })
    for (const bad of ['bytes=100-', 'bytes=20-10', 'items=0-1', 'bytes=-']) expect(parseRange(bad, 100)).toBe('invalid')
  })
})
