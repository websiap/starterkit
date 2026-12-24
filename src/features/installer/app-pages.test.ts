import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { applyMigrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import { EMPTY_PAGE, mediaUrl, type AdminApp, type AdminTag, type AppPage, type AppSettings, type Release, type Screenshot } from './contract'
import { forgetCatalog } from './releases'
import { siteInfoOf, whatsappDigits, type SiteValues } from './site'

// The data behind the public website (docs/installer/website/SPEC.md §4).

const release = (version: string): Release => ({
  format: 1, usecase: 'bimbel', version, commit: 'abc', title: 'Bimbel', description: 'Les dan tagihan.', workerName: 'bimbel',
  migrations: [], secrets: [], r2Buckets: [], durableObjects: [], worker: { gzipBytes: 1, freePlan: true },
})
const choices = { visible: true, offered_version: '0.3.0', follow_latest: false, title: null, description: null, sort: 0, featured: false, icon: 'store', tags: [] }
const page: AppPage = {
  summary: 'Absensi dan tagihan les', tagline: 'Catat kehadiran dan tagihan siswa.', audience: ['Bimbel kecil', 'Guru les'], features: ['Absen siswa'],
  demo_url: 'https://demo.example.com/masuk', data_sent: [{ service: 'WhatsApp', what: 'Nomor orang tua', when: 'tombol' }], data_sent_version: '0.2.1',
}

let admin = ''
const save = (body: unknown, cookie = admin) => call('/api/admin/releases/bimbel', { method: 'PUT', cookie, body })
const savePage = async (change: object) => {
  const response = await save({ ...choices, page: { ...page, ...change } })
  return { status: response.status, body: await response.json<AppSettings & { error?: string }>() }
}
const stored = async () => (await database(env).installerGetApp('bimbel'))!

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  for (const version of ['0.2.1', '0.3.0']) await env.RELEASES.put(`bimbel/${version}/bimbel-${version}.json`, JSON.stringify(release(version)))
})
afterEach(async () => {
  await forgetCatalog()
  const listed = await env.RELEASES.list()
  if (listed.objects.length) await env.RELEASES.delete(listed.objects.map(object => object.key))
})

describe('installer_0008_app_pages', () => {
  it('keeps existing apps, tags, card pictures, and installations, with nothing claimed about their data', async () => {
    const result = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => {
      const { sql } = state.storage
      // Back to a database that has applied up to 0007, with data in it.
      sql.exec('DROP TABLE installer_screenshots')
      for (const column of ['summary', 'tagline', 'audience', 'features', 'demo_url', 'data_sent', 'data_sent_version']) sql.exec(`ALTER TABLE installer_apps DROP COLUMN ${column}`)
      sql.exec('ALTER TABLE installer_tags DROP COLUMN technical')
      sql.exec("DELETE FROM _migrations WHERE name = 'installer_0008_app_pages'")
      sql.exec("INSERT INTO users (username, password_hash, role) VALUES ('lama', 'x', 'member')")
      sql.exec("INSERT INTO installer_tags (slug, name, pinned) VALUES ('developer', 'Developer', 1)")
      sql.exec("INSERT INTO installer_apps (usecase, visible, offered_version, title, sort, featured, icon, screenshot_key) VALUES ('cms', 1, '0.1.0', 'Situs', 3, 1, 'newspaper', '_media/cms/a.png')")
      sql.exec("INSERT INTO installer_app_tags (usecase, tag_slug) VALUES ('cms', 'developer')")
      sql.exec("INSERT INTO installer_installations (user_id, account_id, account_name, worker_name, usecase, version, host) VALUES (1, '0123456789abcdef0123456789abcdef', 'Toko', 'cms', 'cms', '0.1.0', 'cms.toko.workers.dev')")
      const before = sql.exec('SELECT * FROM installer_apps').toArray()[0]!
      applyMigrations(state.storage)
      return {
        before, after: sql.exec('SELECT * FROM installer_apps').toArray(),
        tags: sql.exec<{ slug: string; technical: number }>('SELECT slug, technical FROM installer_tags').toArray(),
        links: sql.exec('SELECT usecase, tag_slug FROM installer_app_tags').toArray(),
        installations: sql.exec('SELECT worker_name FROM installer_installations').toArray(),
      }
    })
    expect(result.after).toEqual([{ ...result.before, summary: null, tagline: null, audience: '[]', features: '[]', demo_url: null, data_sent: '[]', data_sent_version: null }])
    expect(result.tags.filter(tag => tag.technical).map(tag => tag.slug)).toEqual(['developer'])
    expect(result.tags).toHaveLength(6)
    expect(result.links).toEqual([{ usecase: 'cms', tag_slug: 'developer' }])
    expect(result.installations).toEqual([{ worker_name: 'cms' }])
  })
})

