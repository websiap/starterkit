import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { DEFAULT_DONOR, DEFAULT_TEXTS } from './form-meta'
import type { CampaignDetail, CampaignForm, CampaignRow, Category } from './contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const PASS = 'Permanent-member-123!'

/** An account made by the administrator, its temporary password already replaced: its id and a session. */
async function member(admin: string, number: string, role: 'member' | 'admin' = 'member') {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASSWORD, role } })
  const { user } = await created.json<{ user: { id: number } }>()
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: PASS } })
  return { id: user.id, cookie: cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } })) }
}

const categories = async (cookie: string) => (await call('/api/admin/kategori', { cookie })).json<{ categories: Category[] }>()
const campaigns = async (cookie: string, query = '') => (await call(`/api/admin/kampanye${query}`, { cookie })).json<ListPage<CampaignRow>>()
const campaign = async (cookie: string, id: number) => (await call(`/api/admin/kampanye/${id}`, { cookie })).json<{ campaign: CampaignDetail }>()
const save = (cookie: string, id: number, body: unknown) => call(`/api/admin/kampanye/${id}`, { method: 'PUT', cookie, body })
const act = (cookie: string, id: number, action: string) => call(`/api/admin/kampanye/${id}`, { method: 'POST', cookie, body: { action } })
const publicPage = async (slug: string) => call(`/k/${slug}`)

/** Creates a campaign with the given fields, returning its detail. */
async function create(cookie: string, body: Record<string, unknown>) {
  const response = await call('/api/admin/kampanye', { method: 'POST', cookie, body })
  expect(response.status).toBe(200)
  return (await response.json<{ campaign: CampaignDetail }>()).campaign
}

const basics = (categoryId: number, over: Record<string, unknown> = {}) => ({
  slug: 'santunan-yatim', title: 'Santunan Yatim Ramadhan', categoryId, currency: 'IDR',
  target: '50000000', deadline: '2026-03-30', location: 'Bandung', locationUrl: 'https://maps.google.com/x', listed: true, ...over,
})

