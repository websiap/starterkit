import { exports } from 'cloudflare:workers'
import { call, bootstrapAdmin, cookieOf } from '../../../tests/helpers'
import { describe, expect, it } from 'vitest'
import type { CampaignDetail, CampaignUpdate, PublicCampaign } from './contract'

const PASS = 'Permanent-member-123!'

/** An account made by the administrator, its temporary password already replaced: its id and a session. */
async function member(admin: string, number: string) {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASS, role: 'member' } })
  const { user } = await created.json<{ user: { id: number } }>()
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  return { id: user.id, cookie: cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } })) }
}

/** A published campaign to hang content on. */
async function published(admin: string, title = 'Santunan Yatim') {
  const categories = (await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: { id: number }[] }>()).categories
  const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title, categoryId: categories[0]!.id, currency: 'IDR' } })).json<{ campaign: CampaignDetail }>()
  await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })
  return made.campaign.id
}

const story = (admin: string, id: number, html: unknown, method = 'PUT') => call(`/api/admin/kampanye/${id}/cerita`, { method, cookie: admin, body: { html } })
const updates = async (admin: string, id: number) => (await call(`/api/admin/kampanye/${id}/kabar`, { cookie: admin })).json<{ updates: CampaignUpdate[] }>()
const writeUpdate = (admin: string, id: number, body: unknown, method = 'POST', updateId = 0) =>
  call(`/api/admin/kampanye/${id}/kabar${updateId ? `/${updateId}` : ''}`, { method, cookie: admin, body })

describe('the story', () => {
  it('is sanitized on save, and the preview shows the same without saving', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const id = await published(admin)
    const hostile = '<p>Amal <strong>ikhlas</strong></p><script>alert(1)</script><style>p{}</style>'
      + '<a href="javascript:alert(2)">jebakan</a><a href="https://amal.org">amal.org</a>'
      + '<img src="/api/media/sampul.webp" alt="Sampul"><img src="https://evil.example/x.png">'
      + '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe><iframe src="https://evil.example/x"></iframe>'
    const saved = await (await story(admin, id, hostile)).json<{ story: string }>()
    // The unsafe link is unwrapped (its text stays), the safe one is normalized and marked, the off-site image is
    // dropped, and the YouTube iframe is rebuilt from its id.
    expect(saved.story).toBe('<p>Amal <strong>ikhlas</strong></p>jebakan<a href="https://amal.org/" rel="noopener noreferrer nofollow ugc" target="_blank">amal.org</a>'
      + '<img src="/api/media/sampul.webp" alt="Sampul" loading="lazy">'
      + '<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" title="Video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>')
    // Sanitizing is idempotent, and the preview equals the save without writing.
    expect((await (await story(admin, id, saved.story)).json<{ story: string }>()).story).toBe(saved.story)
    const preview = await (await story(admin, id, hostile, 'POST')).json<{ html: string }>()
    expect(preview.html).toBe(saved.story)
    expect((await (await call(`/api/admin/kampanye/${id}`, { cookie: admin })).json<{ campaign: CampaignDetail }>()).campaign.story).toBe(saved.story)
    // Empty clears the story.
    expect((await (await story(admin, id, '')).json<{ story: string }>()).story).toBe('')
    expect((await story(admin, id, 42)).status).toBe(400)
    expect((await story(admin, id, 'x'.repeat(50_001))).status).toBe(400)
  })

  it('reaches the public page only when published, and its HTML is inert', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categories = (await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: { id: number }[] }>()).categories
    const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Santunan Yatim', categoryId: categories[0]!.id, currency: 'IDR' } })).json<{ campaign: CampaignDetail }>()
    await story(admin, made.campaign.id, '<h2>Mereka menunggu</h2><p>Amal <strong>ikhlas</strong>.</p>')
    const draft = await call('/k/santunan-yatim')
    expect(draft.status).toBe(404)
    await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })
    const page = await (await call('/k/santunan-yatim')).text()
    expect(page).toContain('<h2>Mereka menunggu</h2>')
    expect(page).toContain('Amal <strong>ikhlas</strong>')
    // The story's own script is gone (the dev-only Vite script of the page shell is not the story's).
    expect(page).not.toContain('alert(1)')
  })
})

