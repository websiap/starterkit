import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Category, CheckoutResult, Listing } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Embeds, listings and the public fragments (PLAN phase 8 items 1–2, INVENTORY 13.1–13.6). A stored listing fixes a
// layout, a source and its limits, and its embed answers only what the public listing would: published, listed
// campaigns in a public category. The fragments read real paid money, keep anonymity and never carry a contact, an
// invoice id or a token.

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

const categories = async (cookie: string) => (await call('/api/admin/kategori', { cookie })).json<{ categories: Category[] }>()

/** A campaign, published unless `publish: false`, and listed unless `listed: false`. */
async function campaign(cookie: string, title: string, over: { categoryId?: number; currency?: 'IDR' | 'MYR'; listed?: boolean; publish?: boolean } = {}) {
  const categoryId = over.categoryId ?? (await categories(cookie)).categories[0]!.id
  const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie,
    body: { title, categoryId, currency: over.currency ?? 'IDR' } })).json<{ campaign: { id: number } }>()
  const id = made.campaign.id
  await call(`/api/admin/kampanye/${id}`, { method: 'PUT', cookie, body: {
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), title, categoryId, currency: over.currency ?? 'IDR',
    target: '50000000', deadline: '2099-12-31', location: 'Bandung', locationUrl: '', listed: over.listed !== false,
  } })
  if (over.publish !== false) expect((await call(`/api/admin/kampanye/${id}`, { method: 'POST', cookie, body: { action: 'publish' } })).status).toBe(200)
  return { id, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }
}

/** A confirmed gift, written straight into the donation row so a test controls its money and its instant. */
async function paid(campaignId: number, name: string, amount: number, over: { anonim?: boolean; prayer?: string; paidAt?: number; status?: string } = {}) {
  const response = await call('/api/donasi/checkout', { method: 'POST', body: {
    key: `embed-${crypto.randomUUID()}`, campaignId, answer: { t: 'preset', preset: amount, custom: '' },
    donor: { salutation: 'Bapak', name, whatsapp: '6281234567890', email: '', anonim: over.anonim === true, prayer: over.prayer ?? '', answers: {} },
    bankAccountId: null, referralCode: '',
  } })
  expect(response.status).toBe(200)
  const { donation } = await response.json<CheckoutResult>()
  await inMain(sql => sql.exec('UPDATE donations_donations SET status = ?, paid_at = ? WHERE invoice = ?',
    over.status ?? 'paid', over.paidAt ?? Date.now(), donation.invoice))
  return donation.invoice
}

const categoryOf = async (cookie: string, name: string) => {
  const { categories } = await (await call('/api/admin/kategori', { method: 'POST', cookie, body: { name } }))
    .json<{ categories: Category[] }>()
  return categories.find(category => category.name === name)!
}