describe('categories', () => {
  it('start with one, and are added, renamed, made private and ordered', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const first = (await categories(admin)).categories
    expect(first.map(category => [category.name, category.position])).toEqual([['Umum', 0]])
    await call('/api/admin/kategori', { method: 'POST', cookie: admin, body: { name: 'Kesehatan' } })
    await call('/api/admin/kategori', { method: 'POST', cookie: admin, body: { name: 'Wakaf' } })
    const added = (await categories(admin)).categories
    expect(added.map(category => [category.name, category.slug, category.position])).toEqual([['Umum', 'umum', 0], ['Kesehatan', 'kesehatan', 1], ['Wakaf', 'wakaf', 2]])
    expect((await call('/api/admin/kategori', { method: 'POST', cookie: admin, body: { name: 'kesehatan' } })).status).toBe(409)
    expect((await call('/api/admin/kategori', { method: 'POST', cookie: admin, body: { name: '' } })).status).toBe(400)
    // Rename: the slug follows the name, and stays unique.
    const health = added[1]!
    await call(`/api/admin/kategori/${health.id}`, { method: 'PUT', cookie: admin, body: { name: 'Kesehatan & Medis' } })
    const renamed = (await categories(admin)).categories.find(category => category.id === health.id)!
    expect([renamed.name, renamed.slug]).toEqual(['Kesehatan & Medis', 'kesehatan-medis'])
    // Private, and moved up above Umum.
    await call(`/api/admin/kategori/${health.id}`, { method: 'PUT', cookie: admin, body: { private: true, move: 'up' } })
    const moved = (await categories(admin)).categories
    expect(moved.map(category => [category.name, category.private, category.position])).toEqual([['Kesehatan & Medis', true, 0], ['Umum', false, 1], ['Wakaf', false, 2]])
    expect((await call(`/api/admin/kategori/${health.id}`, { method: 'PUT', cookie: admin, body: { move: 'sideways' } })).status).toBe(400)
  })

  it('are deleted only after their campaigns move, and the last one stays', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const only = (await categories(admin)).categories[0]!
    expect((await call(`/api/admin/kategori/${only.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    await call('/api/admin/kategori', { method: 'POST', cookie: admin, body: { name: 'Wakaf' } })
    const [umum, wakaf] = (await categories(admin)).categories
    const made = await create(admin, { title: 'Wakaf Sumur', categoryId: umum!.id, currency: 'IDR' })
    expect((await call(`/api/admin/kategori/${umum!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
    expect((await call(`/api/admin/kategori/${umum!.id}?moveTo=${umum!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(400)
    await call(`/api/admin/kategori/${umum!.id}?moveTo=${wakaf!.id}`, { method: 'DELETE', cookie: admin })
    const left = (await categories(admin)).categories
    expect(left.map(category => category.name)).toEqual(['Wakaf'])
    expect((await campaign(admin, made.id)).campaign.categoryId).toBe(wakaf!.id)
  })
})

describe('campaign basics', () => {
  it('are created as a draft and saved, with the money and date rules', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim Ramadhan', categoryId, currency: 'IDR' })
    expect([made.status, made.listed, made.target, made.slug]).toEqual(['draft', true, null, 'santunan-yatim-ramadhan'])
    expect((await campaigns(admin)).items.map(row => row.id)).toEqual([made.id])

    expect((await save(admin, made.id, basics(categoryId, { target: '0' }))).status).toBe(400)
    expect((await save(admin, made.id, basics(categoryId, { target: '12.5' }))).status).toBe(400)
    expect((await save(admin, made.id, basics(categoryId, { deadline: '2026-02-30' }))).status).toBe(400)
    expect((await save(admin, made.id, basics(categoryId, { locationUrl: 'javascript:alert(1)' }))).status).toBe(400)
    expect((await save(admin, made.id, basics(categoryId, { slug: 'Santunan Yatim' }))).status).toBe(400)
    expect((await save(admin, made.id, basics(categoryId, { categoryId: 999 }))).status).toBe(404)

    const saved = await (await save(admin, made.id, basics(categoryId))).json<{ campaign: CampaignDetail }>()
    expect([saved.campaign.target, saved.campaign.deadline, saved.campaign.location, saved.campaign.shortPath])
      .toEqual(['50000000', '2026-03-30', 'Bandung', '/k/santunan-yatim'])
    // MYR keeps two decimals, canonicalised; more decimals than the exponent are refused, never rounded.
    expect((await save(admin, made.id, basics(categoryId, { currency: 'MYR', target: '12.505' }))).status).toBe(400)
    const sen = await (await save(admin, made.id, basics(categoryId, { currency: 'MYR', target: '12.5', deadline: null, locationUrl: '' }))).json<{ campaign: CampaignDetail }>()
    expect(sen.campaign.target).toBe('12.50')
  })

  it('keep a shared link working when the address is renamed, and refuse a taken one', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    await save(admin, made.id, basics(categoryId, { slug: 'santunan-yatim' }))
    await act(admin, made.id, 'publish') // only a published campaign has a public page to alias to
    const other = await create(admin, { title: 'Wakaf Sumur', categoryId, currency: 'IDR' })
    expect((await save(admin, other.id, basics(categoryId, { slug: 'santunan-yatim' }))).status).toBe(409)
    const renamed = await (await save(admin, made.id, basics(categoryId, { slug: 'santunan' }))).json<{ campaign: CampaignDetail }>()
    expect(renamed.campaign.slug).toBe('santunan')
    // The old address still answers with the same campaign (the public page is HTML, not JSON).
    expect(await (await publicPage('santunan-yatim')).text()).toContain('Santunan Yatim Ramadhan')
    // Renaming back frees nothing: every address the campaign ever had keeps opening it.
    const back = await (await save(admin, made.id, basics(categoryId, { slug: 'santunan-yatim' }))).json<{ campaign: CampaignDetail }>()
    expect(back.campaign.slug).toBe('santunan-yatim')
    expect((await publicPage('santunan')).status).toBe(200)
    expect(await (await publicPage('santunan')).text()).toContain('Santunan Yatim Ramadhan')
  })

  it('copy another campaign on request, never its donations', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const source = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    await save(admin, source.id, basics(categoryId, { slug: 'santunan-yatim', target: '25000000' }))
    const copy = await create(admin, { title: 'Santunan Yatim 2027', categoryId, currency: 'IDR', copyFrom: source.id })
    expect(copy.id).not.toBe(source.id)
    expect([copy.status, copy.target, copy.deadline, copy.location, copy.slug]).toEqual(['draft', '25000000', '2026-03-30', 'Bandung', 'santunan-yatim-2027'])
    expect((await call(`/api/admin/kampanye`, { method: 'POST', cookie: admin, body: { title: 'x', categoryId, currency: 'IDR', copyFrom: 999 } })).status).toBe(404)
  })
})

describe('lifecycle and visibility', () => {
  it('moves draft → review → published → archived, and only forward', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    expect((await act(admin, made.id, 'archive')).status).toBe(409)
    expect((await act(admin, made.id, 'submit')).status).toBe(200)
    expect((await act(admin, made.id, 'submit')).status).toBe(409)
    const published = await (await act(admin, made.id, 'publish')).json<{ campaign: CampaignDetail }>()
    expect(published.campaign.status).toBe('published')
    expect(published.campaign.publishedAt).not.toBeNull()
    const archived = await (await act(admin, made.id, 'archive')).json<{ campaign: CampaignDetail }>()
    expect(archived.campaign.archivedAt).not.toBeNull()
    expect((await act(admin, made.id, 'publish')).status).toBe(409)
    expect((await act(admin, made.id, 'reopen')).status).toBe(200)
    expect((await campaign(admin, made.id)).campaign.status).toBe('draft')
  })

  it('a published campaign is archived, never deleted', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    expect((await call(`/api/admin/kampanye/${made.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`/api/admin/kampanye/${made.id}`, { cookie: admin })).status).toBe(404)
    const published = await create(admin, { title: 'Wakaf Sumur', categoryId, currency: 'IDR' })
    await act(admin, published.id, 'publish')
    expect(await (await call(`/api/admin/kampanye/${published.id}`, { method: 'DELETE', cookie: admin })).json())
      .toEqual({ error: 'Kampanye yang sudah terbit diarsipkan, tidak dihapus.' })
  })

  it('the public page answers for published and archived, not for a draft, whoever asks', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    await save(admin, made.id, basics(categoryId, { slug: 'santunan-yatim' }))
    expect((await publicPage('santunan-yatim')).status).toBe(404)
    await act(admin, made.id, 'publish')
    const page = await (await publicPage('santunan-yatim')).text()
    expect(page).toContain('Santunan Yatim')
    expect(page).toContain('Rp 50.000.000')
    expect(page).toContain('30 Mar 2026')
    // A private category hides its campaigns from listings, not from their own link.
    await call(`/api/admin/kategori/${categoryId}`, { method: 'PUT', cookie: admin, body: { private: true } })
    expect((await publicPage('santunan-yatim')).status).toBe(200)
    await act(admin, made.id, 'archive')
    expect((await publicPage('santunan-yatim')).status).toBe(200)
    expect(await (await publicPage('santunan-yatim')).text()).toContain('diarsipkan')
  })
})

describe('page options (INVENTORY 2.25)', () => {
  const longStory = `<p>${'a'.repeat(700)}</p><p>${'b'.repeat(700)}</p>`
  const options = (cookie: string, id: number, body: unknown) => call(`/api/admin/kampanye/${id}/tampilan`, { method: 'PUT', cookie, body })

  it('follow the institution defaults, and the public page renders tabs and the readmore expander', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    await save(admin, made.id, basics(categoryId, { slug: 'santunan-yatim' }))
    await act(admin, made.id, 'publish')
    await call(`/api/admin/kampanye/${made.id}/kabar`, { method: 'POST', cookie: admin, body: { title: 'Kabar pertama', body: '<p>Dimulai.</p>', shownAt: null } })

    // The defaults (tab, cut a long story) come from the institution settings. A short story is not cut.
    await call(`/api/admin/kampanye/${made.id}/cerita`, { method: 'PUT', cookie: admin, body: { html: '<p>Pendek.</p>' } })
    let page = await (await publicPage('santunan-yatim')).text()
    expect(page).toContain('campaign-tabs')
    expect(page).not.toContain('Baca selengkapnya')

    // A long story is cut after a paragraph, and the rest sits behind the expander.
    await call(`/api/admin/kampanye/${made.id}/cerita`, { method: 'PUT', cookie: admin, body: { html: longStory } })
    page = await (await publicPage('santunan-yatim')).text()
    expect(page).toContain('Baca selengkapnya')
    expect(page).toContain('<details')
  })

  it('are overridden per campaign, and fall back when cleared', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    await save(admin, made.id, basics(categoryId, { slug: 'santunan-yatim' }))
    await act(admin, made.id, 'publish')
    await call(`/api/admin/kampanye/${made.id}/cerita`, { method: 'PUT', cookie: admin, body: { html: longStory } })

    expect((await options(admin, made.id, { menuType: 'list', readmore: false })).status).toBe(200)
    const detail = (await campaign(admin, made.id)).campaign
    expect([detail.menuType, detail.readmore]).toEqual(['list', false])
    let page = await (await publicPage('santunan-yatim')).text()
    expect(page).not.toContain('campaign-tabs')
    expect(page).not.toContain('Baca selengkapnya')

    // Clearing the override follows the institution settings again; changing them changes the page.
    expect((await options(admin, made.id, { menuType: null, readmore: null })).status).toBe(200)
    expect([(await campaign(admin, made.id)).campaign.menuType, (await campaign(admin, made.id)).campaign.readmore]).toEqual([null, null])
    await call('/api/admin/settings/donations-campaign-pages', { method: 'PUT', cookie: admin, body: { changes: { 'donations.campaignMenuType': 'list', 'donations.campaignReadmore': false } } })
    page = await (await publicPage('santunan-yatim')).text()
    expect(page).not.toContain('campaign-tabs')
    expect(page).not.toContain('Baca selengkapnya')
  })

  it('refuse bad input, unknown campaigns, and non-administrators', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const donor = await member(admin, '6281200000001')
    const cs = await member(admin, '6281200000002')
    await call(`/api/admin/anggota/${cs.id}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    const statuses = async (id: number | string, body: unknown) => Object.fromEntries(await Promise.all(
      Object.entries({ guest: '', donor: donor.cookie, cs: cs.cookie, admin }).map(async ([who, cookie]) =>
        [who, (await options(cookie, id as number, body)).status])))
    expect(await statuses(made.id, { menuType: 'grid', readmore: true })).toEqual({ guest: 401, donor: 403, cs: 403, admin: 400 })
    expect(await statuses(made.id, { menuType: 'tab' })).toEqual({ guest: 401, donor: 403, cs: 403, admin: 400 })
    expect(await statuses(made.id, { menuType: 'tab', readmore: false, pixel: 'x' })).toEqual({ guest: 401, donor: 403, cs: 403, admin: 400 })
    expect(await statuses(999, { menuType: 'tab', readmore: false })).toEqual({ guest: 401, donor: 403, cs: 403, admin: 404 })
  })
})

describe('who may call what', () => {
  it('guest, member and CS each get only their own; the administrator does the rest', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const donor = await member(admin, '6281200000001')
    const cs = await member(admin, '6281200000002')
    await call(`/api/admin/anggota/${cs.id}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
    const callers = { guest: '', donor: donor.cookie, cs: cs.cookie, admin }
    const statuses = async (path: string, init: { method?: string; body?: unknown } = {}) =>
      Object.fromEntries(await Promise.all(Object.entries(callers).map(async ([who, cookie]) => [who, (await call(path, { ...init, cookie })).status])))
    expect(await statuses('/api/admin/kampanye')).toEqual({ guest: 401, donor: 403, cs: 403, admin: 200 })
    expect(await statuses('/api/admin/kampanye', { method: 'POST', body: { title: 'x', categoryId: 999, currency: 'IDR' } })).toEqual({ guest: 401, donor: 403, cs: 403, admin: 404 })
    expect(await statuses('/api/admin/kategori')).toEqual({ guest: 401, donor: 403, cs: 403, admin: 200 })
    expect(await statuses('/api/admin/kategori/999', { method: 'PUT', body: { name: 'x' } })).toEqual({ guest: 401, donor: 403, cs: 403, admin: 404 })
    expect(await statuses('/k/tidak-ada')).toEqual({ guest: 404, donor: 404, cs: 404, admin: 404 })
  })
})

