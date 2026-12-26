import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:workers'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { EMPTY_PAGE, parsePackageNotes, shownNotes, type AdminApp, type AppSettings, type OfferDetail } from './contract'
import { forgetPublicState } from './landing/page'
import { catalog, CATALOG_TTL_MS, forgetCatalog, forgetPackageNotes, publicChanges } from './releases'

// Release notes that arrive inside release.json (docs/installer/website/SPEC.md §4.6).

let admin = ''
let member = ''

/** `notes` left out is a release from before the field existed. */
async function publish(version: string, extra: { notes?: unknown } = {}) {
  const prefix = `resto/${version}/resto-${version}`
  await env.RELEASES.put(`${prefix}.json`, JSON.stringify({
    format: 1, usecase: 'resto', version, commit: 'abc', title: 'Resto', description: 'Kasir.', workerName: 'resto', migrations: [], secrets: [], r2Buckets: [],
    durableObjects: [{ name: 'DB', class_name: 'X' }], worker: { gzipBytes: 1000, freePlan: true }, ...extra,
  }))
  await env.RELEASES.put(`${prefix}.zip`, new Uint8Array([80, 75, 5, 6]))
  await env.RELEASES.put(`${prefix}.zip.sha256`, `${'ab'.repeat(32)}  resto-${version}.zip\n`)
}
const offer = async (offered_version: string, visible = true) => {
  const body = { visible, offered_version, follow_latest: false, title: null, description: null, sort: 0, featured: false, icon: 'store', tags: [] }
  expect((await call('/api/admin/releases/resto', { method: 'PUT', cookie: admin, body })).status).toBe(200)
  forgetPublicState()
}
const write = async (version: string, notes: string) => {
  expect((await call(`/api/admin/releases/resto/notes/${version}`, { method: 'PUT', cookie: admin, body: { notes } })).status).toBe(200)
  forgetPublicState()
}
const detail = async () => (await call('/api/releases/resto', { cookie: member })).json<OfferDetail>()
const history = async () => (await detail()).changes.map(({ version, notes }) => [version, notes])
const html = async (path: string) => (await call(path)).text()
const listed = async () => (await (await call('/api/admin/releases', { cookie: admin })).json<{ apps: AdminApp[] }>()).apps[0]!

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  member = await accountSession(admin, 'alice')
  forgetPublicState()
  await Promise.all([forgetCatalog(), forgetPackageNotes()])
})
afterEach(async () => {
  vi.restoreAllMocks()
  const { objects } = await env.RELEASES.list()
  if (objects.length) await env.RELEASES.delete(objects.map(object => object.key))
})

it('decides which text a version shows: the admin\'s, else the package\'s, else none', () => {
  expect(shownNotes('Admin', 'Paket')).toBe('Admin')
  for (const empty of [undefined, '', ' \n ']) expect(shownNotes(empty, 'Paket')).toBe('Paket')
  for (const none of [undefined, null, '']) expect(shownNotes(undefined, none)).toBeNull()
})

it('takes only text within the limit from a package', () => {
  expect(parsePackageNotes('\r\n- Satu\r\n- Dua\r\n')).toBe('- Satu\n- Dua')
  expect(parsePackageNotes('x'.repeat(2000))).toHaveLength(2000)
  for (const wrong of [undefined, null, '', '  \n', 'x'.repeat(2001), 7, true, ['- Satu'], { text: '- Satu' }]) expect(parsePackageNotes(wrong)).toBeNull()
})

describe('what people see', () => {
  it('shows the package\'s notes everywhere until an admin writes, and again once the admin\'s text is cleared', async () => {
    await publish('1.0.0', { notes: 'PAKET-LAMA' })
    await publish('1.1.0', { notes: 'Pengantar.\r\n- Struk <b>rapi</b>' })
    await publish('1.2.0', { notes: 'BELUM-DITAWARKAN' })
    await offer('1.1.0')
    expect(await history()).toEqual([['1.1.0', 'Pengantar.\n- Struk <b>rapi</b>'], ['1.0.0', 'PAKET-LAMA']])
    expect(await html('/aplikasi/resto')).toContain('<p>Pengantar.</p><ul><li>Struk &lt;b&gt;rapi&lt;/b&gt;</li>')
    const page = await html('/aplikasi/resto/perubahan')
    expect(page).toContain('PAKET-LAMA')
    expect(page).not.toMatch(/BELUM-DITAWARKAN|Belum ada catatan/)
    expect(await html('/api/releases')).toContain('Pengantar.')

    await write('1.1.0', 'DARI-ADMIN')
    expect(await detail()).toMatchObject({ notes: 'DARI-ADMIN', changes: [{ notes: 'DARI-ADMIN' }, { notes: 'PAKET-LAMA' }] })
    expect(await html('/aplikasi/resto/perubahan')).toMatch(/DARI-ADMIN[^]*PAKET-LAMA/)
    expect(await html('/aplikasi/resto/perubahan')).not.toContain('Pengantar.')

    await write('1.1.0', '')
    expect((await detail()).notes).toMatch(/^Pengantar\./)
    expect(await html('/aplikasi/resto/perubahan')).toContain('Pengantar.')
  })

  it('reads older packages and wrong shapes as versions without notes', async () => {
    const wrong = [undefined, null, 5, ['a'], { a: 1 }, 'x'.repeat(2001)]
    for (const [index, notes] of wrong.entries()) await publish(`1.${index}.0`, { notes })
    await offer('1.5.0')
    expect(await history()).toEqual(wrong.map((_, index) => [`1.${index}.0`, null]).reverse())
    expect((await detail()).notes).toBeNull()
    expect((await call('/aplikasi/resto')).status).toBe(200)
    expect((await call('/aplikasi/resto/perubahan')).status).toBe(302)
    expect(await listed()).toMatchObject({ notes: {}, packageNotes: {}, latest: { notes: null } })
    await publish('1.6.0', { notes: 'BENAR' })
    await offer('1.6.0')
    expect(await html('/aplikasi/resto/perubahan')).toMatch(/BENAR[^]*Belum ada catatan untuk versi: 1\.5\.0, 1\.4\.0/)
  })

  it('tells admins the two texts apart', async () => {
    await publish('1.0.0', { notes: 'Paket.' })
    await publish('1.1.0')
    await write('1.1.0', 'Admin.')
    expect(await listed()).toMatchObject({ notes: { '1.1.0': 'Admin.' }, packageNotes: { '1.0.0': 'Paket.' } })
  })
})

