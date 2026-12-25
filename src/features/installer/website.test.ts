import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '@/index'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { EMPTY_PAGE, installPath, installTarget, type AppPage, type Offer, type PublicTag, type Release } from './contract'
import { brief, introOf, type PublicApp } from './landing/apps'
import { choiceOf } from './landing/Landing'
import { forgetPublicState, STATE_TTL_MS } from './landing/page'
import { forgetCatalog } from './releases'

// The public website as visitors get it (docs/installer/website/SPEC.md, Acceptance).

const NONE = ['/', '/aplikasi', '/kenapa-cloudflare', '/data-anda', '/panduan', '/biaya']
const OWNER_PAGES = ['/tentang', '/privasi', '/ketentuan']

let admin = ''
beforeEach(async () => {
  forgetPublicState()
  admin = (await bootstrapAdmin()).cookie
  await settings('auth-google', { 'auth.googleEnabled': true, 'auth.googleClientId': 'website-test.apps.googleusercontent.com', 'auth.googleClientSecret': 'website-test-secret' })
  await settings('auth', { 'auth.loginMode': 'google-only', 'auth.publicSignup': true })
})
afterEach(async () => {
  vi.restoreAllMocks()
  await forgetCatalog()
  const listed = await env.RELEASES.list()
  if (listed.objects.length) await env.RELEASES.delete(listed.objects.map(object => object.key))
})

async function settings(section: string, changes: object) {
  const response = await call(`/api/admin/settings/${section}`, { method: 'PUT', cookie: admin, body: { changes } })
  if (!response.ok) throw new Error(await response.text())
  forgetPublicState()
}

type Publish = { release?: Partial<Release>; page?: Partial<AppPage>; versions?: string[] } & Record<string, unknown>
async function publish(usecase: string, title: string, { release, page, versions = ['1.0.0'], ...choices }: Publish = {}) {
  for (const version of versions) {
    await env.RELEASES.put(`${usecase}/${version}/${usecase}-${version}.json`, JSON.stringify({
      format: 1, usecase, version, commit: 'abc', title, description: `Aplikasi ${title}.`, workerName: usecase, migrations: [], secrets: [], r2Buckets: [],
      durableObjects: [], worker: { gzipBytes: 1, freePlan: true }, ...release,
    } satisfies Release))
  }
  const response = await call(`/api/admin/releases/${usecase}`, { method: 'PUT', cookie: admin, body: {
    visible: true, offered_version: versions.at(-1), title: null, description: null, sort: 0, featured: false, icon: 'store', tags: [], page: { ...EMPTY_PAGE, ...page }, ...choices,
  } })
  if (!response.ok) throw new Error(await response.text())
  forgetPublicState()
}
/** Uploads a picture for the app's page. */
function picture(usecase: string, fields: { caption: string; kind: string }) {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.set(key, value)
  body.set('file', new File([new Uint8Array([1])], 'x.webp', { type: 'image/webp' }))
  forgetPublicState()
  return exports.default.fetch(new Request(`http://example.com/api/admin/releases/${usecase}/screenshots`, { method: 'POST', body, headers: { Origin: 'http://example.com', Cookie: admin } }))
}
const files = { r2Buckets: [{ binding: 'FILES', bucketName: 'berkas' }] }
async function html(path: string, cookie = '') {
  const response = await call(path, { cookie })
  expect(response.status, path).toBe(200)
  return response.text()
}
/** What a visitor reads: no tags, scripts, or styles. */
const words = (page: string) => page.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const sitemap = async () => [...(await (await call('/sitemap.xml')).text()).matchAll(/<loc>http:\/\/example\.com([^<]*)<\/loc>/g)].map(match => match[1])