describe('the page of an app', () => {
  it('starts empty, saves what an admin types, and keeps it when a client does not send it', async () => {
    expect((await save(choices)).status).toBe(200)
    expect((await stored()).page).toEqual(EMPTY_PAGE)
    const { status, body } = await savePage({ summary: '  Absensi   dan tagihan les ', audience: ['Bimbel kecil', '  ', 'Guru les'] })
    expect(status).toBe(200)
    expect(body.page).toEqual(page)
    expect((await save({ ...choices, sort: 4 })).status).toBe(200) // an open tab from before this version, or an MCP tool
    expect(await stored()).toMatchObject({ sort: 4, page })
    expect((await savePage(EMPTY_PAGE)).body.page).toEqual(EMPTY_PAGE)
  })

  it('refuses each bad field with its message and changes nothing', async () => {
    await savePage({})
    const row = { service: 'WhatsApp', what: 'Nomor', when: 'tombol' }
    for (const [change, error] of [
      [{ summary: 'x'.repeat(81) }, 'Ringkasan maksimal 80 karakter.'],
      [{ tagline: 'x'.repeat(161) }, 'Kalimat pembuka maksimal 160 karakter.'],
      [{ audience: Array(7).fill('x') }, 'Untuk siapa: isi paling banyak 6 baris, masing-masing 100 karakter.'],
      [{ features: ['x'.repeat(121)] }, 'Yang bisa dilakukan: isi paling banyak 12 baris, masing-masing 120 karakter.'],
      ...['http://demo.example.com', 'javascript:alert(1)', 'https://budi:rahasia@demo.example.com', 'https://', `https://a.id/${'x'.repeat(200)}`].map(demo_url => [{ demo_url }, 'Alamat demo harus diawali https://.'] as const),
      [{ data_sent: [{ ...row, what: ' ' }] }, 'Isi nama layanan dan data yang dikirim.'],
      [{ data_sent: Array(13).fill(row) }, 'Maksimal 12 layanan per aplikasi.'],
      [{ data_sent: [{ ...row, when: 'kadang' }] }, 'Data halaman aplikasi tidak valid.'],
      [{ data_sent: null }, 'Data halaman aplikasi tidak valid.'],
      [{ data_sent_version: '9.9.9' }, 'Versi yang diperiksa tidak ada.'],
      [{ data_sent_version: 'terbaru' }, 'Versi yang diperiksa tidak ada.'],
    ] as const) expect(await savePage(change), JSON.stringify(change).slice(0, 60)).toEqual({ status: 400, body: { error } })
    expect((await stored()).page).toEqual(page)
    expect((await save({ ...choices, page }, await accountSession(admin, 'alice'))).status).toBe(403)
  })

  it('takes the longest values its form allows, quotes included', async () => {
    const long = {
      summary: '"'.repeat(80), tagline: '"'.repeat(160), audience: Array(6).fill('"'.repeat(100)), features: Array(12).fill('"'.repeat(120)),
      data_sent: Array(12).fill({ service: '"'.repeat(60), what: '"'.repeat(160), when: 'selalu' }),
    }
    expect(await savePage(long)).toMatchObject({ status: 200, body: { page: long } })
  })
})

