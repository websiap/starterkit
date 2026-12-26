import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env, exports } from 'cloudflare:workers'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import { changesSince, EMPTY_PAGE, releaseSize, slugifyTag, type AdminApp, type AdminInstallation, type AdminTag, type AppInput, type AppSettings, type Catalog, type InstallationsSummary, type MyInstallations, type Offer, type OfferDetail, type Release } from './contract'
import { CLOUDFLARE_API } from './relay'
import { catalog as readCatalog, catalogMemory, CATALOG_TTL_MS, forgetCatalog, versionDates } from './releases'

const release = (usecase: string, version: string, title: string | null): Release => ({
  format: 1, usecase, version, commit: 'abc', title, description: title && `${title} untuk usaha Anda.`, workerName: usecase,
  migrations: ['0001_auth'], secrets: [], r2Buckets: [], durableObjects: [{ name: 'DB', class_name: 'X' }], worker: { gzipBytes: 1000, freePlan: true },
})

async function publish(entry: Release) {
  const prefix = `${entry.usecase}/${entry.version}/${entry.usecase}-${entry.version}`
  await env.RELEASES.put(`${prefix}.json`, JSON.stringify(entry))
  await env.RELEASES.put(`${prefix}.zip`, new Uint8Array([80, 75, 5, 6]))
  await env.RELEASES.put(`${prefix}.zip.sha256`, `${'ab'.repeat(32)}  ${entry.usecase}-${entry.version}.zip\n`)
}

const settings = (input: Partial<AppInput> = {}): AppInput =>
  ({ visible: true, offered_version: '1.0.0', follow_latest: false, title: null, description: null, sort: 0, featured: false, icon: 'store', tags: [], ...input })

let admin = ''
const save = (usecase: string, input: unknown, cookie = admin) => call(`/api/admin/releases/${usecase}`, { method: 'PUT', cookie, body: input })
const catalogData = async () => (await call('/api/releases')).json<Catalog>()
const catalog = async () => (await catalogData()).releases

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  for (const version of ['1.0.0', '1.2.0', '1.10.0']) await publish(release('resto', version, 'Resto'))
  await publish(release('cms', '0.1.0', 'CMS'))
})
afterEach(async () => {
  vi.restoreAllMocks()
  await forgetCatalog()
  const listed = await env.RELEASES.list()
  if (listed.objects.length) await env.RELEASES.delete(listed.objects.map(object => object.key))
})