describe('with nothing filled in', () => {
  it('has no empty box, dead link, picture, help, or untrue promise on any page', async () => {
    await publish('resto', 'Resto', { featured: true })
    await publish('cms', 'CMS', { release: files })
    const paths = [...NONE, '/aplikasi/resto', '/aplikasi/cms']
    const pages = new Map(await Promise.all(paths.map(async path => [path, await html(path)] as const)))
    for (const [path, page] of pages) {
      expect(page, path).not.toMatch(/wa\.me|WhatsApp lewat|Tanya lewat|class="bantuan"/)
      expect(page, path).not.toMatch(/href="\/(tentang|privasi|ketentuan)"/)
      expect(words(page), path).not.toMatch(/demo|\bnull\b|undefined|100% aman|tidak mungkin bocor|open source|gratis selamanya|dalam beberapa menit/i)
      expect(page, path).not.toMatch(/<(ul|ol|dl|p|section|h\d|figure|dd|div)(\s[^>]*)?>\s*<\/\1>/)
      expect([...page.matchAll(/<img[^>]+src="([^"]+)"/g)].map(match => match[1]).filter(src => !src!.startsWith('/brand/')), path).toEqual([])
      expect(page.match(/<h1/g), path).toHaveLength(1)
      // Every link inside the site leads to a page, and every fragment to a place on it.
      for (const [, href] of page.matchAll(/href="([/#][^"]*)"/g)) {
        const [target, fragment] = href!.split('#') as [string, string?]
        if (/^\/(brand|src|app|login|signup|websiap|apple)|^\/$/.test(target) && !fragment) continue
        const there = pages.get(target.split('?')[0] || path)
        expect(there, `${path} → ${href}`).toBeDefined()
        if (fragment) expect(there, `${path} → ${href}`).toContain(`id="${fragment}"`)
      }
    }
    for (const path of OWNER_PAGES) expect((await call(path)).status, path).toBe(404)
  })

  it('stands without any app', async () => {
    const page = await html('/')
    expect(page).toContain('Belum ada aplikasi yang bisa dipasang saat ini.')
    expect(page).not.toMatch(/class="(kartu|coba)"|Lihat semua aplikasi \(/)
    expect(await html('/aplikasi')).toContain('Belum ada aplikasi yang bisa dipasang saat ini.')
  })

  it('uses no hard words where ordinary people decide', async () => {
    await publish('resto', 'Resto', { release: files })
    for (const path of ['/', '/aplikasi/resto', '/kenapa-cloudflare']) expect(words(await html(path)), path).not.toMatch(/wrangler|token|vectorize|\bR2\b|\bworker\b/i)
    expect(await html('/')).toContain('akun Cloudflare gratis')
  })
})

describe('Beranda', () => {
  it('shows at most eight apps, featured first and then spread over the categories, and leads to all of them', async () => {
    const entry = (usecase: string, tag: string, featured = false, r2 = false) => ({ offer: { usecase, tags: [tag], featured, r2Buckets: r2 ? files.r2Buckets : [], worker: { gzipBytes: 1, freePlan: true } } as unknown as Offer, app: { screenshot_key: null, screenshots: [] } as unknown as PublicApp })
    const tags = [['usaha', false], ['sekolah', false], ['alat', true]].map(([slug, technical]) => ({ slug, pinned: true, technical }) as PublicTag)
    const all = [entry('pilihan', 'alat', true), entry('u1', 'usaha', false, true), entry('u2', 'usaha'), entry('u3', 'usaha'), entry('s1', 'sekolah'), entry('a1', 'alat'), entry('x1', 'lain')]
    const names = (list: typeof all) => choiceOf(list, tags).map(({ offer }) => offer.usecase)
    expect(names(all)).toEqual(['pilihan', 'u2', 's1', 'u3', 'u1', 'x1', 'a1'])
    expect(names([...all, ...Array.from({ length: 9 }, (_, index) => entry(`k${index}`, 'sekolah'))])).toEqual(['pilihan', 'u2', 's1', 'u3', 'k0', 'u1', 'k1', 'k2'])
    // A card with a picture takes two places: one app fewer, so that the last row is full.
    const pictured = all.map((item, index) => index ? item : { ...item, app: { ...item.app, screenshot_key: 'a.webp' } })
    expect(names([...pictured, ...Array.from({ length: 9 }, (_, index) => entry(`k${index}`, 'sekolah'))])).toHaveLength(7)

    await publish('resto', 'Resto')
    await publish('rahasia', 'Rahasia', { visible: false })
    const page = await html('/?tag=usaha')
    expect(page).toContain('href="/aplikasi">Lihat semua aplikasi (1)</a>')
    expect(page).toContain('id="aplikasi"')
    expect(page).not.toContain('Rahasia')
  })

  it('says "Tanpa kartu" only for an app that needs no payment method', async () => {
    await publish('resto', 'Resto')
    await publish('foto', 'Foto', { release: files })
    await publish('besar', 'Besar', { release: { worker: { gzipBytes: 9e6, freePlan: false } } })
    const page = await html('/')
    const row = (usecase: string) => page.slice(page.indexOf(`href="/aplikasi/${usecase}"`)).split('</li>')[0]
    expect(row('resto')).toContain('Tanpa kartu')
    for (const usecase of ['foto', 'besar']) {
      expect(row(usecase), usecase).not.toContain('Tanpa kartu')
      expect(words(await html(`/aplikasi/${usecase}`)), usecase).not.toMatch(/Tanpa kartu|Rp0 selama.*berbayarnya/i)
    }
    expect(await html('/aplikasi/resto')).toContain('Tanpa kartu')
    expect(await html('/aplikasi/besar')).toContain('perlu paket berbayarnya')
  })

  it('invites to a demo only when one exists', async () => {
    await publish('resto', 'Resto', { featured: true, page: { demo_url: 'https://demo.example.com/' } })
    await publish('bimbel', 'Bimbel', { featured: true })
    const page = await html('/')
    expect(page.match(/href="https:\/\/demo\.example\.com\/"/g)).toHaveLength(1)
    expect(page).toContain('href="#demo"')
    expect(page).not.toContain('Lihat Bimbel') // the demo row holds only apps with a demo
    expect(page.split('href="/aplikasi/resto"')).toHaveLength(2) // and the choice below does not repeat them
    expect(await html('/aplikasi/resto')).toContain('href="https://demo.example.com/"')
    expect(words(await html('/aplikasi/bimbel'))).not.toMatch(/demo/i)
  })

  it('shows uploaded pictures at addresses that never change', async () => {
    await publish('resto', 'Resto', { featured: true })
    expect((await picture('resto', { caption: 'Menu <b>', kind: 'hp' })).status).toBe(201)
    forgetPublicState()
    const [page, app] = [await html('/'), await html('/aplikasi/resto')]
    const src = /src="(\/api\/media\/resto\/[0-9a-f-]{36}\.webp)"/
    expect(page).toContain('class="phones"')
    expect(page).toMatch(src)
    expect(app).toMatch(src)
    expect(app).toContain('Menu &lt;b&gt;')
    expect(app).toContain(`property="og:image" content="http://example.com${src.exec(app)![1]}"`)
  })
})

describe('all apps', () => {
  const shown = async (path: string) => [...(await html(path)).matchAll(/<li[^>]*><a href="\/aplikasi\/([^"]+)"/g)].map(match => match[1])

  beforeEach(async () => {
    for (const [slug, sort, technical, pinned] of [['alat', 1, true, true], ['warung', 2, false, true], ['sekolah', 3, false, true], ['struk', 4, false, false], ['kosong', 5, false, true]] as const) {
      await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: `Tag ${slug}`, slug, sort, technical, pinned } })
    }
    await publish('resto', 'Resto', { tags: ['struk', 'warung', 'sekolah'], page: { summary: 'Kasir rumah makan' } })
    await publish('cms', 'CMS', { tags: ['alat', 'warung'], release: files })
    await publish('blog', 'Blog', { tags: ['sekolah'], release: files, description: 'Menulis cerita. Bisa dengan gambar.' })
    await publish('rahasia', 'Rahasia', { tags: ['warung'], visible: false, page: { summary: 'Kasir rahasia' } })
  })

  it('lists each visible app once, technical ones in their own group at the end', async () => {
    const page = await html('/aplikasi')
    expect(await shown('/aplikasi')).toEqual(['blog', 'resto', 'cms'])
    expect(page.indexOf('Untuk yang paham teknis')).toBeGreaterThan(page.indexOf('href="/aplikasi/resto"'))
    expect(page.indexOf('Untuk yang paham teknis')).toBeLessThan(page.indexOf('href="/aplikasi/cms"'))
    expect(page).toContain('3 aplikasi.')
    // Only filters that find something.
    expect([...page.matchAll(/href="\/aplikasi\?kategori=([^"]+)"/g)].map(match => match[1])).toEqual(['alat', 'warung', 'sekolah'])
  })

  it('finds by words and tag names, and combines and keeps its filters', async () => {
    expect(await shown('/aplikasi?cari=KASIR')).toEqual(['resto'])
    expect(await shown('/aplikasi?cari=gambar+cerita')).toEqual(['blog'])
    expect(await shown('/aplikasi?cari=tag+struk')).toEqual(['resto'])
    expect(await shown('/aplikasi?kategori=warung')).toEqual(['resto', 'cms'])
    expect(await shown('/aplikasi?kategori=warung&kartu=tanpa')).toEqual(['resto'])
    expect(await shown('/aplikasi?kategori=tidak-ada')).toHaveLength(3)
    const page = await html('/aplikasi?cari=tag&kategori=sekolah&kartu=tanpa')
    expect(page).toContain('1 dari 3 aplikasi.')
    expect(page).toContain('href="/aplikasi?cari=tag&amp;kategori=warung&amp;kartu=tanpa"')
    expect(page).toContain('href="/aplikasi?cari=tag&amp;kategori=sekolah"')
    expect(page).toMatch(/<input[^>]+name="cari" value="tag"/)
    expect(page).toContain('<input type="hidden" name="kategori" value="sekolah"/>')
    expect(page).toContain('<input type="hidden" name="kartu" value="tanpa"/>')
    expect(page).toContain('<link rel="canonical" href="http://example.com/aplikasi"/>')
  })

  it('answers kindly when nothing fits, without giving a hidden app away or running what was typed', async () => {
    for (const query of ['cari=rahasia', 'cari=zzz', 'kategori=kosong&cari=zzz']) {
      const page = await html(`/aplikasi?${query}`)
      expect(page).toContain('Belum ada aplikasi yang cocok.')
      expect(await shown(`/aplikasi?${query}`)).toEqual([])
      expect(page).not.toMatch(/Rahasia|0 aplikasi|0 dari/)
    }
    expect(await html(`/aplikasi?cari=${encodeURIComponent('"><img src=x>')}`)).not.toContain('<img src=x')
  })
})