describe('the public listing (pub-beranda)', () => {
  const make = async (admin: string, over: Record<string, unknown>) => {
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { slug: over.slug as string, title: over.title as string, categoryId, currency: 'IDR', target: null, deadline: null, location: '', locationUrl: '', listed: true, ...over })
    if (over.publish !== false) await act(admin, made.id, 'publish')
    return made
  }

  it('shows published listed campaigns in public categories, newest first, with search, category and load-more', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await call('/api/admin/kategori', { method: 'POST', cookie: admin, body: { name: 'Wakaf' } })
    const wakaf = (await categories(admin)).categories.find(category => category.name === 'Wakaf')!
    for (let i = 1; i <= 13; i++) await make(admin, { slug: `kampanye-${i}`, title: `Kampanye ${i}` })
    const wakafCampaign = await make(admin, { slug: 'sumur-desa', title: 'Sumur Desa Sukamaju', categoryId: wakaf.id, target: '60000000' })
    const home = async (query = '') => (await call(`/${query}`)).text()

    // The first page shows twelve cards, newest first; the rest behind "Muat lebih banyak".
    let page = await home()
    expect(page).toContain('Kampanye berjalan')
    expect(page).toContain('/k/kampanye-13')
    expect(page).not.toContain('href="/k/kampanye-1"')
    expect(page).toContain('Muat lebih banyak')
    expect(await home('?lanjut=1')).toContain('href="/k/kampanye-1"')
    // An unlisted campaign keeps its page but leaves the listing.
    await save(admin, wakafCampaign.id, { slug: 'sumur-desa', title: 'Sumur Desa Sukamaju', categoryId: wakaf.id, currency: 'IDR', target: '60000000', deadline: null, location: '', locationUrl: '', listed: false })
    expect(await home()).not.toContain('/k/sumur-desa')
    await save(admin, wakafCampaign.id, { slug: 'sumur-desa', title: 'Sumur Desa Sukamaju', categoryId: wakaf.id, currency: 'IDR', target: '60000000', deadline: null, location: '', locationUrl: '', listed: true })
    // A draft never appears.
    await make(admin, { slug: 'masih-draf', title: 'Masih Draf', publish: false })
    expect(await home()).not.toContain('/k/masih-draf')
    // Search and the category tab filter; a search without a match shows the empty state.
    expect(await home('?q=sumur')).toContain('/k/sumur-desa')
    expect(await home('?q=sumur')).not.toContain('/k/kampanye-13')
    expect(await home('?kategori=wakaf')).toContain('/k/sumur-desa')
    expect(await home('?kategori=wakaf')).not.toContain('/k/kampanye-13')
    expect(await home('?q=tidak-ada')).toContain('Tidak ada kampanye yang cocok')
    // A private category hides its campaigns from the listing (its own link keeps working).
    await call(`/api/admin/kategori/${wakaf.id}`, { method: 'PUT', cookie: admin, body: { private: true } })
    expect(await home()).not.toContain('/k/sumur-desa')
    expect((await call('/k/sumur-desa')).status).toBe(200)
  })

  it('links its zakat card to a zakat campaign, and shows none without one', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const made = await make(admin, { slug: 'zakat-penghasilan', title: 'Zakat Penghasilan' })
    let page = await (await call('/')).text()
    expect(page).not.toContain('Hitung zakat')
    const saved = await call(`/api/admin/kampanye/${made.id}/formulir`, { method: 'PUT', cookie: admin, body: {
      type: 'zakat', config: { kinds: ['penghasilan'], gold: 2000000, grain: 8000 }, donor: DEFAULT_DONOR, fields: [], formula: null, texts: DEFAULT_TEXTS,
    } })
    expect(saved.status).toBe(200)
    page = await (await call('/')).text()
    expect(page).toContain('Ingin menghitung zakat?')
    expect(page).toContain('href="/k/zakat-penghasilan"')
  })

  it('shows featured campaigns in the "Pilihan" strip only while they are listed, and only on the unfiltered page', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const basics = { slug: 'sumur-pilihan', title: 'Sumur Pilihan', categoryId, currency: 'IDR', target: null, deadline: null, location: '', locationUrl: '' }
    const made = await make(admin, basics)
    await make(admin, { slug: 'biasa-saja', title: 'Biasa Saja' })
    const strip = async (query = '') => {
      const page = await (await call(`/${query}`)).text()
      const start = page.indexOf('class="featured-strip"')
      return start === -1 ? null : page.slice(start, page.indexOf('</section>', start))
    }
    expect(await strip()).toBeNull()
    const saved = await save(admin, made.id, { ...basics, listed: true, featured: true })
    expect(saved.status).toBe(200)
    expect((await saved.json() as { campaign: { featured: boolean } }).campaign.featured).toBe(true)
    const shown = await strip()
    expect(shown).toContain('/k/sumur-pilihan')
    expect(shown).not.toContain('/k/biasa-saja')
    // A search or a category goes straight to its results.
    expect(await strip('?q=sumur')).toBeNull()
    // Featuring never makes an unlisted campaign appear.
    await save(admin, made.id, { ...basics, listed: false, featured: true })
    expect(await strip()).toBeNull()
  })

  it('an empty institution shows the empty state, not an error', async () => {
    await bootstrapAdmin('6281100000001')
    const page = await (await call('/')).text()
    expect(page).toContain('Kampanye berjalan')
    expect(page).toContain('Tidak ada kampanye yang cocok')
  })
})