describe('releases an admin manages', () => {
  it('lists every usecase and its versions, newest first, and hides new ones until an admin publishes them', async () => {
    await env.RELEASES.put('resto/2.0.0/notes.json', '{}') // not a release.json name
    const { apps } = await (await call('/api/admin/releases', { cookie: admin })).json<{ apps: AdminApp[] }>()
    expect(apps.map(app => [app.usecase, app.versions, app.settings])).toEqual([['cms', ['0.1.0'], null], ['resto', ['1.10.0', '1.2.0', '1.0.0'], null]])
    expect(apps[1]!.latest.version).toBe('1.10.0')
    expect(await catalog()).toEqual([])
  })

  it('publishes the offered version with the admin\'s text, tags, and icon, featured first, then by order and title', async () => {
    expect((await save('resto', settings({ offered_version: '1.2.0', sort: 5 }))).status).toBe(200)
    expect((await save('cms', settings({ offered_version: '0.1.0', title: 'Situs Web', description: 'Profil usaha.', icon: 'newspaper', sort: 9, tags: ['usaha', 'komunitas', 'usaha'] }))).status).toBe(200)
    expect((await catalog()).map(entry => [entry.usecase, entry.version, entry.title, entry.tags])).toEqual([
      ['resto', '1.2.0', 'Resto', []],
      ['cms', '0.1.0', 'Situs Web', ['usaha', 'komunitas']],
    ])
    await save('cms', settings({ offered_version: '0.1.0', featured: true, icon: 'newspaper', sort: 9, tags: ['usaha'] }))
    const listed = await catalog()
    expect(listed.map(entry => entry.usecase)).toEqual(['cms', 'resto'])
    expect(listed[0]).toMatchObject({ title: 'CMS', description: 'CMS untuk usaha Anda.', icon: 'newspaper', featured: true, tags: ['usaha'], screenshot: null, notes: null })
    await save('cms', settings({ visible: false, offered_version: '0.1.0' }))
    expect((await catalog()).map(entry => entry.usecase)).toEqual(['resto'])
  })

  it('follows only complete releases, independently of visibility and apps left in manual mode', async () => {
    const member = await accountSession(admin, 'alice')
    const detail = async () => (await call('/api/releases/resto', { cookie: member })).json<Offer>()
    const zip = (version: string) => call(`/api/releases/resto/${version}/zip`, { cookie: member })
    const { follow_latest: _, ...manual } = settings({ offered_version: '0.1.0' })
    expect((await save('cms', manual)).status).toBe(200)
    expect((await save('resto', settings({ follow_latest: true, offered_version: null }))).status).toBe(200)
    const newer = release('resto', '1.11.0', 'Resto')
    await env.RELEASES.put('resto/1.11.0/resto-1.11.0.json', JSON.stringify(newer))
    expect((await call('/api/admin/releases/resto/notes/1.11.0', { method: 'PUT', cookie: admin, body: { notes: 'Catatan baru.' } })).status).toBe(200)
    const { apps } = await (await call('/api/admin/releases', { cookie: admin })).json<{ apps: AdminApp[] }>()
    expect(apps.find(app => app.usecase === 'resto')).toMatchObject({ latestCompleteVersion: '1.10.0' })
    expect(await detail()).toMatchObject({ version: '1.10.0', notes: null })
    expect((await zip('1.10.0')).status).toBe(200)
    expect((await zip('1.11.0')).status).toBe(404)
    await env.RELEASES.put('resto/1.11.0/resto-1.11.0.zip', new Uint8Array([80, 75, 5, 6]))
    expect(await detail()).toMatchObject({ version: '1.10.0' })

    await publish(newer)
    await publish(release('cms', '0.2.0', 'CMS'))
    expect((await catalog()).map(({ usecase, version, notes }) => [usecase, version, notes])).toEqual([
      ['cms', '0.1.0', null], ['resto', '1.11.0', 'Catatan baru.'],
    ])
    expect(await detail()).toMatchObject({ version: '1.11.0', notes: 'Catatan baru.' })
    expect((await zip('1.11.0')).status).toBe(200)
    expect((await zip('1.10.0')).status).toBe(404)
    expect((await save('resto', settings({ offered_version: '1.0.0' }))).status).toBe(200)
    expect(await detail()).toMatchObject({ version: '1.0.0', notes: null })
  })

  it('gives the size of the release zip with each offer, and the card shows it next to the Worker size', async () => {
    expect((await save('resto', settings({ offered_version: '1.2.0' }))).status).toBe(200)
    expect((await catalog()).map(({ usecase, packageBytes }) => [usecase, packageBytes])).toEqual([['resto', 4]])
    await env.RELEASES.put('resto/1.2.0/resto-1.2.0.zip', new Uint8Array(6_500_000))
    const member = await accountSession(admin, 'alice')
    const offer = await (await call('/api/releases/resto', { cookie: member })).json<Offer>()
    expect(offer.packageBytes).toBe(6_500_000)
    expect(releaseSize(offer)).toBe('Worker 0.0 MB terkompresi · paket 6.2 MB')
    await env.RELEASES.delete('resto/1.2.0/resto-1.2.0.zip') // an offered version whose zip went missing
    await forgetCatalog()
    expect((await catalog())[0]!.packageBytes).toBeNull()
    expect(releaseSize({ worker: { gzipBytes: 300_000, freePlan: true }, packageBytes: null })).toBe('Worker 0.3 MB terkompresi')
  })

  it('keeps what the catalog read from the bucket, refreshes it in the background, and shows admin choices at once', async () => {
    const calls: string[] = []
    const background: Promise<unknown>[] = []
    const settled = () => Promise.all(background.splice(0))
    const bucket = new Proxy(env.RELEASES, { get: (target, name) => (...args: unknown[]) => {
      calls.push(String(name))
      return (target as unknown as Record<string, (...args: unknown[]) => unknown>)[String(name)]!(...args)
    } })
    const app = (usecase: string, input: Partial<AppSettings> = {}): AppSettings =>
      ({ ...settings({ follow_latest: true }), usecase, screenshot_key: null, page: EMPTY_PAGE, screenshots: [], updated_at: '', ...input })
    const versions = async (...apps: AppSettings[]) => (await readCatalog(bucket, apps, [], work => { background.push(work) })).releases.map(entry => `${entry.title} ${entry.version}`)
    expect(await versions(app('resto'), app('cms'))).toEqual(['CMS 0.1.0', 'Resto 1.10.0'])
    expect(calls.filter(name => name === 'list')).toHaveLength(1)

    calls.length = 0
    await publish(release('resto', '1.11.0', 'Resto'))
    expect(await versions(app('resto', { title: 'Warung' }), app('cms', { visible: false }))).toEqual(['Warung 1.10.0'])
    expect(calls).toEqual([])
    expect(await versions(app('resto', { follow_latest: false, offered_version: '1.2.0' }))).toEqual(['Resto 1.2.0'])
    expect(calls).toEqual(['list', 'get', 'head'])

    expect(await versions(app('resto'))).toEqual(['Resto 1.11.0'])
    await publish(release('resto', '1.12.0', 'Resto'))
    expect(await versions(app('resto'))).toEqual(['Resto 1.11.0'])
    const later = Date.now() + CATALOG_TTL_MS
    await settled()
    vi.spyOn(Date, 'now').mockReturnValue(later)
    calls.length = 0
    // Past the TTL: visitors still get the kept version, and one of them starts the only refresh.
    expect(await Promise.all([versions(app('resto')), versions(app('resto'))])).toEqual([['Resto 1.11.0'], ['Resto 1.11.0']])
    expect(background).toHaveLength(1)
    await settled()
    expect(calls.filter(name => name === 'list')).toHaveLength(1)
    expect(await versions(app('resto'))).toEqual(['Resto 1.12.0'])

    // A new isolate starts from the shared copy, and an admin's save makes the next visit read the bucket.
    calls.length = 0
    catalogMemory.clear()
    expect(await versions(app('resto'))).toEqual(['Resto 1.12.0'])
    expect(calls).toEqual([])
    expect(background).toEqual([])
    await forgetCatalog()
    expect(await versions(app('resto'))).toEqual(['Resto 1.12.0'])
    expect(calls.filter(name => name === 'list')).toHaveLength(1)
    await settled()

    // A bucket that fails during a refresh leaves the kept version in place.
    vi.spyOn(Date, 'now').mockReturnValue(later + CATALOG_TTL_MS)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = new Proxy(env.RELEASES, { get: () => async () => { throw new Error('R2 down') } })
    for (let visit = 0; visit < 2; visit++) {
      expect((await readCatalog(broken, [app('resto')], [], work => { background.push(work) })).releases[0]!.version).toBe('1.12.0')
      await settled()
    }
  })

  it('lets browsers keep the public catalog briefly', async () => {
    expect((await call('/api/releases')).headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=300')
  })

  it('refuses a visible app without a version, a version the bucket lacks, a bad icon, unknown or too many tags, and a member', async () => {
    expect((await save('resto', settings({ offered_version: null }))).status).toBe(400)
    expect((await save('resto', settings({ offered_version: '9.9.9' }))).status).toBe(400)
    expect((await save('resto', { ...settings(), icon: 'rocket-launcher' })).status).toBe(400)
    expect((await save('resto', { ...settings(), tags: ['hobi'] })).status).toBe(400)
    expect((await save('resto', { ...settings(), tags: Array.from({ length: 11 }, (_, i) => `tag-${i}`) })).status).toBe(400)
    expect((await save('resto', settings({ title: 'x'.repeat(81) }))).status).toBe(400)
    expect((await save('resto', settings({ visible: false, offered_version: null }))).status).toBe(200)
    const member = await accountSession(admin, 'alice')
    expect((await save('resto', settings(), member)).status).toBe(403)
    expect((await call('/api/admin/releases', { cookie: member })).status).toBe(403)
    expect(await catalog()).toEqual([])
  })

  it('serves only the offered version\'s zip, hidden or not, to a signed-in member', async () => {
    const member = await accountSession(admin, 'alice')
    expect((await call('/api/releases/resto/1.0.0/zip', { cookie: member })).status).toBe(404) // nothing offered yet
    await save('resto', settings({ visible: false, offered_version: '1.0.0' }))
    const zip = await call('/api/releases/resto/1.0.0/zip', { cookie: member })
    expect(zip.status).toBe(200)
    expect(zip.headers.get('x-release-sha256')).toBe('ab'.repeat(32))
    expect(new Uint8Array(await zip.arrayBuffer())).toEqual(new Uint8Array([80, 75, 5, 6]))
    expect((await call('/api/releases/resto/1.10.0/zip', { cookie: member })).status).toBe(404)
    for (const path of ['cms/0.1.0', 'resto/1.0', 'Resto/1.0.0']) expect((await call(`/api/releases/${path}/zip`, { cookie: member })).status).toBe(404)
  })

  it('answers the offered release of one usecase, hidden too, with its notes', async () => {
    const member = await accountSession(admin, 'alice')
    expect((await call('/api/releases/resto', { cookie: member })).status).toBe(404)
    await save('resto', settings({ visible: false, offered_version: '1.2.0' }))
    await call('/api/admin/releases/resto/notes/1.2.0', { method: 'PUT', cookie: admin, body: { notes: '  Ekspor Excel.  ' } })
    expect(await (await call('/api/releases/resto', { cookie: member })).json()).toMatchObject({ usecase: 'resto', version: '1.2.0', notes: 'Ekspor Excel.' })
    const { apps } = await (await call('/api/admin/releases', { cookie: admin })).json<{ apps: AdminApp[] }>()
    expect(apps.find(app => app.usecase === 'resto')!.notes).toEqual({ '1.2.0': 'Ekspor Excel.' })
    await call('/api/admin/releases/resto/notes/1.2.0', { method: 'PUT', cookie: admin, body: { notes: '' } })
    expect(await (await call('/api/releases/resto', { cookie: member })).json()).toMatchObject({ notes: null })
    expect((await call('/api/admin/releases/resto/notes/9.9.9', { method: 'PUT', cookie: admin, body: { notes: 'x' } })).status).toBe(404)
    expect((await call('/api/admin/releases/resto/notes/1.2.0', { method: 'PUT', cookie: admin, body: { notes: 'x'.repeat(2001) } })).status).toBe(400)
  })
})

describe('what an upgrade brings', () => {
  const detail = async (cookie: string) => (await call('/api/releases/resto', { cookie })).json<OfferDetail>()

  it('gives a member the notes of every version between the running and the offered one, and none above', async () => {
    const member = await accountSession(admin, 'alice')
    const note = (version: string, cookie = admin) => call(`/api/admin/releases/resto/notes/${version}`, { method: 'PUT', cookie, body: { notes: `Catatan ${version}` } })
    await publish(release('resto', '1.3.0', 'Resto'))
    await save('resto', settings({ visible: false, offered_version: '1.3.0' }))
    for (const version of ['1.0.0', '1.2.0', '1.10.0']) expect((await note(version)).status).toBe(200)
    expect((await note('1.0.0', member)).status).toBe(403)
    const { changes } = await detail(member)
    expect(changes.map(({ version, notes }) => [version, notes])).toEqual([['1.3.0', null], ['1.2.0', 'Catatan 1.2.0'], ['1.0.0', 'Catatan 1.0.0']])
    const since = (running: string) => changesSince(changes, running).map(change => change.version)
    expect(since('1.0.0')).toEqual(['1.3.0', '1.2.0'])
    expect(since('1.2.0')).toEqual(['1.3.0'])
    expect(since('1.3.0')).toEqual([])
    expect(since('0.9.0')).toEqual(['1.3.0', '1.2.0', '1.0.0'])
  })

  it('dates a version by its file, but not one that was uploaded again after a later version', () => {
    const object = (version: string, day: number) => ({ key: `resto/${version}/resto-${version}.json`, uploaded: new Date(Date.UTC(2026, 0, day)) })
    const bucket = { list: async () => ({ truncated: false, objects: [object('1.0.0', 9), object('1.1.0', 2), object('1.10.0', 5), object('1.2.0', 2)] }) } as unknown as R2Bucket
    return expect(versionDates(bucket).then(found => found.get('resto')!.map(({ version, date }) => [version, date?.slice(0, 10) ?? null]))).resolves
      .toEqual([['1.10.0', '2026-01-05'], ['1.2.0', '2026-01-02'], ['1.1.0', '2026-01-02'], ['1.0.0', null]])
  })
})

describe('screenshots', () => {
  const upload = (usecase: string, file: File | null) => {
    const form = new FormData()
    if (file) form.append('file', file)
    else form.append('remove', '1')
    return exports.default.fetch(new Request(`${ORIGIN}/api/admin/releases/${usecase}/screenshot`, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: admin } }))
  }
  const png = (bytes: number[]) => new File([new Uint8Array(bytes)], 'layar.png', { type: 'image/png' })
  const media = async () => (await env.RELEASES.list({ prefix: '_media/' })).objects.map(object => object.key)

  it('stores an image, serves it publicly, replaces the old one, and removes it', async () => {
    expect((await upload('resto', new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }))).status).toBe(400)
    expect((await upload('resto', png([1, 2, 3]))).status).toBe(201)
    const [first] = await media()
    expect(first).toMatch(/^_media\/resto\/[0-9a-f-]+\.png$/)
    const served = await call('/api/media/resto/screenshot')
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))

    expect((await upload('resto', png([4, 5]))).status).toBe(201)
    expect(await media()).toHaveLength(1)
    expect(await media()).not.toContain(first)
    await save('resto', settings())
    expect((await catalog())[0]!.screenshot).toMatch(/^\/api\/media\/resto\/screenshot\?v=/)

    expect((await upload('resto', null)).status).toBe(200)
    expect(await media()).toEqual([])
    expect((await call('/api/media/resto/screenshot')).status).toBe(404)
  })
})