describe('an app page', () => {
  it('shows what the admin filled in', async () => {
    await publish('bimbel', 'Bimbel', { page: { summary: 'Tagihan les', tagline: 'Catat les.', audience: ['Pemilik bimbel'], features: ['Absen siswa'] } })
    const page = await html('/aplikasi/bimbel')
    for (const text of ['Catat les.', 'Untuk siapa', 'Pemilik bimbel', 'Yang bisa dilakukan', 'Absen siswa', '<title>Bimbel: Tagihan les | WebSIAP</title>']) expect(page).toContain(text)
    expect(page).toContain(`href="/login?next=${encodeURIComponent('/app/pasang?app=bimbel&pasang=1')}"`)
    expect(await html('/aplikasi/bimbel', admin)).toContain('href="/app/pasang?app=bimbel&amp;pasang=1"')
  })

  it('puts the first picture beside the title and what the app does before what it asks', async () => {
    await publish('bimbel', 'Bimbel', { page: { audience: ['Pemilik bimbel'], features: ['Absen siswa'], data_sent_version: '1.0.0' } })
    for (const [caption, kind] of [['Beranda', 'laptop'], ['Jadwal', 'hp']]) expect((await picture('bimbel', { caption: caption!, kind: kind! })).status).toBe(201)
    await settings('installer-whatsapp', { 'installer.whatsappOn': true, 'installer.whatsappNumber': '081234567890' })
    const page = await html('/aplikasi/bimbel')
    const top = page.slice(page.indexOf('<h1'), page.indexOf('id="fitur"'))
    expect(top).toContain('alt="Beranda"')
    expect(top).toContain('Tanya lewat WhatsApp')
    expect(page.split('alt="Beranda"')).toHaveLength(2)
    expect(page.split('alt="Jadwal"')).toHaveLength(2)
    const order = ['Pasang Bimbel', 'alt="Beranda"', 'Absen siswa', 'Pemilik bimbel', 'alt="Jadwal"', 'id="perlu"', 'id="data"'].map(text => page.indexOf(text))
    expect(order).toEqual(order.toSorted((a, b) => a - b))
    expect(order).not.toContain(-1)
  })

  it('opens with the first sentence of a long description and keeps the rest for below', async () => {
    await publish('resto', 'Resto', { description: 'Kasir untuk warung. Pesanan masuk ke dapur. Stok ikut berkurang. Laporan tiap hari.' })
    const page = await html('/aplikasi/resto')
    expect(page).toContain('<p class="lede">Kasir untuk warung.</p>')
    expect(page).toContain('<p>Pesanan masuk ke dapur. Stok ikut berkurang.</p><p>Laporan tiap hari.</p>')
    expect(page).not.toMatch(/<h2[^>]*>(Untuk siapa|Yang bisa dilakukan|Tampilan lainnya|Yang baru)/)
    const long = `${'kata '.repeat(40)}akhir.`
    expect(introOf(null, long)).toEqual({ lede: brief(long, 160), about: [long] })
    expect(introOf('Pembuka.', 'Satu. Dua.')).toEqual({ lede: 'Pembuka.', about: ['Satu. Dua.'] })
    expect(introOf(null, null)).toEqual({ lede: null, about: [] })
  })

  it('is missing for a hidden or unknown app, which no public answer gives away', async () => {
    const secret = { summary: 'RINGKASAN-X', tagline: 'PEMBUKA-X', audience: ['SIAPA-X'], features: ['FITUR-X'], demo_url: 'https://x-demo.example.com/', data_sent: [{ service: 'LAYANAN-X', what: 'DATA-X', when: 'selalu' as const }], data_sent_version: '1.0.0' }
    await publish('resto', 'Resto')
    await publish('rahasia', 'Judul-X', { visible: false, page: secret })
    for (const path of ['/aplikasi/rahasia', '/aplikasi/tidak-ada']) {
      const response = await call(path)
      expect(response.status, path).toBe(404)
      const page = await response.text()
      expect(page).toContain('<meta name="robots" content="noindex"')
      expect(page).not.toContain('rel="canonical"')
      expect(page).toContain('Halaman tidak ditemukan')
    }
    for (const path of [...NONE, '/aplikasi/rahasia', '/aplikasi/resto', '/sitemap.xml', '/robots.txt', '/api/releases', '/api/releases/rahasia', '/api/installer/config']) {
      expect(await (await call(path)).text(), path).not.toMatch(/-X|x-demo|"rahasia"|aplikasi\/rahasia/)
    }
    // Nor does the public API carry page data of a visible app's settings.
    await publish('resto', 'Resto', { page: secret })
    expect(await (await call('/api/releases')).text()).not.toMatch(/-X|x-demo/)
  })

  it('says where the data goes in each state, never "nothing" when nobody checked', async () => {
    const sent = [{ service: 'WhatsApp', what: 'Nomor orang tua', when: 'tombol' as const }]
    const box = async (page: Partial<AppPage>, offered = '1.0.0') => {
      await publish('bimbel', 'Bimbel', { page, versions: ['1.0.0', '1.1.0'], offered_version: offered })
      return words((await html('/aplikasi/bimbel')).split('Dikirim ke mana')[1]!.split('Lihat siapa saja')[0]!)
    }
    expect(await box({})).toContain('Belum kami periksa. Jangan anggap tidak ada data yang dikirim.')
    const draft = await box({ data_sent: sent })
    expect(draft).toContain('Daftar ini belum selesai kami periksa.')
    expect(draft).toContain('Saat tombolnya ditekan')
    const checked = await box({ data_sent: sent, data_sent_version: '1.0.0' })
    expect(checked).toContain('Diperiksa pada versi 1.0.0.')
    expect(checked).not.toMatch(/tidak menemukan|bisa berubah/)
    expect(await box({ data_sent_version: '1.0.0' })).toContain('Kami tidak menemukan pengiriman ke layanan lain. Diperiksa pada versi 1.0.0.')
    expect(await box({ data_sent: sent, data_sent_version: '1.0.0' }, '1.1.0')).toContain('Versi yang dipasang sekarang 1.1.0, jadi daftarnya bisa berubah.')
  })

  it('names file storage and the search index only when the release has them', async () => {
    const where = async () => words((await html('/aplikasi/foto')).split('Data disimpan di mana')[1]!.split('Dikirim ke mana')[0]!)
    await publish('foto', 'Foto')
    expect(await where()).toContain('Foto tidak memakai penyimpanan berkas.')
    expect(await where()).not.toContain('Indeks')
    await forgetCatalog()
    await publish('foto', 'Foto', { release: { ...files, vectorize: [{ binding: 'V', dimensions: 1, metric: 'cosine', metadataIndexes: [] }] } })
    expect(await where()).toContain('Foto dan berkas ada di penyimpanan berkas akun yang sama. Indeks pencariannya juga')
  })

  it('escapes everything an admin types, in the page, its metadata, and its structured data', async () => {
    const evil = (name: string) => `</script><img src=x onerror=${name}>"'&`
    await publish('jahat', 'Jahat', {
      title: evil('judul'), description: evil('deskripsi'), featured: true, tags: ['usaha'],
      page: { summary: evil('ringkasan'), tagline: evil('pembuka'), audience: [evil('siapa')], features: [evil('fitur')], data_sent: [{ service: evil('layanan'), what: evil('isi'), when: 'selalu' }] },
    })
    await call('/api/admin/tags/usaha', { method: 'PUT', cookie: admin, body: { name: '<img src=x onerror=tag>', icon: 'store', sort: 0, pinned: true } })
    await settings('site', { 'site.title': evil('situs') })
    await settings('installer-about', { 'installer.ownerName': evil('nama'), 'installer.ownerCity': evil('kota'), 'installer.contactEmail': 'halo&co@contoh.id', 'installer.aboutStory': evil('cerita') })
    await settings('installer-legal', { 'installer.privacyOn': true, 'installer.termsOn': true, 'installer.backupRetentionDays': 30, 'installer.licenseName': evil('lisensi'), 'installer.sourceUrl': 'https://contoh.id/"onclick=kode' })
    await settings('installer-whatsapp', { 'installer.whatsappOn': true, 'installer.whatsappNumber': '081234567890', 'installer.whatsappMessage': evil('pesan'), 'installer.whatsappHours': evil('jam') })
    for (const path of [...NONE, ...OWNER_PAGES, '/aplikasi/jahat', '/aplikasi/hilang']) {
      const page = await (await call(path)).text()
      expect(page, path).not.toContain('<img src=x')
      expect(page, path).not.toMatch(/="[^"]*"onclick/)
      for (const [, json] of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) expect(() => JSON.parse(json!), path).not.toThrow()
    }
    const page = await html('/aplikasi/jahat')
    const [, json] = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page)!
    expect(JSON.parse(json!).itemListElement.map((step: { name: string; item: string }) => [step.name, step.item])).toEqual([['Aplikasi', 'http://example.com/aplikasi'], [evil('judul'), 'http://example.com/aplikasi/jahat']])
    expect(await (await call('/sitemap.xml')).text()).not.toContain('<img')
  })
})