describe('the pictures of an app\'s page', () => {
  const PATH = '/api/admin/releases/bimbel/screenshots'
  const add = async (caption: string, { cookie = admin, kind = 'hp', type = 'image/webp' } = {}) => {
    const form = new FormData()
    form.append('file', new File([new Uint8Array([1, 2, 3])], 'layar', { type }))
    form.append('caption', caption)
    form.append('kind', kind)
    const response = await exports.default.fetch(new Request(ORIGIN + PATH, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: cookie } }))
    return { status: response.status, body: await response.json<{ screenshot: Screenshot; error?: string }>() }
  }
  const files = async () => (await env.RELEASES.list({ prefix: '_media/' })).objects.map(object => object.key)
  const captions = async () => (await stored()).screenshots.map(shot => shot.caption)

  it('adds, orders, serves without the database, and removes them, leaving the card picture alone', async () => {
    const { body: { screenshot: first } } = await add('  Tagihan   bulan ini ')
    expect(first).toMatchObject({ caption: 'Tagihan bulan ini', kind: 'hp', sort: 0 })
    expect((await add('Absensi', { kind: 'laptop' })).body.screenshot).toMatchObject({ kind: 'laptop', sort: 1 })
    expect(await stored()).toMatchObject({ visible: false, screenshot_key: null }) // added before the app was saved: still hidden
    expect((await call(`${PATH}/${first.id}`, { method: 'PUT', cookie: admin, body: { caption: 'Tagihan', kind: 'hp', sort: 9 } })).status).toBe(200)
    expect(await captions()).toEqual(['Absensi', 'Tagihan'])

    const served = await call(mediaUrl(first.key))
    expect(served.headers.get('content-type')).toBe('image/webp')
    expect(served.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    for (const file of ['..%2Fbimbel-0.3.0.json', 'bimbel-0.3.0.json', 'x.png', `${crypto.randomUUID()}.webp`]) expect((await call(`/api/media/bimbel/${file}`)).status, file).toBe(404)

    expect((await call(`${PATH}/${first.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await captions()).toEqual(['Absensi'])
    expect(await files()).toEqual([(await stored()).screenshots[0]!.key])
    expect((await call(`${PATH}/${first.id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
  })

  it('refuses a missing caption, another file type, a ninth picture, another app\'s picture, and a member, keeping no file', async () => {
    expect(await add(' ')).toEqual({ status: 400, body: { error: 'Isi keterangan gambar.' } })
    expect(await add('x'.repeat(81))).toEqual({ status: 400, body: { error: 'Keterangan gambar maksimal 80 karakter.' } })
    expect(await add('Layar', { kind: 'tv' })).toEqual({ status: 400, body: { error: 'Pilih layar HP atau laptop.' } })
    expect(await add('Layar', { type: 'image/svg+xml' })).toEqual({ status: 400, body: { error: 'Pilih gambar PNG, JPEG, atau WebP.' } })
    const member = await accountSession(admin, 'alice')
    expect((await add('Layar', { cookie: member })).status).toBe(403)
    expect(await files()).toEqual([])
    for (let i = 0; i < 8; i++) expect((await add(`Layar ${i}`)).status).toBe(201)
    expect(await add('Layar 9')).toEqual({ status: 400, body: { error: 'Maksimal 8 tangkapan layar per aplikasi.' } })
    expect(await files()).toHaveLength(8)
    const { id } = (await stored()).screenshots[0]!
    expect((await call(`/api/admin/releases/resto/screenshots/${id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await call(`${PATH}/${id}`, { method: 'PUT', cookie: member, body: { caption: 'x', kind: 'hp', sort: 0 } })).status).toBe(403)
    const { apps } = await (await call('/api/admin/releases', { cookie: admin })).json<{ apps: AdminApp[] }>()
    expect(apps[0]!.settings!.screenshots).toHaveLength(8)
  })
})

describe('technical groups', () => {
  it('are set per tag and kept by a client that does not send the field', async () => {
    const put = async (body: object) => (await (await call('/api/admin/tags/alat', { method: 'PUT', cookie: admin, body })).json<{ tag: AdminTag }>()).tag.technical
    const created = await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: 'Alat', technical: true } })
    expect(await created.json()).toMatchObject({ tag: { slug: 'alat', technical: true } })
    const tag = { name: 'Alat', icon: 'tag', sort: 0, pinned: true }
    expect(await put(tag)).toBe(true)
    expect(await put({ ...tag, technical: false })).toBe(false)
    expect((await call('/api/admin/tags/alat', { method: 'PUT', cookie: admin, body: { ...tag, technical: 'ya' } })).status).toBe(400)
  })
})

describe('what only the owner can say', () => {
  const saveSection = (section: string, changes: object) => call(`/api/admin/settings/${section}`, { method: 'PUT', cookie: admin, body: { changes } })

  it('is empty until filled in, and never sent to visitors as a public setting', async () => {
    expect((await database(env).installerPublicState()).info).toEqual({ help: null, owner: null, about: null, backupDays: null, privacy: null, terms: false, license: null, sourceUrl: 'https://github.com/websiap/starterkit' })
    expect((await saveSection('installer-whatsapp', { 'installer.whatsappNumber': '0812-3456-7890' })).status).toBe(200)
    expect((await database(env).installerPublicState()).info.help).toBeNull() // a number, but switched off
    for (const path of ['/', '/login', '/api/auth/settings']) expect(await (await call(path)).text(), path).not.toContain('0812-3456-7890')
    expect((await saveSection('installer-whatsapp', { 'installer.whatsappOn': true })).status).toBe(200)
    expect((await database(env).installerPublicState()).info.help).toEqual({ number: '6281234567890', message: 'Halo WebSIAP, saya ingin bertanya tentang {aplikasi}.', hours: null })
  })

  it('refuses a bad number, an empty message, a bad email, and addresses that are not https', async () => {
    for (const [section, key, value, error] of [
      ['installer-whatsapp', 'installer.whatsappNumber', '021-555', 'Nomor WhatsApp tidak valid. Contoh: 0812-3456-7890.'],
      ['installer-whatsapp', 'installer.whatsappMessage', ' ', 'Isi pesan pembuka.'],
      ['installer-about', 'installer.contactEmail', 'halo', 'Email tidak valid.'],
      ['installer-legal', 'installer.sourceUrl', 'http://contoh.id', 'Alamat harus diawali https://.'],
    ] as const) {
      const response = await saveSection(section, { [key]: value })
      expect(response.status, key).toBe(422)
      expect(await response.json(), key).toMatchObject({ errors: { [key]: error } })
    }
  })

  it('reads the ways people write a mobile number', () => {
    for (const typed of ['0812-3456-7890', '+62 812 3456 7890', '62812 3456 7890', '(0812) 3456.7890']) expect(whatsappDigits(typed), typed).toBe('6281234567890')
    for (const typed of ['', '0212345678', '0812', '0812-3456-7890 ext 1', '+1 202 555 0100', '08123456789012345']) expect(whatsappDigits(typed), typed).toBeNull()
  })

  it('lets a page exist only with everything it must say', () => {
    const full: SiteValues = {
      whatsappOn: true, whatsappNumber: '081234567890', whatsappMessage: 'Halo', whatsappHours: '', whatsappRetentionDays: 0,
      ownerName: 'Contoh', ownerCity: '', contactEmail: 'halo@contoh.id', aboutStory: 'Cerita.', privacyOn: true, termsOn: true, backupRetentionDays: 30,
      licenseName: 'MIT', licenseUrl: '', sourceUrl: '',
    }
    expect(siteInfoOf(full)).toEqual({
      help: { number: '6281234567890', message: 'Halo', hours: null }, owner: { name: 'Contoh', email: 'halo@contoh.id', city: null }, about: 'Cerita.',
      backupDays: 30, privacy: { backupDays: 30, chatDays: null }, terms: true, license: { name: 'MIT', url: null }, sourceUrl: null,
    })
    for (const missing of [{ ownerName: '' }, { contactEmail: '' }]) expect(siteInfoOf({ ...full, ...missing })).toMatchObject({ owner: null, about: null, privacy: null, terms: false })
    expect(siteInfoOf({ ...full, aboutStory: '' }).about).toBeNull()
    expect(siteInfoOf({ ...full, backupRetentionDays: 0 }).privacy).toBeNull()
    expect(siteInfoOf({ ...full, privacyOn: false, termsOn: false })).toMatchObject({ privacy: null, terms: false })
  })
})
