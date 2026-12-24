import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { FRESH_MS } from './account'
import type { OwnAccount } from './contract'
import { forgetPublicState } from './landing/page'
import { REVOKE_URL } from './revoke'

// "Hapus akun saya" (docs/installer/website/SPEC.md §3.7, TC-24 to TC-28).

const PASSWORD = 'Permanent-member-123!'
const ACCOUNT = 'a'.repeat(32)
const db = () => database(env)
const rows = <T extends Record<string, SqlStorageValue>>(sql: string, ...values: unknown[]) =>
  runInDurableObject(db(), (_, state) => state.storage.sql.exec<T>(sql, ...values).toArray())
const about = async (cookie: string) => (await call('/api/installer/account', { cookie })).json<OwnAccount>()
const remove = async (cookie: string, body: object = {}) =>
  call('/api/installer/account/delete', { method: 'POST', cookie, body: { id: cookie ? (await about(cookie)).id : 0, word: 'HAPUS', password: PASSWORD, ...body } })

let admin = ''
beforeEach(async () => {
  forgetPublicState()
  admin = (await bootstrapAdmin()).cookie
  await call('/api/admin/settings/auth-google', { method: 'PUT', cookie: admin, body: { changes: { 'auth.googleEnabled': true, 'auth.googleClientId': 'account-test.apps.googleusercontent.com', 'auth.googleClientSecret': 'account-test-secret' } } })
  await call('/api/admin/settings/auth', { method: 'PUT', cookie: admin, body: { changes: { 'auth.publicSignup': true } } })
})
afterEach(() => { vi.restoreAllMocks() })

const cookieName = () => admin.split('=')[0]
async function googleMember(sub = 'google-ayu', email = 'ayu@example.test') {
  const result = await db().authGoogleLogin(sub, email, 'Ayu Pratama')
  if ('error' in result) throw new Error(result.error)
  return { cookie: `${cookieName()}=${result.token}`, id: result.user.id }
}
/** Installations, a vault, an MCP connection, and a failed sign-in: everything that can point at a member. */
async function fill(cookie: string, id: number, worker: string) {
  await db().installerRecordInstallation(id, { accountId: ACCOUNT, accountName: `Usaha ${worker}`, workerName: worker, usecase: 'resto', version: '1.0.0', host: `${worker}.toko.workers.dev` })
  expect((await call('/api/installer/vault', { method: 'PUT', cookie, body: { salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iterations: 600_000, data: 'v1:aXY=:Y2lwaGVy', version: 0 } })).status).toBe(200)
  await rows(`INSERT INTO mcp_grants (user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, last_refreshed_at)
    VALUES (?, 'klien', 'r', 's', ?, ?, 1, 9e12, 9e12, 1)`, id, 'c'.repeat(64), 'd'.repeat(64))
}
/** Every column that references users, with what deleting the account does to it. */
const references = async () => {
  const tables = await rows<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'")
  return (await Promise.all(tables.map(async ({ name }) => (await rows<{ table: string; from: string; on_delete: string }>(`PRAGMA foreign_key_list(${name})`))
    .filter(key => key.table === 'users').map(key => ({ name, column: key.from, action: key.on_delete }))))).flat()
}
const pointingAt = async (id: number) => (await Promise.all((await references()).map(async ({ name, column }) => (await rows(`SELECT 1 FROM ${name} WHERE ${column} = ?`, id)).length ? [name] : []))).flat()