describe('what a visit reads from the bucket', () => {
  const app: AppSettings = {
    usecase: 'resto', visible: true, offered_version: '1.6.0', follow_latest: false, title: null, description: null, sort: 0, featured: false,
    icon: 'store', tags: [], screenshot_key: null, updated_at: '', page: EMPTY_PAGE, screenshots: [],
  }
  /** The app page and the history: the catalog, then that app's changes. */
  async function visit(change: Partial<AppSettings> = {}) {
    const seen = { ...app, ...change }
    const count = { list: 0, get: 0, head: 0 }
    const bucket = new Proxy(env.RELEASES, { get: (target, name: 'list' | 'get' | 'head') => (...args: unknown[]) => {
      count[name]++
      return (target[name] as (...args: unknown[]) => unknown)(...args)
    } })
    const background: Promise<unknown>[] = []
    await catalog(bucket, [seen], [], work => background.push(work))
    const changes = (await publicChanges(bucket, [seen], {}, work => background.push(work))).get('resto')!
    await Promise.all(background)
    return { count, notes: changes.map(change => change.notes) }
  }

  it('reads each release.json once, and nothing on a warm visit', async () => {
    for (let index = 0; index < 7; index++) await publish(`1.${index}.0`, index ? { notes: `Catatan ${index}` } : {})
    const notes = ['Catatan 6', 'Catatan 5', 'Catatan 4', 'Catatan 3', 'Catatan 2', 'Catatan 1', null]
    const none = { list: 0, get: 0, head: 0 }
    expect(await visit()).toEqual({ count: { list: 1, get: 7, head: 1 }, notes })
    expect(await visit()).toEqual({ count: none, notes })
    // A new isolate starts from the shared copy.
    await forgetPackageNotes(false)
    expect(await visit()).toEqual({ count: none, notes })
    // Past the catalog's TTL the bucket is listed again, and no old release.json is read.
    const later = Date.now() + CATALOG_TTL_MS + 1
    vi.spyOn(Date, 'now').mockReturnValue(later)
    expect(await visit()).toEqual({ count: { list: 1, get: 1, head: 1 }, notes })
    // Following the latest release also checks its zip and checksum.
    await Promise.all([forgetCatalog(), forgetPackageNotes()])
    expect(await visit({ follow_latest: true })).toEqual({ count: { list: 1, get: 8, head: 2 }, notes })
  })

  it('reads a file that was uploaded again, and leaves out one that fails until the next visit', async () => {
    for (const version of ['1.0.0', '1.6.0']) await publish(version, { notes: 'Lama.' })
    const get = env.RELEASES.get.bind(env.RELEASES)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failing = { list: (options?: R2ListOptions) => env.RELEASES.list(options), head: (key: string) => env.RELEASES.head(key),
      get: (key: string) => key.includes('1.0.0') ? Promise.reject(new Error('R2')) : get(key) } as unknown as R2Bucket
    const shown = async (bucket: R2Bucket) => {
      const work: Promise<unknown>[] = []
      const found = await publicChanges(bucket, [app], {}, promise => work.push(promise))
      await Promise.all(work)
      return found.get('resto')!.map(change => change.notes)
    }
    expect(await shown(failing)).toEqual(['Lama.', null])
    expect(await shown(env.RELEASES)).toEqual(['Lama.', 'Lama.'])
    await publish('1.0.0', { notes: 'Diperbaiki.' })
    await forgetCatalog()
    expect(await shown(env.RELEASES)).toEqual(['Lama.', 'Diperbaiki.'])
  })
})