describe('the public campaign page progress (pub-kampanye)', () => {
  it('shows the empty progress, the days left, and the donor and prayer sections', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const made = await create(admin, { title: 'Santunan Yatim', categoryId, currency: 'IDR' })
    await save(admin, made.id, basics(categoryId, { slug: 'santunan-yatim', deadline: '2199-03-30' }))
    await act(admin, made.id, 'publish')
    await call(`/api/admin/kampanye/${made.id}/cerita`, { method: 'PUT', cookie: admin, body: { html: '<p>Ceritanya.</p>' } })
    const page = await (await publicPage('santunan-yatim')).text()
    expect(page).toContain('Rp 0')
    expect(page).toContain('dari target Rp 50.000.000')
    expect(page).toContain('hari lagi')
    expect(page).toContain('<b>0</b> donatur')
    // The donor and prayer tabs sit in the page's tab list with their empty states.
    expect(page).toContain('Donatur')
    expect(page).toContain('Doa')
    expect(page).toContain('Belum ada donasi yang masuk.')
    expect(page).toContain('Belum ada doa yang masuk.')
    // The donation box sits in the page with the campaign's current form for the client entry, and the mobile CTA and
    // the stats card's button open it.
    expect(page).toContain('id="donate-box"')
    expect(page).toContain('id="donate-config"')
    expect(page).toContain('"slug":"santunan-yatim"')
    expect(page).toContain('"form":{')
    expect(page).toContain('donate-cta-btn')
    expect(page).toContain('<a class="campaign-donate-btn" href="#donate">')
    // Donors have no accounts: a client still sending the old `login` option is accepted, and the option is dropped.
    const currentForm = await (await call('/api/admin/kampanye/' + made.id + '/formulir', { cookie: admin })).json<{ form: CampaignForm }>().then(r => r.form)
    const saved = await call('/api/admin/kampanye/' + made.id + '/formulir', {
      method: 'PUT', cookie: admin,
      body: {
        type: currentForm.type, config: currentForm.config, fields: currentForm.fields,
        formula: currentForm.formula, texts: currentForm.texts,
        donor: { ...currentForm.donor, login: true },
      },
    })
    expect(saved.status).toBe(200)
    expect(await (await publicPage('santunan-yatim')).text()).not.toContain('"login"')
    // Stacked pages show them as sections with headings.
    await call(`/api/admin/kampanye/${made.id}/tampilan`, { method: 'PUT', cookie: admin, body: { menuType: 'list', readmore: null } })
    const stacked = await (await publicPage('santunan-yatim')).text()
    expect(stacked).not.toContain('campaign-tabs')
    expect(stacked).toContain('<h2>Donatur</h2>')
    expect(stacked).toContain('<h2>Doa</h2>')
  })
})