describe('deleting one\'s own account', () => {
  it('says first what goes and what stays', async () => {
    const { cookie, id } = await googleMember()
    expect(await about(cookie)).toEqual({ id, name: 'Ayu Pratama', login: 'ayu@example.test', confirm: 'none', lastAdmin: false, vault: false, apps: [], backupDays: null })
    await fill(cookie, id, 'warung')
    await call('/api/admin/settings/installer-legal', { method: 'PUT', cookie: admin, body: { changes: { 'installer.backupRetentionDays': 45 } } })
    expect(await about(cookie)).toMatchObject({ vault: true, apps: [{ usecase: 'resto', host: 'warung.toko.workers.dev' }], backupDays: 45 })
    expect(await about(admin)).toMatchObject({ confirm: 'password', lastAdmin: true })
    expect((await call('/api/installer/account')).status).toBe(401)
  })

  it('removes everything that points at the member, and nothing of another', async () => {
    const [ayu, budi] = [await googleMember(), await googleMember('google-budi', 'budi@example.test')]
    await fill(ayu.cookie, ayu.id, 'warung')
    await fill(budi.cookie, budi.id, 'toko')
    const second = await googleMember() // the same person on another device
    // A new table that would keep the row of a deleted member, or refuse the delete, fails here.
    for (const { name, column, action } of await references()) expect(['CASCADE', 'SET NULL'], `${name}.${column}`).toContain(action)
    const before = await pointingAt(budi.id)
    expect(before).toEqual(expect.arrayContaining(['auth_sessions', 'auth_google_identities', 'installer_installations', 'installer_vaults', 'mcp_grants']))
    expect((await pointingAt(ayu.id)).sort()).toEqual([...before].sort())

    const response = await remove(ayu.cookie)
    expect(await response.json()).toEqual({ success: true, withdrawn: 'none' })
    expect(response.headers.get('set-cookie')).toMatch(/_session=;.*Max-Age=0/)
    expect(await pointingAt(ayu.id)).toEqual([])
    expect(await rows('SELECT 1 FROM users WHERE id = ?', ayu.id)).toEqual([])
    for (const cookie of [ayu.cookie, second.cookie]) expect((await call('/api/installations', { cookie })).status).toBe(401)
    expect(await pointingAt(budi.id)).toEqual(before)
    // The admin's list of installations still answers, without the member.
    expect(JSON.stringify(await (await call('/api/admin/installations', { cookie: admin })).json())).not.toMatch(/ayu|warung/i)
  })

  it('needs the session, this site, the word, and the account that was shown', async () => {
    const { cookie, id } = await googleMember()
    const other = await googleMember('google-budi', 'budi@example.test')
    const network = vi.spyOn(globalThis, 'fetch')
    const send = (body: object, extra: object = {}) => call('/api/installer/account/delete', { method: 'POST', cookie, body: { id, word: 'HAPUS', permissions: ['izin'], ...body }, ...extra })
    expect((await send({}, { cookie: '' })).status).toBe(401)
    expect((await send({}, { headers: { Origin: 'http://evil.example' } })).status).toBe(403)
    for (const body of [{ word: undefined }, { word: 'hapus' }, { permissions: 'izin' }, { permissions: [1] }, { permissions: Array(6).fill('izin') }]) expect((await send(body)).status, JSON.stringify(body)).toBe(400)
    for (const wrong of [other.id, undefined, String(id)]) expect((await send({ id: wrong })).status).toBe(409)
    expect(await rows('SELECT id FROM users WHERE id IN (?, ?)', id, other.id)).toHaveLength(2)
    expect(network).not.toHaveBeenCalled()
  })

  it('asks a Google account to sign in again after ten minutes', async () => {
    const { cookie, id } = await googleMember()
    // Also fails when the starter changes how long a session lasts: account.ts reads its age from its end.
    await rows('UPDATE auth_sessions SET expires_at = expires_at - ? WHERE user_id = ?', FRESH_MS + 1000, id)
    expect((await about(cookie)).confirm).toBe('google')
    const refused = await remove(cookie)
    expect(refused.status).toBe(403)
    expect((await refused.json<{ error: string }>()).error).toContain('Masuk lagi dengan Google')
    const again = await googleMember()
    expect(again.id).toBe(id)
    expect((await remove(again.cookie)).status).toBe(200)
  })

  it('checks the password of an account that has one, with a limit', async () => {
    const cookie = await accountSession(admin, 'citra')
    expect((await about(cookie)).confirm).toBe('password')
    for (const password of [undefined, 'salah-sekali-123']) {
      const refused = await remove(cookie, { password })
      expect(refused.status).toBe(400)
      expect(await refused.json()).toEqual({ error: 'Kata sandi salah.' })
    }
    // A failed sign-in elsewhere is counted under the user name: that counter goes too.
    await call('/api/auth/login', { method: 'POST', body: { username: 'citra', password: 'salah-sekali-123' } })
    const { id } = await about(cookie)
    expect((await remove(cookie)).status).toBe(200)
    expect((await rows<{ key: string }>('SELECT key FROM auth_attempts')).map(row => row.key).filter(key => key.includes('citra') || key.endsWith(`:${id}`))).toEqual([])

    const dodi = await accountSession(admin, 'dodi')
    for (let n = 0; n < 5; n++) expect((await remove(dodi, { password: 'salah-sekali-123' })).status).toBe(400)
    expect((await remove(dodi)).status).toBe(429)
    expect((await call('/api/installations', { cookie: dodi })).status).toBe(200)
  })

  it('keeps the last active admin', async () => {
    const password = 'Initial-password-123!'
    await call('/api/admin/settings/site', { method: 'PUT', cookie: admin, body: { changes: { 'site.title': 'WebSIAP Uji' } } })
    const refused = await remove(admin, { password })
    expect(refused.status).toBe(409)
    const second = await accountSession(admin, 'kedua', 'admin')
    const { id } = await about(second)
    await rows('UPDATE users SET active = 0 WHERE id = ?', id)
    expect((await remove(admin, { password })).status).toBe(409)
    await rows('UPDATE users SET active = 1 WHERE id = ?', id)
    expect((await remove(admin, { password })).status).toBe(200)
    // What that admin had set stays, without their name.
    expect(await rows("SELECT value, updated_by FROM settings WHERE key = 'site.title'")).toEqual([{ value: '"WebSIAP Uji"', updated_by: null }])
    expect((await about(second)).lastAdmin).toBe(true)
  })

  it('withdraws the permission at Cloudflare only once the account is gone', async () => {
    const { cookie, id } = await googleMember()
    const network = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      expect(input).toBe(REVOKE_URL)
      expect(Object.fromEntries(init!.body as URLSearchParams)).toEqual({ token: 'izin-uji', token_type_hint: 'access_token', client_id: env.CF_OAUTH_CLIENT_ID })
      expect(await rows('SELECT 1 FROM users WHERE id = ?', id)).toEqual([])
      return new Response(null, { status: 200 })
    })
    expect((await remove(cookie, { word: 'salah', permissions: ['izin-uji'] })).status).toBe(400)
    expect(network).not.toHaveBeenCalled()
    expect(await (await remove(cookie, { permissions: ['izin-uji'] })).json()).toEqual({ success: true, withdrawn: 'done' })
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('deletes the account also when Cloudflare refuses or does not answer, and says so', async () => {
    const network = vi.spyOn(globalThis, 'fetch')
    for (const [index, answer] of [() => Promise.resolve(new Response(null, { status: 503 })), () => Promise.reject(new TypeError('offline'))].entries()) {
      network.mockImplementation(answer)
      const { cookie, id } = await googleMember(`google-${index}`, `m${index}@example.test`)
      expect(await (await remove(cookie, { permissions: ['izin-uji'] })).json()).toEqual({ success: true, withdrawn: 'failed' })
      expect(await rows('SELECT 1 FROM users WHERE id = ?', id)).toEqual([])
    }
  })

  it('lets the same person start again with an empty account, and record the app again', async () => {
    const first = await googleMember()
    await fill(first.cookie, first.id, 'warung')
    expect((await remove(first.cookie)).status).toBe(200)
    const again = await googleMember()
    expect(again.id).not.toBe(first.id)
    expect(await about(again.cookie)).toMatchObject({ vault: false, apps: [] })
    await fill(again.cookie, again.id, 'warung')
    expect((await about(again.cookie)).apps).toHaveLength(1)
  })
})

describe('/akun-dihapus', () => {
  it('says what is left to do, for no index and nobody still signed in', async () => {
    const page = async (query: string) => (await call(`/akun-dihapus${query}`)).text()
    const failed = await page('?izin=failed')
    expect(failed).toContain('belum tercabut')
    expect(await page('?izin=done')).toContain('sudah menerima permintaan kami')
    for (const query of ['', '?izin=<script>']) {
      const plain = await page(query)
      expect(plain).toContain('Periksa izin di Cloudflare')
      expect(plain).not.toMatch(/belum tercabut|sudah menerima|izin=</)
      expect(plain).toMatch(/<meta name="robots" content="noindex/)
      expect(plain.match(/<h1/g)).toHaveLength(1)
    }
    expect(await (await call('/sitemap.xml')).text()).not.toContain('akun-dihapus')
    expect((await call('/akun-dihapus', { cookie: admin })).headers.get('location')).toBe('/app')
  })

  it('is where Data Anda and Privasi send people', async () => {
    expect(await (await call('/data-anda')).text()).toContain('href="/app/hapus-akun"')
    expect((await call('/app/hapus-akun')).headers.get('location')).toBe(`/login?next=${encodeURIComponent('/app/hapus-akun')}`)
  })
})