describe('what changed in each version', () => {
  const note = async (usecase: string, version: string, notes: string) => {
    const response = await call(`/api/admin/releases/${usecase}/notes/${version}`, { method: 'PUT', cookie: admin, body: { notes } })
    expect(response.status).toBe(200)
    forgetPublicState()
  }

  it('shows notes up to the offered version, newest first, and a newer one only once it is offered', async () => {
    const versions = ['0.9.0', '0.10.0', '0.11.0', '1.0.0']
    await publish('resto', 'Resto', { versions, offered_version: '0.11.0' })
    await note('resto', '0.9.0', 'CATATAN-LAMA')
    await note('resto', '0.10.0', 'Pengantar.\n- Struk <b>lebih</b> rapi\n- Dua\n- Tiga\n- BARIS-KELIMA')
    await note('resto', '1.0.0', 'BELUM-DITAWARKAN')
    const history = await html('/aplikasi/resto/perubahan')
    expect([...history.matchAll(/<h2>Versi ([\d.]+)/g)].map(match => match[1])).toEqual(['0.10.0', '0.9.0'])
    expect(history).toContain('<p>Pengantar.</p><ul><li>Struk &lt;b&gt;lebih&lt;/b&gt; rapi</li>')
    expect(history).toContain('Belum ada catatan untuk versi: 0.11.0.')
    expect(history).toContain('<title>Yang baru di Resto | WebSIAP</title>')
    expect(history).toContain('<link rel="canonical" href="http://example.com/aplikasi/resto/perubahan"/>')
    const page = await html('/aplikasi/resto')
    expect(page).toContain('id="baru"')
    expect(page).toContain('href="/aplikasi/resto/perubahan"')
    expect(page).toContain('Versi 0.10.0')
    expect(page).not.toMatch(/CATATAN-LAMA|BARIS-KELIMA/)
    for (const path of ['/', '/aplikasi', '/aplikasi/resto', '/aplikasi/resto/perubahan', '/api/releases', '/sitemap.xml']) expect(await (await call(path)).text(), path).not.toMatch(/BELUM-DITAWARKAN|1\.0\.0/)

    await publish('resto', 'Resto', { versions })
    expect(await html('/aplikasi/resto')).toContain('BELUM-DITAWARKAN')
    expect(await html('/aplikasi/resto/perubahan')).toContain('BELUM-DITAWARKAN')
  })

  it('gives nothing away of a hidden app, and leads to the app page without notes', async () => {
    await publish('rahasia', 'Rahasia', { visible: false })
    await note('rahasia', '1.0.0', 'CATATAN-RAHASIA')
    const stub = env.DB.get(env.DB.idFromName('main'))
    expect(await stub.installerPublicNotes('rahasia')).toEqual({})
    for (const usecase of ['rahasia', 'tidak-ada']) {
      const response = await call(`/aplikasi/${usecase}/perubahan`)
      expect(response.status).toBe(404)
      expect(await response.text()).not.toMatch(/RAHASIA|Rahasia/)
    }
    await publish('resto', 'Resto')
    expect(await html('/aplikasi/resto')).not.toMatch(/Yang baru|perubahan"/)
    const history = await call('/aplikasi/resto/perubahan')
    expect([history.status, history.headers.get('location')]).toEqual([302, '/aplikasi/resto'])
  })
})

describe('what an admin fills in', () => {
  it('brings the WhatsApp help, with the right number and the app\'s name, and takes it away again', async () => {
    await publish('resto', 'Resto Bu Sri')
    await settings('installer-whatsapp', { 'installer.whatsappOn': true })
    expect(await html('/')).not.toContain('wa.me') // no number yet
    await settings('installer-whatsapp', { 'installer.whatsappNumber': '0812-3456-7890', 'installer.whatsappHours': 'Senin, 09.00 WIB' })
    const link = (app: string) => `https://wa.me/6281234567890?text=${encodeURIComponent(`Halo WebSIAP, saya ingin bertanya tentang ${app}.`)}`
    for (const path of NONE) expect(await html(path), path).toContain(link('aplikasi WebSIAP'))
    const page = await html('/aplikasi/resto')
    expect(page).toContain(link('Resto Bu Sri'))
    expect(page).toContain('Senin, 09.00 WIB')
    await settings('installer-whatsapp', { 'installer.whatsappOn': false })
    for (const path of [...NONE, '/aplikasi/resto']) expect(await html(path), path).not.toMatch(/wa\.me|bantuan-judul/)
  })

  it('brings Tentang, Privasi, and Ketentuan with their links, each only when complete', async () => {
    await settings('installer-about', { 'installer.ownerName': 'Contoh', 'installer.contactEmail': 'halo@contoh.id' })
    await settings('installer-legal', { 'installer.privacyOn': true })
    for (const path of OWNER_PAGES) expect((await call(path)).status, path).toBe(404) // no story, no backup period, terms off
    await settings('installer-about', { 'installer.aboutStory': 'Satu.\n\nDua.' })
    await settings('installer-legal', { 'installer.termsOn': true, 'installer.backupRetentionDays': 30, 'installer.licenseName': 'Lisensi Contoh' })
    const home = await html('/')
    for (const path of OWNER_PAGES) {
      expect(home).toContain(`href="${path}"`)
      expect(await html(path), path).toContain('mailto:halo@contoh.id')
    }
    expect(await html('/tentang')).toContain('<p>Satu.</p><p>Dua.</p>')
    const privacy = await html('/privasi')
    expect(privacy).toContain('paling lama 30 hari')
    expect(privacy).toContain('nomor pengenal akun Google')
    expect(privacy).not.toContain('Kami menghapus obrolan')
    expect(await html('/ketentuan')).toContain('Lisensi Contoh')
    expect(await sitemap()).toEqual([...NONE, ...OWNER_PAGES])
  })

  it('explains the Cloudflare account and the workers.dev address where the installer links to', async () => {
    const guide = await html('/panduan')
    for (const id of ['akun-cloudflare', 'alamat']) expect(guide).toContain(`id="${id}"`)
    expect(guide).toContain('href="https://dash.cloudflare.com/sign-up"')
    expect(guide).toContain('href="https://dash.cloudflare.com/?to=/:account/workers-and-pages"')
  })

  it('stops saying the code is public once its address is emptied', async () => {
    expect(await html('/data-anda')).toContain('Kode programnya bisa dilihat siapa saja')
    await settings('installer-legal', { 'installer.sourceUrl': '' })
    expect(await html('/data-anda')).not.toContain('Kode programnya')
  })

  it('names the app that reads our region data only while it is in the catalog', async () => {
    expect(await html('/data-anda')).not.toContain('daftar wilayah')
    await publish('shopkit', 'Shopkit')
    expect(await html('/data-anda')).toContain('Shopkit mengambil daftar wilayah dari layanan kami.')
  })
})

describe('signing in, on the public pages', () => {
  it('follows the login mode and whether new accounts are allowed', async () => {
    await publish('resto', 'Resto')
    const google = await html('/')
    expect(google).toContain('Masuk ke WebSIAP dengan Google')
    expect(google).not.toMatch(/href="\/signup"|>Daftar<|nama pengguna/i)
    expect(await html('/aplikasi/resto')).toContain('Akun Google')
    expect(await html('/panduan')).not.toContain('href="/signup"')

    await settings('auth', { 'auth.loginMode': 'password' })
    const password = await html('/')
    expect(password).toContain('href="/signup">Daftar</a>')
    expect(password).toContain('Pilih nama pengguna dan kata sandi.')
    expect(await html('/aplikasi/resto')).toContain('Akun WebSIAP')

    for (const mode of ['password', 'google-only']) {
      await settings('auth', { 'auth.loginMode': mode, 'auth.publicSignup': false })
      for (const path of [...NONE, '/aplikasi/resto']) expect(await html(path), `${mode} ${path}`).not.toMatch(/href="\/signup"|>Daftar<|dibuat saat pertama kali masuk/)
      expect(await html('/')).toContain('Pendaftaran akun baru sedang ditutup.')
    }
    expect(await html('/', admin)).toContain('href="/app">Aplikasi saya</a>')
  })
})

describe('metadata and quotas', () => {
  it('gives each page its own title, description, and canonical address, and lists exactly the pages that exist', async () => {
    await publish('resto', 'Resto')
    await publish('rahasia', 'Rahasia', { visible: false })
    const paths = [...NONE, '/aplikasi/resto']
    const heads = await Promise.all(paths.map(async path => {
      const page = await html(`${path}?tag=x`)
      expect(page).toContain(`<link rel="canonical" href="http://example.com${path}"/>`)
      expect(page).toContain('property="og:image" content="http://example.com/brand/icon-512.png"')
      return [/<title>([^<]+)<\/title>/.exec(page)![1], /name="description" content="([^"]+)"/.exec(page)![1]]
    }))
    for (const column of [0, 1]) expect(new Set(heads.map(head => head[column])).size).toBe(paths.length)
    expect(await sitemap()).toEqual(paths)
    const robots = await (await call('/robots.txt')).text()
    expect(robots).toContain('Allow: /api/media/')
    expect(robots).toContain('Sitemap: http://example.com/sitemap.xml')
    expect(robots).not.toMatch(/Disallow: \/(ap)?$/m)
  })

  it('asks for the session only with a cookie, and for the state once a minute', async () => {
    await publish('resto', 'Resto')
    const calls: string[] = []
    const visit = async (path: string, cookie = '') => {
      const stub = env.DB.get(env.DB.idFromName('main'))
      const counted = new Proxy({}, { get: (_, method) => { calls.push(String(method)); return (...args: unknown[]) => (stub as unknown as Record<PropertyKey, (...args: unknown[]) => unknown>)[method]!(...args) } })
      const DB = { idFromName: (name: string) => env.DB.idFromName(name), get: () => counted } as unknown as typeof env.DB
      const context = createExecutionContext()
      const response = await worker.fetch(new Request(`http://example.com${path}`, { headers: { Cookie: cookie } }), { ...env, DB }, context)
      const text = await response.text()
      await waitOnExecutionContext(context)
      return text
    }
    for (const path of ['/', '/aplikasi/resto', '/data-anda', '/aplikasi/resto']) await visit(path)
    expect(calls).toEqual(['publicSettings', 'installerPublicState', 'publicSettings', 'installerPublicNotes', 'publicSettings', 'publicSettings'])
    expect((await call('/')).headers.get('cache-control')).toBe('private, no-cache')

    // A visitor sees an admin's change within a minute; whoever is signed in sees it at once.
    await call('/api/admin/releases/resto', { method: 'PUT', cookie: admin, body: { visible: false, offered_version: '1.0.0', title: null, description: null, sort: 0, featured: false, icon: 'store', tags: [] } })
    expect(await html('/')).toContain('/aplikasi/resto')
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + STATE_TTL_MS)
    expect(await html('/')).not.toContain('/aplikasi/resto')
    vi.mocked(Date.now).mockRestore()
    calls.length = 0
    await visit('/', admin)
    expect(calls.toSorted()).toEqual(['authStatus', 'installerPublicState', 'publicSettings'])
  })

  it('cuts a long description at a word', () => {
    expect(brief(' Satu  dua\ntiga ', 20)).toBe('Satu dua tiga')
    expect(brief('Satu dua, tiga empat', 12)).toBe('Satu dua…')
    expect(brief('x'.repeat(30), 10)).toHaveLength(10)
    expect(brief(null, 10)).toBeNull()
  })
})

