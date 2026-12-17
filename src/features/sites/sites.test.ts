import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { bootstrapAdmin } from '../../../tests/helpers'
import { parseSiteAddress, parseSiteName, type Actor } from './contract'
import { signingKey } from './keys'
import { buildCommand, encodeConnectionCode, signCommand } from './protocol'
import vectors from '../../../wordpress/jagawp-connector/tests/vectors.json'

const admin = (id: number): Actor => ({ id, role: 'admin', name: 'Pemilik' })
const member: Actor = { id: 999, role: 'member', name: 'Anggota' }
const FUTURE = new Date(Date.now() + 60_000).toISOString()

const raw = <T>(query: string) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec(query).toArray() as T[])

describe('sites: key pair', () => {
  it('makes a pending site whose stored private key signs for its public key, and never returns that key', async () => {
    const { user } = await bootstrapAdmin()
    const site = await database(env).sitesCreate(admin(user.id), 'Zaduna', 'a'.repeat(64), FUTURE)
    expect(site).toMatchObject({ name: 'Zaduna', status: 'pending', url: null })
    expect(JSON.stringify(site)).not.toContain('private')

    const [row] = await raw<{ public_key: string; private_key_enc: string }>('SELECT public_key, private_key_enc FROM sit_sites')
    expect(row!.private_key_enc).toMatch(/^v1:/)
    const key = await signingKey(env.SETTINGS_KEY, row!.public_key, row!.private_key_enc)
    const message = new TextEncoder().encode('{"v":1}')
    const signature = await crypto.subtle.sign('Ed25519', key, message)
    const publicKey = await crypto.subtle.importKey('raw', Uint8Array.from(atob(row!.public_key), c => c.charCodeAt(0)), 'Ed25519', false, ['verify'])
    expect(await crypto.subtle.verify('Ed25519', publicKey, signature, message)).toBe(true)

    // A private key copied next to another site's public key does not decrypt.
    const other = await database(env).sitesCreate(admin(user.id), 'Lain', 'b'.repeat(64), FUTURE)
    await expect(signingKey(env.SETTINGS_KEY, other!.public_key, row!.private_key_enc)).rejects.toThrow()
  })

  it('logs the new site without any key', async () => {
    const { user } = await bootstrapAdmin()
    const site = await database(env).sitesCreate(admin(user.id), 'Zaduna', 'a'.repeat(64), FUTURE)
    const log = await raw<Record<string, unknown>>('SELECT * FROM sit_activity')
    expect(log).toMatchObject([{ actor_name: 'Pemilik', site_id: site!.id, site_name: 'Zaduna', action: 'Tambah situs', result: 'berhasil' }])
    expect(JSON.stringify(log)).not.toContain(site!.public_key)
  })
})

describe('sites: access (TC-19)', () => {
  it('gives a member no site and lets a member create none', async () => {
    const { user } = await bootstrapAdmin()
    const site = await database(env).sitesCreate(admin(user.id), 'Zaduna', 'a'.repeat(64), FUTURE)
    expect(await database(env).sitesList(member)).toEqual([])
    expect(await database(env).sitesGet(member, site!.id)).toBeNull()
    expect(await database(env).sitesCreate(member, 'Lain', 'a'.repeat(64), FUTURE)).toBeNull()
    expect(await database(env).sitesList(admin(user.id))).toHaveLength(1)
  })
})

describe('sites: input', () => {
  it('trims names and refuses empty or long ones', () => {
    expect(parseSiteName('  Zaduna ')).toBe('Zaduna')
    expect(parseSiteName('   ')).toBeNull()
    expect(parseSiteName('x'.repeat(101))).toBeNull()
    expect(parseSiteName(5)).toBeNull()
  })

  it('accepts only public HTTPS addresses (TC-03)', () => {
    expect(parseSiteAddress('https://zaduna.my.id/wp-admin/admin-ajax.php')?.hostname).toBe('zaduna.my.id')
    expect(parseSiteAddress('https://8.8.8.8/')).not.toBeNull()
    for (const bad of [
      'http://zaduna.my.id/',
      'https://user:pass@zaduna.my.id/',
      'https://localhost/',
      'https://intranet/',
      'https://wp.local/',
      'https://db.internal/',
      'https://127.0.0.1/',
      'https://2130706433/',
      'https://0x7f.1/',
      'https://10.1.2.3/',
      'https://172.20.0.1/',
      'https://192.168.1.10/',
      'https://169.254.169.254/',
      'https://100.64.0.1/',
      'https://[::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://[fd00::1]/',
      'ftp://zaduna.my.id/',
      'not a url',
      '',
      null,
    ]) expect(parseSiteAddress(bad), String(bad)).toBeNull()
  })
})

describe('sites: protocol vectors shared with the connector (TC-06)', () => {
  it('signs the exact payload and encodes the code the connector expects', async () => {
    const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(vectors.privateKey), c => c.charCodeAt(0)), 'Ed25519', false, ['sign'])
    expect(await signCommand(key, vectors.command)).toEqual({ payload: vectors.payload, sig: vectors.sig })
    expect(encodeConnectionCode(vectors.code)).toBe(vectors.codeText)
  })

  it('builds commands with a random id that expire in five minutes', () => {
    const a = buildCommand(42, 'ping', {}, 1_000_000)
    expect(a).toMatchObject({ v: 1, site: 42, action: 'ping', args: {}, exp: 1300 })
    expect(a.id).toMatch(/^[a-f0-9]{32}$/)
    expect(buildCommand(42, 'ping').id).not.toBe(a.id)
  })
})
