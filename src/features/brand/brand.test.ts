import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { database } from '@/server/db'
import { ICON_FILES, ICON_NAMES, checkIconFile, checkLogo, imageType, pngSize, type IconName } from './contract'
import { bootstrapAdmin } from '../../../tests/helpers'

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