describe('from an app page to its install form', () => {
  const target = '/app/pasang?app=resto&pasang=1'
  const login = `/login?next=${encodeURIComponent(target)}`

  it.each(['google-only', 'password'])('keeps the chosen app through sign-in in %s mode', async mode => {
    await settings('auth', { 'auth.loginMode': mode, 'auth.publicSignup': true })
    await publish('resto', 'Resto')
    expect(await html('/aplikasi/resto')).toContain(`href="${login}"`)
    expect((await call(login)).status).toBe(200)
    // An account made on the way: with a password it goes on from /signup, with Google /signup leads back to /login.
    const signup = await call(`/signup?next=${encodeURIComponent(target)}`)
    if (mode === 'password') expect(signup.status).toBe(200)
    else expect(signup.headers.get('location')).toBe(login)
    if (mode === 'google-only') {
      const start = await call(`/api/auth/google/start?next=${encodeURIComponent(target)}`)
      expect(start.headers.get('location')).toMatch(/^https:\/\/accounts\.google\.com\//)
    }
    const signedIn = await call(login, { cookie: admin })
    expect(signedIn.headers.get('location')).toBe(target)
    expect((await call(target, { cookie: admin })).status).toBe(200)
    // The session ended in the meantime: sign in, then on to the same form.
    expect((await call(target)).headers.get('location')).toBe(login)
  })

  it('opens the form only for an app the catalog offers', () => {
    const releases = [{ usecase: 'resto' }] as Offer[]
    const of = (path: string) => installTarget(new URL(path, 'http://example.com').searchParams, releases)
    expect(installPath('resto')).toBe(target)
    expect(of(target)?.usecase).toBe('resto')
    for (const path of ['/app/pasang', '/app/pasang?app=resto', '/app/pasang?app=rahasia&pasang=1', '/app/pasang?pasang=1']) expect(of(path), path).toBeNull()
  })
})