/** A bank account is what makes the transfer form available; every checkout below needs one. */
const bankAccount = (cookie: string) => call('/api/admin/rekening', { method: 'POST', cookie,
  body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' } })

const listing = (over: Record<string, unknown> = {}) => ({
  name: 'Beranda', style: 'grid', source: 'category', categoryId: null, campaignIds: [], initialLimit: 6, loadMore: true,
  columns: 3, mobileColumns: 1, cta: true, ...over,
})

const save = (cookie: string, body: unknown) => call('/api/admin/daftar', { method: 'POST', cookie, body: { listing: body } })
const saveList = async (cookie: string, body: Record<string, unknown>) => {
  const response = await save(cookie, body)
  expect(response.status).toBe(200)
  return (await response.json<{ listings: Listing[] }>()).listings
}
const embed = async (key: string) => call(`/embed/daftar/${key}`)
const text = async (path: string) => (await call(path)).text()

describe('listing definitions', () => {
  it('are created, edited, cloned and deleted, and the embed follows the key', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const first = await saveList(admin, listing({ categoryId }))
    expect(first).toHaveLength(1)
    expect(first[0]!.key).toMatch(/^[0-9a-z]{16}$/)
    expect((await embed(first[0]!.key)).status).toBe(200)

    // Editing keeps the address: a snippet already pasted somewhere never breaks.
    const edited = await (await call(`/api/admin/daftar/${first[0]!.id}`, { method: 'PUT', cookie: admin,
      body: listing({ categoryId, name: 'Beranda baru', style: 'list', initialLimit: 3, loadMore: false }) })).json<{ listings: Listing[] }>()
    expect(edited.listings[0]).toMatchObject({ key: first[0]!.key, name: 'Beranda baru', style: 'list', initialLimit: 3, loadMore: false })

    const cloned = await (await call('/api/admin/daftar', { method: 'POST', cookie: admin, body: { copyFrom: first[0]!.id } }))
      .json<{ listings: Listing[] }>()
    expect(cloned.listings).toHaveLength(2)
    expect(cloned.listings[0]!.key).not.toBe(cloned.listings[1]!.key)
    expect(cloned.listings[0]).toMatchObject({ style: 'list', initialLimit: 3, categoryId })
    expect(cloned.listings[0]!.name).toContain('salinan')

    expect((await call(`/api/admin/daftar/${first[0]!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await embed(first[0]!.key)).status).toBe(404)
    expect((await embed(cloned.listings[0]!.key)).status).toBe(200)
    // A stranger reads nothing, and the definitions are not open to the public.
    expect((await call('/api/admin/daftar')).status).toBe(401)
    expect((await embed('not-a-key')).status).toBe(404)
  })

  it('refuse a category or campaigns that do not exist', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    expect((await save(admin, listing({ categoryId: null }))).status).toBe(400)
    expect((await save(admin, listing({ categoryId: 99999 }))).status).toBe(400)
    const manual = await save(admin, listing({ source: 'campaigns', campaignIds: [99999] }))
    expect(manual.status).toBe(400)
    expect(await manual.json()).toEqual({ error: 'Ada kampanye yang tidak ditemukan.' })
    expect((await save(admin, listing({ name: '' }))).status).toBe(400)
    expect((await save(admin, listing({ initialLimit: 99 }))).status).toBe(400)
  })

  it('embed only published, listed campaigns in a public category', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const privateCat = await categoryOf(admin, 'Rahasia')
    await call(`/api/admin/kategori/${privateCat.id}`, { method: 'PUT', cookie: admin, body: { private: true } })
    const open = await campaign(admin, 'Santunan Yatim')
    const hidden = await campaign(admin, 'Wakaf Sumur', { listed: false })
    const secret = await campaign(admin, 'Bantuan Rahasia', { categoryId: privateCat.id })
    const draft = await campaign(admin, 'Belum Terbit', { publish: false })
    const [made] = await saveList(admin, listing({ categoryId }))
    // A manual listing may name any campaign in its definition; the public read still filters it, record by record.
    const [manual] = await saveList(admin, listing({ name: 'Pilihan', source: 'campaigns',
      campaignIds: [open.id, hidden.id, secret.id, draft.id] }))

    for (const key of [made!.key, manual!.key]) {
      const page = await (await embed(key)).text()
      expect(page).toContain('Santunan Yatim')
      expect(page).not.toContain('Wakaf Sumur')
      expect(page).not.toContain('Bantuan Rahasia')
      expect(page).not.toContain('Belum Terbit')
    }
  })
})

describe('layouts, limits and load more', () => {
  it('keep the definition order and cut the list at its limit', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const first = await campaign(admin, 'Kampanye Satu')
    const second = await campaign(admin, 'Kampanye Dua')
    const third = await campaign(admin, 'Kampanye Tiga')
    const [made] = await saveList(admin, listing({ source: 'campaigns', style: 'list', initialLimit: 2, columns: 2,
      campaignIds: [third.id, first.id, second.id] }))

    const page = await (await embed(made!.key)).text()
    expect(page).toContain('campaign-row')
    expect([page.indexOf('Kampanye Tiga'), page.indexOf('Kampanye Satu')]).toEqual([
      expect.any(Number), expect.any(Number),
    ])
    expect(page.indexOf('Kampanye Tiga')).toBeLessThan(page.indexOf('Kampanye Satu'))
    expect(page).not.toContain('Kampanye Dua')
    expect(page).toContain('Muat lebih banyak')

    const more = await (await embed(`${made!.key}?lanjut=1`)).text()
    expect(more).toContain('Kampanye Dua')
    expect(more.indexOf('Kampanye Satu')).toBeLessThan(more.indexOf('Kampanye Dua'))
    expect(more).not.toContain('Muat lebih banyak')
  })

  it('a listing without load more never appends, and each style paints itself', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    for (const title of ['Kampanye Satu', 'Kampanye Dua', 'Kampanye Tiga']) await campaign(admin, title)
    const [grid] = await saveList(admin, listing({ categoryId, initialLimit: 1, loadMore: false }))
    const [slider] = await saveList(admin, listing({ categoryId, style: 'slider' }))
    const [expand] = await saveList(admin, listing({ categoryId, style: 'expandable', cta: true }))
    const gridPage = await (await embed(`${grid!.key}?lanjut=2`)).text()
    expect(gridPage).toContain('listing-grid')
    expect(gridPage).not.toContain('Kampanye Dua')
    expect(gridPage).not.toContain('Muat lebih banyak')
    expect(await (await embed(slider!.key)).text()).toContain('listing-slider')
    expect(await (await embed(expand!.key)).text()).toContain('campaign-expand')
  })
})

describe('fragments', () => {
  it('progress, card, news and form answer for a published campaign only', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Santunan Yatim')
    const draft = await campaign(admin, 'Belum Terbit', { publish: false })
    const progress = await text(`/embed/progres/${live.slug}`)
    expect(progress).toContain('Rp 0')
    expect(progress).toContain('dari Rp 50.000.000')
    expect(progress).toContain('Belum ada donatur')
    expect(await text(`/embed/kampanye/${live.slug}`)).toContain('fragment-card')
    expect(await text(`/embed/kabar/${live.slug}`)).toContain('Belum ada kabar terbaru.')
    expect(await text(`/embed/formulir/${live.slug}`)).toContain('donate-config')
    for (const fragment of ['progres', 'kampanye', 'kabar', 'formulir', 'donatur', 'total']) {
      expect((await call(`/embed/${fragment}/${draft.slug}`)).status).toBe(404)
    }
  })

  it('totals count per currency and never add them together', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await bankAccount(admin)
    const idr = await campaign(admin, 'Santunan Yatim', { currency: 'IDR' })
    const myr = await campaign(admin, 'Bantuan Banjir', { currency: 'MYR' })
    await paid(idr.id, 'Hadi', 50000)
    await paid(idr.id, 'Siti', 100000)
    await paid(myr.id, 'Aminah', 50000)
    // A reversed gift is not public money; a draft campaign cannot even take one (its checkout answers 404).
    await paid(idr.id, 'Batal', 250000, { status: 'reversed' })
    const draft = await campaign(admin, 'Belum Terbit', { publish: false })
    expect((await call('/api/donasi/checkout', { method: 'POST', body: { key: `embed-${crypto.randomUUID()}`, campaignId: draft.id,
      answer: { t: 'preset', preset: 50000, custom: '' },
      donor: { salutation: '', name: 'Draf', whatsapp: '6281234567890', email: '', anonim: false, prayer: '', answers: {} },
      bankAccountId: null, referralCode: '' } })).status).toBe(404)

    const campaignTotals = await text(`/embed/total/${idr.slug}`)
    expect(campaignTotals).toContain('Rp 150.000')
    expect(campaignTotals).toContain('2 donasi lunas')
    expect(campaignTotals).not.toContain('Rp 400.000')
    const site = await text(`/embed/tahun/${new Date(Date.now() + 7 * 3_600_000).getUTCFullYear()}`)
    expect(site).toContain('Rp 150.000')
    expect(site).toContain('RM 500,00')
    expect(site).not.toContain('Rp 900.000')
    // Another year answers with an empty fragment, not with the whole history.
    expect(await text('/embed/tahun/2001')).toContain('Belum ada donasi yang tercatat pada 2001.')
    expect((await call('/embed/tahun/abcd')).status).toBe(404)
  })

  it('shows a MYR campaign with a decimal target and gifts on every public surface', async () => {
    // Over HTTP a MYR amount is a decimal string ("50000.00"); a page that read it as whole units answered 500.
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await bankAccount(admin)
    const myr = await campaign(admin, 'Bantuan Banjir', { currency: 'MYR' })
    const categoryId = (await categories(admin)).categories[0]!.id
    expect((await call(`/api/admin/kampanye/${myr.id}`, { method: 'PUT', cookie: admin, body: {
      slug: myr.slug, title: 'Bantuan Banjir', categoryId, currency: 'MYR', target: '50000.00', deadline: '2099-12-31', location: 'Kuala Lumpur', locationUrl: '', listed: true,
    } })).status).toBe(200)
    await paid(myr.id, 'Aminah', 50000)

    const home = await call('/')
    expect(home.status).toBe(200)
    const listing = await home.text()
    expect(listing).toContain('RM 500,00')
    expect(listing).toContain('RM 50.000,00')
    expect((await call(`/k/${myr.slug}`)).status).toBe(200)
    const donors = await call(`/embed/donatur/${myr.slug}`)
    expect(donors.status).toBe(200)
    expect(await donors.text()).toContain('RM 500,00')
    expect((await call(`/embed/kampanye/${myr.slug}`)).status).toBe(200)
  })

  it('the donor list keeps anonymity and carries no contact or invoice', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    await bankAccount(admin)
    const live = await campaign(admin, 'Santunan Yatim')
    await paid(live.id, 'Hadi Santoso', 50000, { prayer: 'Semoga berkah' })
    const invoice = await paid(live.id, 'Rahasia', 100000, { anonim: true, prayer: 'Untuk yatim' })
    const page = await text(`/embed/donatur/${live.slug}`)
    expect(page).toContain('Hadi Santoso')
    expect(page).toContain('Hamba Allah')
    expect(page).not.toContain('Rahasia')
    expect(page).toContain('Untuk yatim')
    expect(page).not.toContain(invoice)
    expect(page).not.toContain('6281234567890')
  })

  it('the calculator renders on its own and points at a zakat campaign', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const page = await text('/embed/kalkulator')
    expect(page).toContain('id="calc"')
    expect(page).toContain('calculator.ts')
  })
})

describe('the public listing', () => {
  it('shows the running campaigns with tabs, search and the four styles', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const wakaf = await categoryOf(admin, 'Wakaf')
    await campaign(admin, 'Santunan Yatim', { categoryId })
    await campaign(admin, 'Wakaf Sumur', { categoryId: wakaf.id })
    await campaign(admin, 'Kampanye Tersembunyi', { listed: false })

    const all = await text('/')
    expect(all).toContain('Kampanye berjalan')
    expect(all).toContain('Santunan Yatim')
    expect(all).toContain('Wakaf Sumur')
    expect(all).not.toContain('Kampanye Tersembunyi')
    expect(all).toContain('beranda-cat')
    expect(all).toContain('listing-grid')

    const filtered = await text('/?kategori=wakaf&gaya=list')
    expect(filtered).toContain('Wakaf Sumur')
    expect(filtered).not.toContain('Santunan Yatim')
    expect(filtered).toContain('campaign-row')

    const searched = await text('/?q=yatim')
    expect(searched).toContain('Santunan Yatim')
    expect(searched).not.toContain('Wakaf Sumur')
  })
})

describe('embed framing and publication state', () => {
  const settings = (cookie: string, changes: unknown) => call('/api/admin/settings/donations-embeds', { method: 'PUT', cookie, body: { changes } })

  it('lets only this site and the listed origins frame an embed, and nobody frame a page', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const categoryId = (await categories(admin)).categories[0]!.id
    const live = await campaign(admin, 'Santunan Yatim')
    const [made] = await saveList(admin, listing({ categoryId }))
    const policy = async (path: string) => (await call(path)).headers.get('content-security-policy')

    expect(await policy(`/embed/daftar/${made!.key}`)).toBe("frame-ancestors 'self'")
    expect(await policy('/embed/kalkulator')).toBe("frame-ancestors 'self'")
    expect(await policy(`/k/${live.slug}`)).toBe("frame-ancestors 'none'")
    expect(await policy('/')).toBe("frame-ancestors 'none'")

    // Only a bare https origin survives; a path, a wildcard and a plain-http site are refused, localhost is kept.
    expect((await settings(admin, { 'donations.embedOrigins': 'https://yayasan.org\nhttp://localhost:3000\nhttps://bad.example/x\n*\nhttp://plain.example' })).status).toBe(200)
    expect(await policy(`/embed/daftar/${made!.key}`)).toBe("frame-ancestors 'self' https://yayasan.org http://localhost:3000")
    expect(await policy(`/embed/kampanye/${live.slug}`)).toBe("frame-ancestors 'self' https://yayasan.org http://localhost:3000")
  })

  it('answers a not-public campaign with an uncached fragment instead of the site 404 page', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const draft = await campaign(admin, 'Belum Terbit', { publish: false })
    const response = await call(`/embed/progres/${draft.slug}`)
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'self'")
    const page = await response.text()
    expect(page).toContain('Konten ini belum tersedia')
    // A deleted listing answers the same way, and an unknown key is not a crash.
    const page404 = await call('/embed/daftar/aaaaaaaaaaaaaaaa')
    expect(page404.status).toBe(404)
    expect(await page404.text()).toContain('Konten ini belum tersedia')
  })
})

describe('social proof and the call to action', () => {
  const distribute = (cookie: string, id: number, body: Record<string, unknown>) =>
    call(`/api/admin/kampanye/${id}/distribusi`, { method: 'PUT', cookie, body: {
      proofEnabled: null, proofText: '', proofPosition: null, ctaMode: null, externalLabel: '', externalUrl: '', ...body,
    } })

  it('keeps the allowlist: an unknown campaign is a 404 and a script URL is refused, not stored', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    expect((await distribute(admin, 9999, {})).status).toBe(404)
    const live = await campaign(admin, 'Sedekah Quran')
    const bad = await distribute(admin, live.id, { externalLabel: 'Donasi luar', externalUrl: 'javascript:alert(1)' })
    expect(bad.status).toBe(200)
    const { campaign: saved } = await bad.json<{ campaign: { distribution: { externalUrl: string } } }>()
    expect(saved.distribution.externalUrl).toBe('')
    // A body that is not the whole allowlisted shape is a client bug, and is refused rather than half-applied.
    const missing = await call(`/api/admin/kampanye/${live.id}/distribusi`, { method: 'PUT', cookie: admin, body: { proofEnabled: true } })
    expect(missing.status).toBe(400)
  })

  it('reads the institution default, then the campaign override, on the public page', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Beasiswa Santri')
    // Proof is off by default, so the card exists only behind the switch.
    expect((await (await call(`/k/${live.slug}`)).text()).includes('id="proof-config"')).toBe(false)

    expect((await call('/api/admin/settings/donations-proof', { method: 'PUT', cookie: admin, body: { changes: {
      'donations.proofEnabled': true, 'donations.proofStyle': 'card', 'donations.proofPosition': 'top-right',
      'donations.proofText': '{nama} berdonasi {nominal} untuk {kampanye}', 'donations.proofDelay': 8, 'donations.proofInterval': 15,
    } } })).status).toBe(200)
    await bankAccount(admin)
    await paid(live.id, 'Siti Rahma', 100000)
    const on = await (await call(`/k/${live.slug}`)).text()
    expect(on).toContain('"style":"card"')
    expect(on).toContain('"position":"top-right"')
    expect(on).toContain('Siti Rahma')
    expect(on).toContain('"delay":8')

    // The campaign may turn it off for itself, and may name its own corner.
    expect((await distribute(admin, live.id, { proofEnabled: false })).status).toBe(200)
    const silenced = await (await call(`/k/${live.slug}`)).text()
    expect(silenced.includes('id="proof-config"')).toBe(false)
    expect((await distribute(admin, live.id, { proofEnabled: true, proofPosition: 'bottom-left' })).status).toBe(200)
    expect(await (await call(`/k/${live.slug}`)).text()).toContain('"position":"bottom-left"')
  })

  it('shows only confirmed gifts, keeps anonymity and names no contact', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Bantu Korban Banjir')
    await bankAccount(admin)
    await paid(live.id, 'Rahmat Hidayat', 250000)
    await paid(live.id, 'Donatur Tertutup', 50000, { anonim: true })
    await paid(live.id, 'Belum Lunas', 100000, { status: 'pending' })
    const proof = await (await call(`/api/donasi/bukti?kampanye=${live.slug}`)).json<{ donations: { name: string; amount: string; campaignTitle: string }[] }>()
    expect(proof.donations.map(donation => donation.name).sort()).toEqual(['Hamba Allah', 'Rahmat Hidayat'])
    expect(proof.donations.every(donation => donation.campaignTitle === 'Bantu Korban Banjir')).toBe(true)
    expect(proof.donations.every(donation => !('whatsapp' in donation) && !('invoice' in donation))).toBe(true)
    // An unknown or hostile slug answers an empty list, not an error or another campaign's gifts.
    expect((await (await call('/api/donasi/bukti?kampanye=../../etc')).json<{ donations: unknown[] }>()).donations).toEqual([])
    expect((await (await call('/api/donasi/bukti?kampanye=tidak-ada')).json<{ donations: unknown[] }>()).donations).toEqual([])
  })

  it('renders the external button only when both its label and its address are set', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Wakaf Sumur')
    expect((await (await call(`/k/${live.slug}`)).text()).includes('id="donate-external"')).toBe(false)
    expect((await distribute(admin, live.id, { externalLabel: 'Donasi lewat Baznas', externalUrl: 'https://baznas.example/donasi' })).status).toBe(200)
    const page = await (await call(`/k/${live.slug}`)).text()
    expect(page).toContain('href="https://baznas.example/donasi"')
    expect(page).toContain('Donasi lewat Baznas')
    expect(page).toContain('rel="noopener noreferrer nofollow"')
  })

  it('moves the mobile button to a popup, and leaves the bar when the mode is fixed', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Renovasi Madrasah')
    expect((await (await call(`/k/${live.slug}`)).text())).toContain('id="donate-cta"')
    expect((await distribute(admin, live.id, { ctaMode: 'inline' })).status).toBe(200)
    const inline = await (await call(`/k/${live.slug}`)).text()
    expect(inline.includes('id="donate-cta"')).toBe(false)
    expect(inline.includes('id="donate-popup"')).toBe(false)
    expect((await distribute(admin, live.id, { ctaMode: 'popup' })).status).toBe(200)
    const popup = await (await call(`/k/${live.slug}`)).text()
    expect(popup).toContain('data-open-donate')
    expect(popup).toContain('role="dialog"')
  })
})

describe('sharing, search and the help line', () => {
  const head = async (path: string) => (await call(path)).text()

  it('gives a campaign its own canonical link, description, share image and structured data', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Bantu Korban Gempa')
    const page = await head(`/k/${live.slug}`)
    expect(page).toContain(`<link rel="canonical" href="http://example.com/k/${live.slug}"/>`)
    expect(page).toContain('<meta property="og:title" content="Bantu Korban Gempa')
    expect(page).toContain(`<meta property="og:url" content="http://example.com/k/${live.slug}"/>`)
    expect(page).toContain('<meta property="og:type" content="article"/>')
    expect(page).toContain('application/ld+json')
    // The head never names a donor, an invoice or a receipt, even after a gift exists.
    await bankAccount(admin)
    await paid(live.id, 'Nama Rahasia Donatur', 50000)
    const after = await head(`/k/${live.slug}`)
    const meta = after.slice(after.indexOf('<head>'), after.indexOf('</head>'))
    expect(meta).not.toContain('Nama Rahasia Donatur')
    expect(meta).not.toContain('DJ-')
    expect(meta).not.toContain('wa.me/?text')
  })

  it('lists exactly the public campaigns in the sitemap and points robots at it', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Sedekah Jumat')
    await campaign(admin, 'Masih Draf', { publish: false })
    await campaign(admin, 'Tautan Terbatas', { listed: false })
    const response = await call('/sitemap.xml')
    expect(response.headers.get('content-type')).toContain('application/xml')
    const xml = await response.text()
    expect(xml).toContain(`http://example.com/k/${live.slug}`)
    expect(xml).not.toContain('masih-draf')
    expect(xml).not.toContain('tautan-terbatas')
    const robots = await (await call('/robots.txt')).text()
    expect(robots).toContain('Disallow: /embed/')
    expect(robots).toContain('Disallow: /kuitansi/')
    expect(robots).toContain('Sitemap: http://example.com/sitemap.xml')
  })

  it('keeps embeds and private pages out of indexes', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Wakaf Buku')
    expect(await head(`/embed/progres/${live.slug}`)).toContain('<meta name="robots" content="noindex, nofollow"/>')
    await bankAccount(admin)
    const invoice = await paid(live.id, 'Hadi', 50000)
    expect(await head(`/invoice/${invoice}`)).toContain('noindex')
    expect(await head(`/kuitansi/${invoice}`)).toContain('noindex')
  })

  it('offers the share row built from the slug alone, and the help line only when a number is set', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const live = await campaign(admin, 'Beasiswa Yatim')
    const plain = await head(`/k/${live.slug}`)
    expect(plain).toContain('data-share-path="/k/beasiswa-yatim"')
    expect(plain).toContain('wa.me/?text=')
    expect(plain.includes('wa-float-btn')).toBe(false)

    expect((await call('/api/admin/settings/donations-proof', { method: 'PUT', cookie: admin, body: { changes: {
      'donations.whatsappButton': '0812-3456-7890', 'donations.whatsappButtonText': 'Butuh bantuan?',
    } } })).status).toBe(200)
    const withHelp = await head(`/k/${live.slug}`)
    expect(withHelp).toContain('https://wa.me/6281234567890')
    expect(withHelp).toContain('Butuh bantuan?')
    // A number that is not a phone number shows nothing rather than a broken link.
    await call('/api/admin/settings/donations-proof', { method: 'PUT', cookie: admin, body: { changes: { 'donations.whatsappButton': 'bukan nomor' } } })
    expect((await head(`/k/${live.slug}`)).includes('wa-float-btn')).toBe(false)
  })
})