describe('installations an admin sees', () => {
  const ACCOUNT = '0123456789abcdef0123456789abcdef'
  const TOKEN = 'Bearer test-token-abcdefghijklmnop'

  it('lists every member\'s installations with how many run each version, and offers members newer versions', async () => {
    const real = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input as RequestInfo, init)
      if (!request.url.startsWith(CLOUDFLARE_API)) return real(input as RequestInfo, init)
      const path = request.url.slice(CLOUDFLARE_API.length)
      const answer = (result: unknown) => Response.json({ success: true, result, errors: [] })
      if (path.startsWith('/accounts?')) return answer([{ id: ACCOUNT, name: 'Toko' }])
      if (path.endsWith('/workers/subdomain')) return answer({ subdomain: 'toko' })
      return answer({ bindings: [] })
    })
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    const record = (cookie: string, workerName: string, version: string) =>
      call('/api/installations', { method: 'POST', cookie, body: { accountId: ACCOUNT, workerName, usecase: 'resto', version }, headers: { Authorization: TOKEN } })
    expect((await record(alice, 'resto', '1.0.0')).status).toBe(201)
    expect((await record(bob, 'resto-dua', '1.2.0')).status).toBe(201)

    const { installations, summary } = await (await call('/api/admin/installations', { cookie: admin })).json<{ installations: AdminInstallation[]; summary: InstallationsSummary }>()
    expect(installations.map(entry => [entry.username, entry.worker_name])).toEqual([['bob', 'resto-dua'], ['alice', 'resto']])
    expect(summary).toEqual([{ usecase: 'resto', version: '1.0.0', count: 1 }, { usecase: 'resto', version: '1.2.0', count: 1 }])
    expect((await call('/api/admin/installations', { cookie: alice })).status).toBe(403)

    await save('resto', settings({ visible: false, offered_version: '1.2.0' })) // hidden, still offered to who runs it
    const mine = await (await call('/api/installations', { cookie: alice })).json<MyInstallations>()
    expect(mine.offers.resto).toMatchObject<Partial<Offer>>({ version: '1.2.0' })
    // The sheet links to the public history only where it exists: a visible app with notes up to the offered version.
    const histories = async () => (await (await call('/api/installations', { cookie: alice })).json<MyInstallations>()).histories
    await call('/api/admin/releases/resto/notes/1.10.0', { method: 'PUT', cookie: admin, body: { notes: 'Nanti.' } })
    await save('resto', settings({ offered_version: '1.2.0' }))
    expect(await histories()).toEqual([])
    await call('/api/admin/releases/resto/notes/1.0.0', { method: 'PUT', cookie: admin, body: { notes: 'Awal.' } })
    expect(await histories()).toEqual(['resto'])
    await save('resto', settings({ visible: false, offered_version: '1.2.0' }))
    expect(await histories()).toEqual([])
    // Notes that came with a release count too, those of an older version as well.
    await call('/api/admin/releases/resto/notes/1.0.0', { method: 'PUT', cookie: admin, body: { notes: '' } })
    await publish({ ...release('resto', '1.0.0', 'Resto'), notes: 'Dari rilis.' })
    await save('resto', settings({ offered_version: '1.2.0' }))
    expect(await histories()).toEqual(['resto'])

    await save('resto', settings({ visible: false, follow_latest: true, offered_version: '1.2.0' }))
    expect(await catalog()).toEqual([])
    const automatic = await (await call('/api/installations', { cookie: alice })).json<MyInstallations>()
    expect(automatic.offers.resto).toMatchObject({ version: '1.10.0' })
  })
})