describe('collected amount in admin campaign list', () => {
  const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

  async function setupBank(admin: string) {
    const res = await call('/api/admin/rekening', {
      method: 'POST', cookie: admin,
      body: { label: 'BCA', number: '1234567890', holder: 'Yayasan', active: true },
    })
    expect(res.status).toBe(200)
    const body = await res.json<{ accounts: { id: number }[] }>()
    return body.accounts[0]!.id
  }

  async function setupCampaign(admin: string, categoryId: number, opts: { title: string; slug: string; currency: 'IDR' | 'MYR'; target: string | null }) {
    const made = await create(admin, { title: opts.title, categoryId, currency: opts.currency })
    await save(admin, made.id, {
      slug: opts.slug, title: opts.title, categoryId, currency: opts.currency,
      target: opts.target, deadline: null, location: '', locationUrl: '', listed: true, featured: false,
      uniqueCode: { mode: 'off', fixed: null, min: null, max: null },
    })
    await call(`/api/admin/kampanye/${made.id}/formulir`, {
      method: 'PUT', cookie: admin,
      body: {
        type: 'bebas',
        config: { kind: 'bebas', min: 1000, max: null, suggest: opts.currency === 'MYR' ? 5000 : 100000 },
        donor: DEFAULT_DONOR, fields: [], formula: null, texts: DEFAULT_TEXTS,
      },
    })
    await act(admin, made.id, 'publish')
    return made.id
  }

  async function checkout(campaignId: number, bankId: number, amount: string, key: string) {
    const res = await call('/api/donasi/checkout', {
      method: 'POST',
      body: {
        key, campaignId, answer: { t: 'bebas', amount },
        donor: { salutation: '', name: 'Donatur Uji', whatsapp: '081234567890', email: '', anonim: false, prayer: '', answers: {} },
        bankAccountId: bankId, referralCode: '', utm: {},
      },
    })
    expect(res.status).toBe(200)
    return (await res.json<{ donation: { invoice: string; payable: string } }>()).donation
  }

  async function confirmDonation(admin: string, invoice: string) {
    const id = await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM donations_donations WHERE invoice = ?', invoice).one().id)
    const res = await call(`/api/operasional/donasi/${id}`, { method: 'POST', cookie: admin, body: { action: 'confirm', reference: `REF-${invoice}` } })
    expect(res.status).toBe(200)
    return id
  }

  it('includes paid (including trashed) and excludes pending/reversed, keeps IDR and MYR separate, and matches public campaign page', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const bankId = await setupBank(admin)

    // 1. IDR campaign above target with paid + pending + trashed paid + reversed
    const overId = await setupCampaign(admin, categoryId, { title: 'Renovasi Masjid', slug: 'renovasi-masjid', currency: 'IDR', target: '100000' })
    const paid1 = await checkout(overId, bankId, '70000', 'k_over_paid_1_0000000000000000')
    await confirmDonation(admin, paid1.invoice)
    const paidTrashed = await checkout(overId, bankId, '50000', 'k_over_trashed_000000000000000')
    const trashedId = await confirmDonation(admin, paidTrashed.invoice)
    await inMain(sql => sql.exec('UPDATE donations_donations SET trashed_at = ? WHERE id = ?', Date.now(), trashedId))
    // Pending: must NOT count
    await checkout(overId, bankId, '90000', 'k_over_pending_000000000000000')
    // Reversed: must NOT count
    const rev = await checkout(overId, bankId, '40000', 'k_over_reversed_00000000000000')
    const revId = await confirmDonation(admin, rev.invoice)
    expect((await call(`/api/operasional/donasi/${revId}`, { method: 'POST', cookie: admin, body: { action: 'reverse', reason: 'Salah mutasi' } })).status).toBe(200)

    // 2. IDR campaign without target and without paid donations (only pending)
    const emptyId = await setupCampaign(admin, categoryId, { title: 'Dana Abadi', slug: 'dana-abadi', currency: 'IDR', target: null })
    await checkout(emptyId, bankId, '25000', 'k_empty_pending_00000000000000')

    // 3. MYR campaign with target and RM paid donation
    const myrId = await setupCampaign(admin, categoryId, { title: 'Bantuan Malaysia', slug: 'bantuan-malaysia', currency: 'MYR', target: '50.00' })
    const myrPaid = await checkout(myrId, bankId, '12.50', 'k_myr_paid_1_00000000000000000')
    await confirmDonation(admin, myrPaid.invoice)

    // 4. MYR campaign without paid donations
    const myrEmptyId = await setupCampaign(admin, categoryId, { title: 'Bantuan MYR Kosong', slug: 'bantuan-myr-kosong', currency: 'MYR', target: null })

    const list = await campaigns(admin)
    const byId = new Map(list.items.map(row => [row.id, row]))

    expect(byId.get(overId)?.collected).toBe('120000')
    expect(byId.get(overId)?.target).toBe('100000')
    expect(byId.get(overId)?.currency).toBe('IDR')

    expect(byId.get(emptyId)?.collected).toBe('0')
    expect(byId.get(emptyId)?.target).toBeNull()

    expect(byId.get(myrId)?.collected).toBe('12.50')
    expect(byId.get(myrId)?.currency).toBe('MYR')

    expect(byId.get(myrEmptyId)?.collected).toBe('0.00')
    expect(byId.get(myrEmptyId)?.currency).toBe('MYR')

    // Detail includes collected too
    expect((await campaign(admin, overId)).campaign.collected).toBe('120000')

    // Matches public campaign page (120000 -> Rp 120.000)
    const pub = await (await publicPage('renovasi-masjid')).text()
    expect(pub).toContain('Rp 120.000')

    // Role rule: CS and guest cannot read /api/admin/kampanye
    const cs = await member(admin, '6281200000009')
    expect((await call('/api/admin/kampanye', { cookie: cs.cookie })).status).toBe(403)
    expect((await call('/api/admin/kampanye')).status).toBe(401)
  })

  it('uses donations_donations_campaign index for the collected subquery', async () => {
    await bootstrapAdmin('6281100000001')
    const plan = await inMain(sql => sql.exec<{ detail: string }>(
      `EXPLAIN QUERY PLAN SELECT campaigns.id, CAST((SELECT sum(payable) FROM donations_donations WHERE campaign_id = campaigns.id AND status = 'paid') AS TEXT) AS collected_text
       FROM donations_campaigns AS campaigns ORDER BY campaigns.updated_at DESC, campaigns.id DESC LIMIT 20 OFFSET 0`,
    ).toArray())
    const details = plan.map(row => row.detail).join('\n')
    expect(details).toContain('donations_donations_campaign')
  })
})