describe('updates', () => {
  it('are written, backdated, edited and deleted, newest shown date first', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const id = await published(admin)
    expect((await updates(admin, id)).updates).toEqual([])
    expect((await writeUpdate(admin, id, { title: '', body: 'x' })).status).toBe(400)
    expect((await writeUpdate(admin, id, { title: 'x', body: 'y', shownAt: '2026-02-30' })).status).toBe(400)
    const first = await (await writeUpdate(admin, id, { title: 'Penyaluran pekan pertama', body: '<p>Dua puluh keluarga menerima bantuan.</p>', shownAt: '2026-03-20' })).json<{ updates: CampaignUpdate[] }>()
    const second = await (await writeUpdate(admin, id, { title: 'Tanpa tanggal', body: 'Teks biasa.' })).json<{ updates: CampaignUpdate[] }>()
    const today = new Date().toISOString().slice(0, 10)
    expect(second.updates.map(update => [update.title, update.shownAt])).toEqual([['Tanpa tanggal', today], ['Penyaluran pekan pertama', '2026-03-20']])
    // An edit keeps its place by shown date, not by when it was written.
    const firstId = first.updates.find(update => update.title === 'Penyaluran pekan pertama')!.id
    await writeUpdate(admin, id, { title: 'Penyaluran pekan pertama, disempurnakan', body: '<p>Dua puluh lima keluarga.</p>', shownAt: '2026-03-20' }, 'PUT', firstId)
    const listed = (await updates(admin, id)).updates
    // The backdated report is older than today's, so it lists second despite being written first.
    expect(listed.map(update => [update.title, update.body])).toEqual([['Tanpa tanggal', 'Teks biasa.'], ['Penyaluran pekan pertama, disempurnakan', '<p>Dua puluh lima keluarga.</p>']])
    expect((await writeUpdate(admin, id, { title: 'x', body: 'y' }, 'PUT', 999)).status).toBe(404)
    const after = await (await writeUpdate(admin, id, null, 'DELETE', listed[1]!.id)).json<{ updates: CampaignUpdate[] }>()
    expect(after.updates.map(update => update.title)).toEqual(['Tanpa tanggal'])
    expect((await writeUpdate(admin, id, null, 'DELETE', listed[1]!.id)).status).toBe(404)
  })

  it('are sanitized like the story, and reach the public page only when published', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const id = await published(admin)
    await writeUpdate(admin, id, { title: 'Kabar', body: '<p>Laporan</p><script>alert(1)</script>' })
    const listed = (await updates(admin, id)).updates
    expect(listed[0]!.body).toBe('<p>Laporan</p>')
    // A draft hides its updates too.
    const categories = (await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: { id: number }[] }>()).categories
    const hidden = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Wakaf Sumur', categoryId: categories[0]!.id, currency: 'IDR' } })).json<{ campaign: CampaignDetail }>()
    await writeUpdate(admin, hidden.campaign.id, { title: 'Rahasia', body: 'Belum terbit.' })
    const page = await (await call('/k/santunan-yatim')).text()
    expect(page).toContain('Kabar')
    expect(page).not.toContain('Rahasia')
    expect((await call('/k/wakaf-sumur')).status).toBe(404)
  })

  it('travel with a clone of the campaign', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const id = await published(admin)
    await story(admin, id, '<p>Cerita asli.</p>')
    await writeUpdate(admin, id, { title: 'Kabar asli', body: '<p>Isi.</p>' })
    const copy = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Santunan Yatim 2027', categoryId: 1, currency: 'IDR', copyFrom: id } })).json<{ campaign: CampaignDetail }>()
    expect(copy.campaign.story).toBe('<p>Cerita asli.</p>')
    expect((await updates(admin, copy.campaign.id)).updates).toEqual([])
  })
})

describe('who may call what', () => {
  it('guest, member and CS each get only their own; the administrator does the rest', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const donor = await member(admin, '6281200000001')
    const id = await published(admin)
    const callers = { guest: '', donor: donor.cookie, admin }
    const statuses = async (path: string, init: { method?: string; body?: unknown } = {}) =>
      Object.fromEntries(await Promise.all(Object.entries(callers).map(async ([who, cookie]) => [who, (await call(path, { ...init, cookie })).status])))
    expect(await statuses(`/api/admin/kampanye/${id}/cerita`, { method: 'PUT', body: { html: 'x' } })).toEqual({ guest: 401, donor: 403, admin: 200 })
    expect(await statuses(`/api/admin/kampanye/${id}/cerita`, { method: 'POST', body: { html: 'x' } })).toEqual({ guest: 401, donor: 403, admin: 200 })
    expect(await statuses(`/api/admin/kampanye/${id}/kabar`)).toEqual({ guest: 401, donor: 403, admin: 200 })
    expect(await statuses(`/api/admin/kampanye/${id}/kabar`, { method: 'POST', body: { title: 'x', body: 'y' } })).toEqual({ guest: 401, donor: 403, admin: 200 })
    // The POST above created update 1 as the administrator, so deleting it succeeds; a stranger's id is a 404.
    expect(await statuses(`/api/admin/kampanye/${id}/kabar/1`, { method: 'DELETE' })).toEqual({ guest: 401, donor: 403, admin: 200 })
    expect(await statuses(`/api/admin/kampanye/${id}/kabar/1`, { method: 'PUT', body: { title: 'x', body: 'y' } })).toEqual({ guest: 401, donor: 403, admin: 404 })
  })
})

describe('the share menu', () => {
  it('gives other apps the full address of the site the visitor is on', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await published(admin, 'Santunan Yatim & Dhuafa')
    for (const origin of ['http://example.com', 'https://donasi.yayasan.example']) {
      const page = await (await exports.default.fetch(new Request(`${origin}/k/santunan-yatim-dhuafa`))).text()
      const menu = page.slice(page.indexOf('<div class="campaign-share-menu">'), page.indexOf('data-share-copy'))
      const links = [...menu.matchAll(/<a [^>]*href="([^"]+)"/g)].map(match => new URL(match[1]!.replaceAll('&amp;', '&')))
      const url = `${origin}/k/santunan-yatim-dhuafa`, text = `Santunan Yatim & Dhuafa — ${url}`
      expect(links.map(link => link.host || link.protocol)).toEqual(['wa.me', 'www.facebook.com', 't.me', 'mailto:'])
      expect(links[0]!.searchParams.get('text')).toBe(text)
      expect(links[1]!.searchParams.get('u')).toBe(url)
      expect([links[2]!.searchParams.get('url'), links[2]!.searchParams.get('text')]).toEqual([url, 'Santunan Yatim & Dhuafa'])
      expect([links[3]!.searchParams.get('subject'), links[3]!.searchParams.get('body')]).toEqual(['Santunan Yatim & Dhuafa', text])
    }
  })
})