describe('tags an admin manages', () => {
  it('seeds legacy categories as pinned tags, enforces validation/access, cascades deletes, and invalidates catalog cache', async () => {
    expect(slugifyTag('  Keuangan & Kas!  ')).toBe('keuangan-kas')

    const initial = await (await call('/api/admin/tags', { cookie: admin })).json<{ tags: AdminTag[] }>()
    expect(initial.tags.map(tag => [tag.slug, tag.pinned])).toEqual([
      ['keluarga', true], ['pribadi', true], ['usaha', true], ['komunitas', true], ['pendidikan', true],
    ])

    const member = await accountSession(admin, 'alice')
    expect((await call('/api/admin/tags', { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/tags', { method: 'POST', cookie: member, body: { name: 'Hobi' } })).status).toBe(403)

    // Validation errors and duplicate slug
    expect((await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: '   ' } })).status).toBe(400)
    expect((await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: '!!!' } })).status).toBe(400)
    expect((await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: 'Bad Icon', icon: 'nope' } })).status).toBe(400)
    expect((await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: 'Usaha Baru', slug: 'usaha' } })).status).toBe(409)

    // Create an unpinned tag with auto-slug, plus a custom-slug pinned tag
    const created = await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: 'Keuangan Usaha' } })
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ tag: { slug: 'keuangan-usaha', name: 'Keuangan Usaha', icon: 'tag', sort: 0, pinned: false, appCount: 0 } })

    const offline = await call('/api/admin/tags', { method: 'POST', cookie: admin, body: { name: 'Offline', slug: 'offline', icon: 'qr-code', sort: 5, pinned: true } })
    expect(offline.status).toBe(201)

    // Assign both to visible resto and hidden cms; public catalog returns only tags used by visible apps, sorted by sort ASC
    expect((await save('resto', settings({ offered_version: '1.2.0', tags: ['keuangan-usaha', 'usaha'] }))).status).toBe(200)
    expect((await save('cms', settings({ visible: false, offered_version: '0.1.0', tags: ['offline'] }))).status).toBe(200)

    const cat1 = await catalogData()
    expect(cat1.tags.map(tag => [tag.slug, tag.pinned])).toEqual([['keuangan-usaha', false], ['usaha', true]])
    expect(cat1.releases[0]!.tags).toEqual(['keuangan-usaha', 'usaha'])

    // Update tag order and pin status; cache invalidates immediately
    const updated = await call('/api/admin/tags/keuangan-usaha', { method: 'PUT', cookie: admin, body: { name: 'Keuangan', icon: 'banknote', sort: 100, pinned: true } })
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({ tag: { slug: 'keuangan-usaha', name: 'Keuangan', icon: 'banknote', sort: 100, pinned: true, appCount: 1 } })
    expect((await call('/api/admin/tags/tidak-ada', { method: 'PUT', cookie: admin, body: { name: 'X', icon: 'tag', sort: 0, pinned: false } })).status).toBe(404)

    const cat2 = await catalogData()
    expect(cat2.tags.map(tag => [tag.slug, tag.name, tag.pinned])).toEqual([['usaha', 'Usaha', true], ['keuangan-usaha', 'Keuangan', true]])

    // Deleting tag cascades installer_app_tags and invalidates cached apps
    expect((await call('/api/admin/tags/tidak-ada', { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await call('/api/admin/tags/keuangan-usaha', { method: 'DELETE', cookie: admin })).status).toBe(200)
    const cat3 = await catalogData()
    expect(cat3.tags.map(tag => tag.slug)).toEqual(['usaha'])
    expect(cat3.releases[0]!.tags).toEqual(['usaha'])
  })
})
