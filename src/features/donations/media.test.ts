import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { RpcContext } from '@/server/plugin'
import { contextOf } from '@/server/plugin'
import { LOCK_LIMITS, WriteLock } from '@/server/lock'
import type { CampaignDetail, Profile } from './contract'
import { ASSET_CLEANUP, CLEANUP_GRACE_MS } from './media'
import { PASSWORD, bootstrapAdmin, call, cookieOf, loginName } from '../../../tests/helpers'

const PASS = 'Permanent-member-123!'

/** An account with a saved profile (a party), its session cookie and its profile. */
async function memberWithProfile(admin: string, number: string) {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASSWORD, role: 'member' } })
  const { user } = await created.json() as { user: { id: number } }
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name: 'Anggota Satu', salutation: '', email: '', bio: '', address: '', region: null } })
  const { profile } = await (await call('/api/akun/profil', { cookie })).json() as { profile: Profile }
  return { id: user.id, cookie, profile }
}

/** A JPEG by content (the sniffer reads the bytes, never the name): a few bytes with the JPEG signature. */
const jpeg = (size = 100) => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Uint8Array(size).fill(0x41)])], 'foto.jpg', { type: 'image/jpeg' })

/** An HTML file: refused wherever images are expected, because sniffing is not a malware scan but a type check. */
const html = () => new File([new TextEncoder().encode('<html><script>alert(1)</script></html>')], 'page.html', { type: 'text/html' })

/** Sends a multipart/form-data upload the way a browser does. */
const upload = (path: string, file: File, cookie: string) => {
  const form = new FormData()
  form.set('file', file)
  return exports.default.fetch(new Request(`http://example.com${path}`, { method: 'POST', headers: { Origin: 'http://example.com', Cookie: cookie }, body: form }))
}

const inMain = <R>(callback: (ctx: RpcContext) => R) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(contextOf(state, env, new WriteLock(LOCK_LIMITS))))

const assetRow = (key: string) => inMain(ctx => ctx.sql.exec<{ id: number; state: string; attached_at: number | null; deletion_claimed_at: number | null; deleted_at: number | null }>(
  'SELECT id, state, attached_at, deletion_claimed_at, deleted_at FROM donations_assets WHERE object_key = ?', key).toArray()[0] ?? null)

/** Runs the real cleanup job for one asset, the way the alarm would. */
const runCleanup = (assetId: number) => inMain(ctx => ASSET_CLEANUP.run(
  { id: 1, kind: ASSET_CLEANUP.name, entity: String(assetId), entityVersion: null, payload: {}, attempts: 1 },
  { env: ctx.env, sql: ctx.sql, write: ctx.write, storage: ctx.storage, signal: new AbortController().signal }))

/** Makes a claim (or a staged upload) due, as if the grace had passed. */
const ageClaim = (key: string) => inMain(ctx => {
  ctx.sql.exec('UPDATE donations_assets SET deletion_claimed_at = deletion_claimed_at - ?, created_at = created_at - ? WHERE object_key = ?', CLEANUP_GRACE_MS + 1000, CLEANUP_GRACE_MS + 1000, key)
})

const campaign = async (cookie: string, id: number) => (await (await call(`/api/admin/kampanye/${id}`, { cookie })).json()) as { campaign: CampaignDetail }

describe('campaign cover', () => {
  it('is staged, attached, served from /media/, replaced with a claim, and cleaned up after the grace', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = ((await (await call('/api/admin/kategori', { cookie: admin })).json()) as { categories: { id: number }[] }).categories[0].id
    const made = await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Santunan Yatim', categoryId, currency: 'IDR' } })
    const id = ((await made.json()) as { campaign: CampaignDetail }).campaign.id

    const first = await (await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), admin)).json<{ cover: string }>()
    expect(first.cover).toMatch(/^\/api\/media\/public\/[0-9a-f-]{36}$/)
    const firstKey = first.cover.replace('/api/media/', '')
    expect((await campaign(admin, id)).campaign.cover).toBe(first.cover)
    expect((await env.PUBLIC_FILES.head(firstKey))!.size).toBeGreaterThan(0)
    const served = await call(first.cover)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/jpeg')
    expect(served.headers.get('cache-control')).toContain('immutable')

    // A replacement claims the old cover: no new reference may take it, and the job deletes its bytes later.
    const second = await (await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), admin)).json<{ cover: string }>()
    expect(second.cover).not.toBe(first.cover)
    const oldRow = await assetRow(firstKey)
    expect(oldRow.deletion_claimed_at).not.toBeNull()
    expect(oldRow.deleted_at).toBeNull()
    expect((await call(first.cover)).status).toBe(200)

    await ageClaim(firstKey)
    expect(await runCleanup(oldRow!.id)).toEqual({ done: true })
    expect(await env.PUBLIC_FILES.head(firstKey)).toBeNull()
    expect((await assetRow(firstKey)).deleted_at).not.toBeNull()
    expect((await call(first.cover)).status).toBe(404)
    expect((await call(second.cover)).status).toBe(200)
  })

  it('is shared by a clone by reference, and a shared cover is not claimed', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000002')
    const categoryId = ((await (await call('/api/admin/kategori', { cookie: admin })).json()) as { categories: { id: number }[] }).categories[0].id
    const made = await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Wakaf Sumur', categoryId, currency: 'IDR' } })
    const id = ((await made.json()) as { campaign: CampaignDetail }).campaign.id
    await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), admin)
    const original = (await campaign(admin, id)).campaign.cover!
    expect(original).toMatch(/^\/api\/media\//)

    const copy = await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Salinan', categoryId, currency: 'IDR', copyFrom: id } })
    const copyId = ((await copy.json()) as { campaign: CampaignDetail }).campaign.id
    expect((await campaign(admin, copyId)).campaign.cover).toBe(original)

    // Replacing the original's cover leaves the object alone: the clone still uses it.
    await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), admin)
    const oldRow = await assetRow(original.replace('/api/media/', ''))
    expect(oldRow.deletion_claimed_at).toBeNull()
    expect((await call(original)).status).toBe(200)
  })
})

