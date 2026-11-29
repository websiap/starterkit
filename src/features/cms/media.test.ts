// The media library: upload checks, references from entries, deletion rules, and public versus admin access (Step 1.3).
import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DryRun } from '@/features/cms/content-types/contract'
import type { Entry } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { database } from '@/server/db'
import { ORIGIN, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])

export function uploadFile(cookie: string, bytes: Uint8Array, name = 'foto.png', type = 'image/png') {
  const form = new FormData()
  form.set('file', new File([bytes.slice().buffer as ArrayBuffer], name, { type }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const uploaded = async () => {
  const response = await uploadFile(admin, PNG)
  expect(response.status, await response.clone().text()).toBe(201)
  return response.json<MediaItem>()
}
const produk = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', public: true },
    { name: 'foto', type: 'image', label: 'Foto', public: true },
    { name: 'scan', type: 'image', label: 'Scan nota' },
  ],
}
async function setup() {
  const { dryRun } = await (await api('types/dry-run', 'POST', produk)).json<{ dryRun: DryRun }>()
  await api('types', 'POST', { definition: produk, expectedSchemaVersion: dryRun.baseVersion })
}

describe('upload', () => {
  it('stores an image by its real type and refuses other files', async () => {
    const before = (await env.MEDIA.list()).objects.length
    const item = await uploaded()
    expect(item).toMatchObject({ fileName: 'foto.png', contentType: 'image/png', size: PNG.length, createdBy: 'owner', uses: 0 })
    expect((await env.MEDIA.list()).objects).toHaveLength(before + 1)

    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>')
    expect((await uploadFile(admin, html, 'foto.jpg', 'image/jpeg')).status).toBe(415)
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    expect((await uploadFile(admin, svg, 'logo.svg', 'image/svg+xml')).status).toBe(415)
    expect((await uploadFile(admin, new Uint8Array(5 * 1024 * 1024 + 1).fill(0xff))).status).toBe(413)
    expect((await env.MEDIA.list()).objects).toHaveLength(before + 1)

    const member = await accountSession(admin)
    expect((await uploadFile(member, PNG)).status).toBe(403)
    expect((await call(`/api/admin/media/${item.id}/file`, { cookie: member })).status).toBe(403)
  })
})

describe('references', () => {
  beforeEach(setup)

  it('serves media publicly only through a published public field, and to admins always', async () => {
    const photo = await uploaded()
    const scan = await uploaded()
    const draft = await (await api('types/produk/entries', 'POST', { slug: 'kopi', parent: null, data: { nama: 'Kopi', foto: photo.id, scan: scan.id } })).json<Entry>()
    expect((await call(`/media/${photo.id}`)).status).toBe(404)
    expect((await call(`/media/999`)).status).toBe(404)
    const adminFile = await call(`/api/admin/media/${photo.id}/file`, { cookie: admin })
    expect(adminFile.status).toBe(200)
    expect(adminFile.headers.get('Cache-Control')).toBe('no-store')

    await api(`entries/${draft.id}/publish`, 'POST', { expectedRevision: draft.revision })
    const live = await call(`/media/${photo.id}`)
    expect(live.status).toBe(200)
    expect(live.headers.get('Content-Type')).toBe('image/png')
    expect(new Uint8Array(await live.arrayBuffer())).toEqual(PNG)
    expect((await call(`/media/${scan.id}`)).status).toBe(404)
  })

  it('refuses unknown media in entries and blocks deleting media a revision uses', async () => {
    const photo = await uploaded()
    const bad = await api('types/produk/entries', 'POST', { slug: 'x', parent: null, data: { nama: 'X', foto: 999 } })
    expect(await bad.json()).toMatchObject({ fields: { foto: 'Foto sudah tidak ada di pustaka media.' } })

    const entry = await (await api('types/produk/entries', 'POST', { slug: 'kopi', parent: null, data: { nama: 'Kopi', foto: photo.id } })).json<Entry>()
    const live = await (await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: 1 })).json<Entry>()
    const blocked = await api(`media/${photo.id}`, 'DELETE')
    expect(blocked.status).toBe(409)
    expect(await blocked.json()).toMatchObject({ usedBy: [{ entry: entry.id, type: 'produk', field: 'foto', draft: true, published: true }] })

    // The draft drops the photo, the published revision keeps it: still in use.
    const edited = await (await api(`entries/${entry.id}`, 'PUT', { expectedRevision: live.revision, slug: 'kopi', parent: null, data: { nama: 'Kopi' } })).json<Entry>()
    expect((await api(`media/${photo.id}`, 'DELETE')).status).toBe(409)
    await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: edited.revision })
    expect((await (await api(`media/${photo.id}`)).json<MediaItem>()).uses).toBe(0)

    const before = (await env.MEDIA.list()).objects.length
    expect((await api(`media/${photo.id}`, 'DELETE')).status).toBe(200)
    expect((await env.MEDIA.list()).objects).toHaveLength(before - 1)
    expect((await api(`media/${photo.id}`)).status).toBe(404)

    // Restoring the revision that used the deleted photo reports the missing media instead of creating a broken draft.
    const restore = await api(`entries/${entry.id}/restore`, 'POST', { expectedRevision: edited.revision, revision: 1 })
    expect(await restore.json()).toMatchObject({ fields: { foto: 'Foto sudah tidak ada di pustaka media.' } })
  })

  it('lists media with usage counts', async () => {
    const photo = await uploaded()
    await uploaded()
    await api('types/produk/entries', 'POST', { slug: 'kopi', parent: null, data: { nama: 'Kopi', foto: photo.id } })
    const page = await (await api('media?sort=created_at')).json<{ total: number; items: MediaItem[] }>()
    expect(page.total).toBe(2)
    expect(page.items.map(item => item.uses)).toEqual([1, 0])
  })
})

describe('recovery', () => {
  type Check = { records: number; missing: { id: number; key: string }[]; orphans: string[] }
  const check = async () => (await api('media/check')).json<Check>()

  it('reports records whose bytes are lost, and objects no record names, until the bucket is restored', async () => {
    const photo = await uploaded()
    expect(await check()).toMatchObject({ records: 1, missing: [] })

    // Lose the bytes: the record stays, the file routes answer 404, and the check names the key.
    const ownKey = await keyOf(photo.id)
    const bytes = await (await env.MEDIA.get(ownKey))!.arrayBuffer()
    await env.MEDIA.delete(ownKey)
    expect((await check()).missing).toEqual([{ id: photo.id, key: ownKey, fileName: 'foto.png' }])
    expect((await call(`/api/admin/media/${photo.id}/file`, { cookie: admin })).status).toBe(404)

    // Restore the object under the same key, then add an orphan.
    await env.MEDIA.put(ownKey, bytes, { httpMetadata: { contentType: 'image/png' } })
    await env.MEDIA.put('media/orphan-test', PNG)
    const after = await check()
    expect(after.missing).toEqual([])
    expect(after.orphans).toContain('media/orphan-test')
    expect(after.orphans).not.toContain(ownKey)
    await env.MEDIA.delete('media/orphan-test')
  })
})

/** The R2 key of a media record, read through the Durable Object. */
async function keyOf(id: number) {
  return (await database(env).cmsMediaKeys()).find(record => record.id === id)!.key
}
