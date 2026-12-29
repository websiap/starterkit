import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import worker from '@/index'
import { dumpChunks } from '@/features/backup/dump'
import { database } from '@/server/db'
import { ICON_FILES, ICON_NAMES, checkIconFile, checkLogo, imageType, pngSize, type IconName } from './contract'
import { ORIGIN, accountSession, bootstrapAdmin, call, pluginEnabled } from '../../../tests/helpers'

const inObject = <R>(name: string, callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(name)), (_, state) => callback(state.storage))

/** A PNG header of the given size, then filler bytes (only the header is read). */
export function png(width: number, height = width, extra = 64) {
  const bytes = new Uint8Array(33 + extra)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  for (let index = 33; index < bytes.length; index++) bytes[index] = index % 251
  return bytes
}

export const iconFiles = () => Object.fromEntries(ICON_NAMES.map(name => [name, png(ICON_FILES[name])])) as Record<IconName, Uint8Array>

const settings = async () => (await database(env).publicSettings()) as Record<string, unknown>

describe('brand contract', () => {
  it('reads types from the bytes and PNG sizes from IHDR', () => {
    expect(imageType(png(10))).toBe('image/png')
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(imageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp')
    expect(imageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(pngSize(png(512, 300))).toEqual({ width: 512, height: 300 })
  })

  it('refuses logos that are empty, too large, or not raster images', () => {
    expect(checkLogo(new Uint8Array())).toHaveProperty('error')
    expect(checkLogo(png(10, 10, 300 * 1024))).toHaveProperty('error')
    expect(checkLogo(new TextEncoder().encode('<svg/>'))).toHaveProperty('error')
    expect(checkLogo(png(400, 100))).toEqual({ type: 'image/png' })
  })

  it('refuses icon files of the wrong size or shape', () => {
    expect(checkIconFile('icon-512', png(512))).toBeNull()
    expect(checkIconFile('icon-512', png(512, 500))).not.toBeNull()
    expect(checkIconFile('favicon-32', png(64))).not.toBeNull()
  })
})

describe('brand storage', () => {
  it('stores, replaces, and removes a logo, with its version in the same write', async () => {
    const { user } = await bootstrapAdmin()
    const db = database(env)
    expect((await settings())['brand.logoVersion']).toBe(0)
    const first = await db.brandSaveLogo(user.id, 'logo', 'image/png', png(400, 100))
    expect((await settings())['brand.logoVersion']).toBe(first.version)
    const second = await db.brandSaveLogo(user.id, 'logo', 'image/png', png(300, 100))
    expect(second.version).toBeGreaterThan(first.version)
    const file = await db.brandFile('logo')
    expect(file?.contentType).toBe('image/png')
    expect(pngSize(file!.bytes)).toEqual({ width: 300, height: 100 })
    await db.brandRemove(user.id, 'logo')
    expect(await db.brandFile('logo')).toBeNull()
    expect((await settings())['brand.logoVersion']).toBe(0)
  })

  it('stores every icon size under one version and removes them together', async () => {
    const { user } = await bootstrapAdmin()
    const db = database(env)
    const { version } = await db.brandSaveIcon(user.id, iconFiles())
    expect((await settings())['brand.iconVersion']).toBe(version)
    for (const name of ICON_NAMES) expect(pngSize((await db.brandFile(name))!.bytes)?.width).toBe(ICON_FILES[name])
    await db.brandRemove(user.id, 'icon')
    for (const name of ICON_NAMES) expect(await db.brandFile(name)).toBeNull()
    expect((await settings())['brand.iconVersion']).toBe(0)
  })

  it('saves valid options and nothing when one is invalid', async () => {
    const { user } = await bootstrapAdmin()
    const db = database(env)
    const refused = await db.brandSaveOptions(user.id, { logoDisplay: 'logo', shortName: 'Nama yang terlalu panjang', maskableColor: '#123456' })
    expect(refused).toEqual({ errors: { shortName: expect.any(String) } })
    expect((await settings())['brand.logoDisplay']).toBe('logo-name')
    expect(await db.brandSaveOptions(user.id, { logoDisplay: 'other', shortName: '', maskableColor: 'red' }))
      .toEqual({ errors: { logoDisplay: expect.any(String), maskableColor: expect.any(String) } })
    expect(await db.brandSaveOptions(user.id, { logoDisplay: 'logo', shortName: ' Kelas ', maskableColor: '#0a0B0c' }))
      .toEqual({ options: { logoDisplay: 'logo', shortName: 'Kelas', maskableColor: '#0a0B0c' } })
    expect(await settings()).toMatchObject({ 'brand.logoDisplay': 'logo', 'brand.shortName': 'Kelas', 'brand.maskableColor': '#0a0B0c' })
  })

  it('keeps the files’ bytes through a backup and its restore', async () => {
    const { user } = await bootstrapAdmin()
    await database(env).brandSaveIcon(user.id, iconFiles())
    await database(env).brandSaveLogo(user.id, 'logo-dark', 'image/png', png(400, 100))
    const hexOf = (storage: DurableObjectStorage) => storage.sql.exec<{ name: string; hex: string }>('SELECT name, hex(bytes) AS hex FROM brand_assets ORDER BY name').toArray()
    const before = await inObject('main', storage => hexOf(storage))
    const dump = await inObject('main', storage => [...dumpChunks(storage.sql, { appName: 'Starter', username: 'owner', now: new Date() })].join(''))
    await inObject('restore', storage => storage.deleteAll())
    const after = await inObject('restore', storage => {
      const body = dump.split('\n').filter(line => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n')
      storage.transactionSync(() => {
        storage.sql.exec('PRAGMA defer_foreign_keys = ON')
        storage.sql.exec(body)
      })
      return hexOf(storage)
    })
    expect(before).toHaveLength(ICON_NAMES.length + 1)
    expect(after).toEqual(before)
  })
})

/** A same-origin multipart POST (`call` sends JSON). */
const post = (path: string, cookie: string, fields: Record<string, string | Uint8Array>) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, typeof value === 'string' ? value : new File([value as Uint8Array<ArrayBuffer>], `${name}.bin`))
  return exports.default.fetch(new Request(ORIGIN + path, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
const iconForm = () => Object.fromEntries(Object.entries(iconFiles())) as Record<string, Uint8Array>

describe('brand routes', () => {
  it('lets only admins change the brand', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie)
    expect((await post('/api/admin/brand/logo', member, { kind: 'logo', file: png(400, 100) })).status).toBe(403)
    expect((await call('/api/admin/brand/files/logo', { method: 'DELETE', cookie: member })).status).toBe(403)
    expect((await call('/api/admin/brand/options', { method: 'PUT', cookie: member, body: {} })).status).toBe(403)
  })

  it('refuses SVG, unknown kinds, oversized logos, and icons of the wrong size', async () => {
    const { cookie } = await bootstrapAdmin()
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    expect((await post('/api/admin/brand/logo', cookie, { kind: 'logo', file: svg })).status).toBe(400)
    expect((await post('/api/admin/brand/logo', cookie, { kind: 'banner', file: png(400, 100) })).status).toBe(400)
    expect((await post('/api/admin/brand/logo', cookie, { kind: 'logo', file: png(400, 100, 300 * 1024) })).status).toBe(400)
    expect((await post('/api/admin/brand/logo', cookie, { kind: 'logo', file: png(400, 100, 400 * 1024) })).status).toBe(413)
    expect((await post('/api/admin/brand/icon', cookie, { ...iconForm(), 'icon-512': png(512, 400) })).status).toBe(400)
    const { 'favicon-32': _, ...missing } = iconForm()
    expect((await post('/api/admin/brand/icon', cookie, missing)).status).toBe(400)
    expect((await call('/api/admin/brand/logo', { method: 'POST', cookie, body: {} })).status).toBe(415)
    expect((await call('/api/admin/brand/files/other', { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('serves stored files with a long cache and nosniff, and answers 404 for others', async () => {
    const { cookie } = await bootstrapAdmin()
    const saved = await post('/api/admin/brand/logo', cookie, { kind: 'logo', file: png(400, 100) })
    expect(saved.status).toBe(200)
    const { version } = await saved.json<{ version: number }>()
    const file = await call(`/brand/logo?v=${version}`)
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('image/png')
    expect(file.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(file.headers.get('x-content-type-options')).toBe('nosniff')
    expect(pngSize(new Uint8Array(await file.arrayBuffer()))).toEqual({ width: 400, height: 100 })

    // publicSettings = false skips the extra publicSettings() DO RPC on GET and HEAD, while 404 still loads it for the page title.
    expect((await call('/api/admin/settings/site', { method: 'PUT', cookie, body: { changes: { 'site.title': 'Situs Uji' } } })).status).toBe(200)
    const stub = database(env) as unknown as Record<string, (...args: unknown[]) => unknown>
    let publicSettingsCalls = 0
    const countedEnv = {
      ...env,
      DB: {
        idFromName: (name: string) => env.DB.idFromName(name),
        get: () => new Proxy({}, {
          get: (_, prop) => typeof prop !== 'string' || prop === 'then' ? undefined : (...args: unknown[]) => {
            if (prop === 'publicSettings') publicSettingsCalls++
            return stub[prop]!(...args)
          },
        }),
      },
    } as unknown as Cloudflare.Env
    const hit = (path: string, method = 'GET') => worker.fetch(new Request(ORIGIN + path, { method }), countedEnv)
    expect((await hit(`/brand/logo?v=${version}`)).status).toBe(200)
    expect((await hit(`/brand/logo?v=${version}`, 'HEAD')).status).toBe(200)
    expect(publicSettingsCalls).toBe(0)
    const missing = await hit('/brand/logo-dark')
    expect(missing.status).toBe(404)
    expect(await missing.text()).toContain('<title>Situs Uji</title>')
    expect(publicSettingsCalls).toBe(1)
    expect((await call('/brand/settings')).status).toBe(404)
    expect((await call('/api/admin/brand/files/logo', { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call('/brand/logo')).status).toBe(404)
  })

  it('serves the manifest only once an icon exists', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/manifest.webmanifest')).status).toBe(404)
    const saved = await post('/api/admin/brand/icon', cookie, iconForm())
    expect(saved.status).toBe(200)
    const { version } = await saved.json<{ version: number }>()
    expect((await call('/api/admin/brand/options', { method: 'PUT', cookie, body: { logoDisplay: 'logo-name', shortName: 'Singkat', maskableColor: '#ffffff' } })).status).toBe(200)
    const response = await call('/manifest.webmanifest')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/manifest+json; charset=utf-8')
    const manifest = await response.json<Record<string, unknown>>()
    expect(manifest).toMatchObject({ short_name: 'Singkat', start_url: '/app', id: '/app', scope: '/', display: 'standalone', lang: 'id' })
    expect(manifest.icons).toEqual([
      { src: `/brand/icon-192?v=${version}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `/brand/icon-512?v=${version}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `/brand/icon-maskable?v=${version}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ])
    expect((await call('/brand/favicon-32')).headers.get('content-type')).toBe('image/png')
  })
})

describe('brand in pages', () => {
  const html = async (path: string) => (await call(path, { headers: { 'Content-Type': 'text/html' } })).text()

  it('adds no head tags and no logo before anything is uploaded', async () => {
    await bootstrapAdmin()
    const page = await html('/login')
    expect(page).not.toContain('/manifest.webmanifest')
    expect(page).not.toContain('/brand/')
    expect(page).not.toContain('theme-color')
    if (pluginEnabled('home')) expect(await html('/')).not.toContain('brand-logo')
  })

  it('links the icon, manifest, and theme colors once an icon exists, and the logo in the public header', async () => {
    const { cookie } = await bootstrapAdmin()
    const { version } = await (await post('/api/admin/brand/icon', cookie, iconForm())).json<{ version: number }>()
    const page = await html('/login')
    expect(page).toContain(`<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32?v=${version}"/>`)
    expect(page).toContain(`<link rel="apple-touch-icon" href="/brand/apple-touch-icon?v=${version}"/>`)
    expect(page).toContain('<link rel="manifest" href="/manifest.webmanifest"/>')
    expect(page).toContain('<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#121513"/>')
    if (!pluginEnabled('home')) return
    const logo = await (await post('/api/admin/brand/logo', cookie, { kind: 'logo', file: png(400, 100) })).json<{ version: number }>()
    const home = await html('/')
    expect(home).toContain(`<link rel="manifest" href="/manifest.webmanifest"/>`)
    expect(home).toContain(`<img class="brand-logo" src="/brand/logo?v=${logo.version}"`)
  })
})