describe('story images', () => {
  it('are staged on upload, attached by the story save, and claimed when no story names them anymore', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000003')
    const categoryId = ((await (await call('/api/admin/kategori', { cookie: admin })).json()) as { categories: { id: number }[] }).categories[0].id
    const made = await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Beasiswa Santri', categoryId, currency: 'IDR' } })
    const id = ((await made.json()) as { campaign: CampaignDetail }).campaign.id

    const { path } = await (await upload('/api/admin/gambar', jpeg(), admin)).json<{ path: string }>()
    const key = path.replace('/api/media/', '')
    const staged = await assetRow(key)
    expect([staged.state, staged.attached_at, staged.deletion_claimed_at]).toEqual(['detached', null, null])

    await call(`/api/admin/kampanye/${id}/cerita`, { method: 'PUT', cookie: admin, body: { html: `<p>Sebelum</p><img src="${path}"><p>Sesudah</p>` } })
    expect((await assetRow(key)).state).toBe('attached')

    // Re-saving without the image claims it; the cleanup job deletes the bytes after the grace.
    await call(`/api/admin/kampanye/${id}/cerita`, { method: 'PUT', cookie: admin, body: { html: '<p>Tanpa gambar.</p>' } })
    expect((await assetRow(key)).deletion_claimed_at).not.toBeNull()
    await ageClaim(key)
    const claimed = await assetRow(key)
    expect(claimed).not.toBeNull()
    expect(await runCleanup(claimed.id)).toEqual({ done: true })
    expect(await env.PUBLIC_FILES.head(key)).toBeNull()

    // An upload the editor never saved stays staged, and the job deletes it after the same grace.
    const { path: abandoned } = await (await upload('/api/admin/gambar', jpeg(), admin)).json<{ path: string }>()
    const abandonedKey = abandoned.replace('/api/media/', '')
    await ageClaim(abandonedKey)
    const abandonedRow = await assetRow(abandonedKey)
    expect(abandonedRow).not.toBeNull()
    expect(await runCleanup(abandonedRow.id)).toEqual({ done: true })
    expect(await env.PUBLIC_FILES.head(abandonedKey)).toBeNull()
  })
})

describe('profile photo', () => {
  it('attaches to the member party, replaces with a claim, and answers 404 without a profile', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000004')
    const donor = await memberWithProfile(admin, '6281200000001')
    const first = await (await upload('/api/akun/foto', jpeg(), donor.cookie)).json<{ photo: string }>()
    expect(first.photo).toMatch(/^\/api\/media\/public\//)
    expect(((await (await call('/api/akun/profil', { cookie: donor.cookie })).json()) as { profile: Profile }).profile.photo).toBe(first.photo)

    const second = await (await upload('/api/akun/foto', jpeg(), donor.cookie)).json<{ photo: string }>()
    expect(second.photo).not.toBe(first.photo)
    expect((await assetRow(first.photo.replace('/api/media/', ''))).deletion_claimed_at).not.toBeNull()

    // An administrator made by setup has no party, so no photo either.
    expect((await upload('/api/akun/foto', jpeg(), admin)).status).toBe(404)
  })
})

describe('the media route and the uploads', () => {
  it('serve only existing public objects, to anyone', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000005')
    const categoryId = ((await (await call('/api/admin/kategori', { cookie: admin })).json()) as { categories: { id: number }[] }).categories[0].id
    const made = await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Renovasi Musala', categoryId, currency: 'IDR' } })
    const id = ((await made.json()) as { campaign: CampaignDetail }).campaign.id
    const { cover } = await (await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), admin)).json<{ cover: string }>()

    expect((await call(cover)).status).toBe(200)
    expect((await call(cover, { cookie: admin })).status).toBe(200)
    expect((await call('/api/media/private/01234567-89ab-cdef-0123-456789abcdef')).status).toBe(404)
    expect((await call('/api/media/public/01234567-89ab-cdef-0123-456789abcdef')).status).toBe(404)
    expect((await call('/api/media/public/short')).status).toBe(404)
  })

  it('check the bytes, the size, and who may call', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000006')
    const donor = await memberWithProfile(admin, '6281200000002')
    const categoryId = ((await (await call('/api/admin/kategori', { cookie: admin })).json()) as { categories: { id: number }[] }).categories[0].id
    const made = await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Santunan Lagi', categoryId, currency: 'IDR' } })
    const id = ((await made.json()) as { campaign: CampaignDetail }).campaign.id

    expect((await upload(`/api/admin/kampanye/${id}/sampul`, html(), admin)).status).toBe(415)
    expect((await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(6 * 1024 * 1024), admin)).status).toBe(413)
    expect((await upload('/api/admin/gambar', html(), admin)).status).toBe(415)
    expect((await upload('/api/akun/foto', html(), donor.cookie)).status).toBe(415)
    expect((await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), '')).status).toBe(401)
    expect((await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), donor.cookie)).status).toBe(403)
    expect((await upload('/api/admin/gambar', jpeg(), donor.cookie)).status).toBe(403)
    expect((await upload(`/api/admin/kampanye/${id}/sampul`, jpeg(), admin)).status).toBe(200)
    expect((await upload('/api/akun/foto', jpeg(), donor.cookie)).status).toBe(200)
  })
})
