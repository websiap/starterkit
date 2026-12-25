import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, loginName } from '../../../tests/helpers'

// The web vault's server side: session routes under /api/vaultkit, the stale-save check of both APIs, and rate limits.
// The server never decrypts, so shaped EncStrings stand in for real ones (app/items.test.ts uses real ones).

const HASH = btoa('client-master-password-hash-32by')
const WRONG = btoa('another-master-password-hash-32b')
const enc = (n: number) => `2.${btoa(`iv-${n}-padding!`)}|${btoa(`ciphertext-${n}`)}|${btoa(`mac-${n}-0123456789abcdef0123`)}`
const keys = { masterPasswordHash: HASH, key: enc(1), kdf: 0, kdfIterations: 600000, keys: { publicKey: btoa('x'.repeat(200)), encryptedPrivateKey: enc(2) } }

type Cipher = Record<string, unknown> & { id: string; revisionDate: string; deletedDate: string | null }
type Folder = { id: string; name: string }

/** A call of the web vault as the page makes it: a write carries the stamp the vault was opened with. */
const web = async (cookie: string | undefined, path: string, method = 'GET', body?: unknown, stamp?: string) => {
  const opened = stamp ?? (cookie && method !== 'GET' ? (await (await call('/api/vaultkit/vault', { cookie })).json<{ stamp?: string }>()).stamp : undefined)
  return call(`/api/vaultkit${path}`, { method, cookie, headers: opened ? { 'X-Vault-Stamp': opened } : {}, ...(body === undefined ? {} : { body: body as Record<string, unknown> }) })
}
const vaultOf = async (cookie: string) => (await web(cookie, '/vault')).json<{ ciphers: Cipher[]; folders: Folder[] }>()

const form = async (fields: Record<string, string>, ip?: string) => {
  const { exports } = await import('cloudflare:workers')
  return exports.default.fetch('http://example.com/identity/connect/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(ip ? { 'CF-Connecting-IP': ip } : {}) }, body: new URLSearchParams(fields),
  })
}
const login = (email: string, password = HASH, ip?: string) => form({ grant_type: 'password', username: email, password, scope: 'api offline_access', client_id: 'cli' }, ip)
const bearer = async (email: string) => ({ Authorization: `Bearer ${(await (await login(email)).json<{ access_token: string }>()).access_token}` })

async function owner() {
  const { cookie } = await bootstrapAdmin()
  expect((await web(cookie, '/setup', 'POST', keys)).status).toBe(200)
  return cookie
}
async function two() {
  const admin = await owner()
  const alice = await accountSession(admin, 'alice')
  expect((await web(alice, '/setup', 'POST', keys)).status).toBe(200)
  return { admin, alice }
}
const create = async (cookie: string, extra: Record<string, unknown> = {}) => {
  const response = await web(cookie, '/ciphers', 'POST', { type: 1, name: enc(3), login: { username: enc(4) }, ...extra })
  expect(response.status).toBe(200)
  return response.json<Cipher>()
}
const save = (cookie: string, cipher: Cipher, change: Record<string, unknown> = {}) =>
  web(cookie, `/ciphers/${cipher.id}`, 'PUT', { ...cipher, ...change, lastKnownRevisionDate: cipher.revisionDate })

describe('web vault: unlock', () => {
  it('gives the wrapped key for the right hash only, and the KDF before that', async () => {
    const cookie = await owner()
    expect(await (await web(cookie, '/status')).json()).toMatchObject({ exists: true, disabled: false, kdf: { kdf: 0, kdfIterations: 600000 } })
    const wrong = await web(cookie, '/unlock', 'POST', { masterPasswordHash: WRONG })
    expect(wrong.status).toBe(400)
    expect(await wrong.json()).toEqual({ error: 'Master password salah.' })
    expect(await (await web(cookie, '/unlock', 'POST', { masterPasswordHash: HASH })).json()).toEqual({ key: enc(1), stamp: expect.any(String) })
    expect(JSON.stringify(await (await web(cookie, '/vault')).json())).not.toContain(enc(1))
    expect((await web(cookie, '/unlock', 'POST', {})).status).toBe(400)
  })

  it('stops after five wrong guesses, without locking the apps out', async () => {
    const cookie = await owner()
    for (let i = 0; i < 4; i++) expect((await web(cookie, '/unlock', 'POST', { masterPasswordHash: WRONG })).status).toBe(400)
    expect((await web(cookie, '/unlock', 'POST', { masterPasswordHash: HASH })).status).toBe(200) // clears the count
    for (let i = 0; i < 5; i++) expect((await web(cookie, '/unlock', 'POST', { masterPasswordHash: WRONG })).status).toBe(400)
    expect((await web(cookie, '/unlock', 'POST', { masterPasswordHash: HASH })).status).toBe(429)
    expect((await login(loginName('owner'))).status).toBe(200)
  })
})

describe('web vault: access', () => {
  const routes: [string, string, unknown?][] = [
    ['/vault', 'GET'], ['/unlock', 'POST', { masterPasswordHash: HASH }], ['/ciphers', 'POST', { type: 1, name: enc(3) }],
    ['/ciphers/x', 'PUT', { type: 1, name: enc(3), lastKnownRevisionDate: '2026-01-01T00:00:00.000Z' }], ['/ciphers/x', 'DELETE'],
    ['/ciphers/x/trash', 'PUT', {}], ['/ciphers/x/restore', 'PUT', {}],
    ['/folders', 'POST', { name: enc(5) }], ['/folders/x', 'PUT', { name: enc(5) }], ['/folders/x', 'DELETE'],
  ]
  const statuses = (cookie: string | undefined) => Promise.all(routes.map(async ([path, method, body]) => (await web(cookie, path, method, body)).status))

  it('needs a session, a vault, and an enabled vault on every route', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(new Set(await statuses(undefined))).toEqual(new Set([401]))
    expect(new Set(await statuses(cookie))).toEqual(new Set([404]))
    await web(cookie, '/setup', 'POST', keys)
    const { runInDurableObject } = await import('cloudflare:test')
    const { env } = await import('cloudflare:workers')
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => { state.storage.sql.exec("UPDATE vaultkit_accounts SET disabled_at = 'now'") })
    expect(new Set(await statuses(cookie))).toEqual(new Set([403]))
    expect(await (await web(cookie, '/vault')).json()).toEqual({ error: 'Brankas ini dinonaktifkan.' })
    expect(await (await web(cookie, '/status')).json()).toMatchObject({ exists: true, disabled: true })
  })

  it('refuses a write from another origin', async () => {
    const cookie = await owner()
    const response = await call('/api/vaultkit/ciphers', { method: 'POST', cookie, body: { type: 1, name: enc(3) }, headers: { Origin: 'https://evil.example' } })
    expect(response.status).toBe(403)
  })

  it('answers 404 for another account\'s item and folder', async () => {
    const { admin, alice } = await two()
    const cipher = await create(alice)
    const folder = await (await web(alice, '/folders', 'POST', { name: enc(5) })).json<Folder>()
    expect((await save(admin, cipher)).status).toBe(404)
    expect((await web(admin, `/ciphers/${cipher.id}/trash`, 'PUT', {})).status).toBe(404)
    expect((await web(admin, `/ciphers/${cipher.id}/restore`, 'PUT', {})).status).toBe(404)
    await web(alice, `/ciphers/${cipher.id}/trash`, 'PUT', {})
    expect((await web(admin, `/ciphers/${cipher.id}`, 'DELETE')).status).toBe(404)
    expect((await web(admin, `/folders/${folder.id}`, 'PUT', { name: enc(6) })).status).toBe(404)
    expect((await web(admin, `/folders/${folder.id}`, 'DELETE')).status).toBe(404)
    expect((await vaultOf(admin)).ciphers).toEqual([])
    // A folder of somebody else is dropped, not linked.
    expect(await create(admin, { folderId: folder.id })).toMatchObject({ folderId: null })
    const kept = await vaultOf(alice)
    expect(kept.ciphers).toHaveLength(1)
    expect(kept.folders).toMatchObject([{ id: folder.id, name: enc(5) }])
  })
})

describe('web vault: items', () => {
  it('keeps fields it does not know, through both APIs', async () => {
    const cookie = await owner()
    const auth = await bearer(loginName('owner'))
    const extra = {
      reprompt: 1, key: enc(20), archivedDate: '2026-12-01T00:00:00.000Z', somethingNew: { deep: [1, enc(21)] },
      fields: [{ type: 1, name: enc(22), value: enc(23), linkedId: null }], passwordHistory: [{ password: enc(24), lastUsedDate: '2026-01-01T00:00:00.000Z' }],
      login: { username: enc(4), uris: [{ uri: enc(25), uriChecksum: enc(26), match: 3 }], fido2Credentials: [{ credentialId: enc(27), counter: enc(28) }] },
    }
    const made = await (await call('/api/ciphers', { method: 'POST', headers: auth, body: { type: 1, name: enc(3), ...extra } })).json<Cipher>()
    const [read] = (await vaultOf(cookie)).ciphers
    expect(read).toMatchObject(extra)
    expect((await save(cookie, read!, { name: enc(9) })).status).toBe(200)
    const synced = await (await call(`/api/ciphers/${made.id}`, { headers: auth })).json<Cipher>()
    expect(synced).toMatchObject({ ...extra, name: enc(9) })
  })

  it('refuses a save when the item changed since it was read, and changes nothing', async () => {
    const cookie = await owner()
    const first = await create(cookie)
    const second = await (await save(cookie, first, { name: enc(8) })).json<Cipher>()
    expect(second.revisionDate > first.revisionDate).toBe(true)
    const stale = await save(cookie, first, { name: enc(9) })
    expect(stale.status).toBe(409)
    expect((await stale.json<{ error: string }>()).error).toContain('sudah berubah')
    expect((await vaultOf(cookie)).ciphers).toMatchObject([{ name: enc(8), revisionDate: second.revisionDate }])
    // Also when it went to the trash meanwhile; and a save must say what it read.
    await web(cookie, `/ciphers/${first.id}/trash`, 'PUT', {})
    expect((await save(cookie, second, { name: enc(9) })).status).toBe(409)
    expect((await web(cookie, `/ciphers/${first.id}`, 'PUT', { type: 1, name: enc(9) })).status).toBe(400)
  })

  it('honours lastKnownRevisionDate of a Bitwarden client within a second, and does not require it', async () => {
    const cookie = await owner()
    const auth = await bearer(loginName('owner'))
    const { id, revisionDate } = await create(cookie)
    const put = (lastKnownRevisionDate?: unknown) => call(`/api/ciphers/${id}`, { method: 'PUT', headers: auth, body: { type: 1, name: enc(3), lastKnownRevisionDate } })
    const at = Date.parse(revisionDate)
    const old = await put(new Date(at - 5000).toISOString())
    expect(old.status).toBe(400)
    expect(await old.json()).toMatchObject({ object: 'error', ErrorModel: { Object: 'error' } })
    expect((await vaultOf(cookie)).ciphers[0]!.revisionDate).toBe(revisionDate)
    expect((await put(revisionDate.replace(/\.\d+Z$/, 'Z'))).status).toBe(200) // whole seconds
    expect((await put()).status).toBe(200)
    expect((await put(null)).status).toBe(200)
    // Creating never compares: the SDK sends its own clock there.
    expect((await call('/api/ciphers', { method: 'POST', headers: auth, body: { type: 1, name: enc(3), lastKnownRevisionDate: '2020-01-01T00:00:00Z' } })).status).toBe(200)
  })

  it('refuses an item without a readable name or type', async () => {
    const cookie = await owner()
    expect((await web(cookie, '/ciphers', 'POST', { type: 1, name: 'plain text' })).status).toBe(400)
    expect((await web(cookie, '/ciphers', 'POST', { name: enc(3) })).status).toBe(400)
    expect((await web(cookie, '/folders', 'POST', { name: 'plain text' })).status).toBe(400)
  })
})

describe('web vault: trash and folders', () => {
  it('trashes, restores through both APIs, and deletes for good only from the trash', async () => {
    const cookie = await owner()
    const auth = await bearer(loginName('owner'))
    const { id } = await create(cookie)
    expect((await web(cookie, `/ciphers/${id}`, 'DELETE')).status).toBe(409)
    const trashed = await (await web(cookie, `/ciphers/${id}/trash`, 'PUT', {})).json<Cipher>()
    expect(trashed.deletedDate).not.toBeNull()
    const restored = await call(`/api/ciphers/${id}/restore`, { method: 'PUT', headers: auth })
    expect(restored.status).toBe(200)
    expect(await restored.json()).toMatchObject({ id, deletedDate: null, name: enc(3) })
    await call(`/api/ciphers/${id}/delete`, { method: 'PUT', headers: auth })
    expect(await (await web(cookie, `/ciphers/${id}/restore`, 'PUT', {})).json()).toMatchObject({ id, deletedDate: null })
    await web(cookie, `/ciphers/${id}/trash`, 'PUT', {})
    expect((await web(cookie, `/ciphers/${id}`, 'DELETE')).status).toBe(200)
    expect((await vaultOf(cookie)).ciphers).toEqual([])
    expect((await call(`/api/ciphers/${id}/restore`, { method: 'PUT', headers: auth })).status).toBe(404)
    expect((await call(`/api/ciphers/${id}/restore`, { method: 'PUT' })).status).toBe(401)
  })

  it('renames a folder and keeps the items of a deleted one', async () => {
    const cookie = await owner()
    const folder = await (await web(cookie, '/folders', 'POST', { name: enc(5) })).json<Folder>()
    await create(cookie, { folderId: folder.id })
    expect(await (await web(cookie, `/folders/${folder.id}`, 'PUT', { name: enc(6) })).json()).toMatchObject({ name: enc(6) })
    expect((await vaultOf(cookie)).ciphers).toMatchObject([{ folderId: folder.id }])
    expect((await web(cookie, `/folders/${folder.id}`, 'DELETE')).status).toBe(200)
    expect(await vaultOf(cookie)).toMatchObject({ folders: [], ciphers: [{ folderId: null }] })
  })
})

describe('login rate limit', () => {
  it('blocks an email and address after five wrong passwords; refresh and other addresses go on', async () => {
    await owner()
    const email = loginName('owner')
    const { refresh_token } = await (await login(email, HASH, '192.0.2.1')).json<{ refresh_token: string }>()
    for (let i = 0; i < 5; i++) expect((await login(email, WRONG, '192.0.2.1')).status).toBe(400)
    const blocked = await login(email.toUpperCase(), HASH, '192.0.2.1')
    expect(blocked.status).toBe(429)
    expect(await blocked.json()).toMatchObject({ error: 'invalid_grant', ErrorModel: { Object: 'error' } })
    expect((await form({ grant_type: 'refresh_token', refresh_token }, '192.0.2.1')).status).toBe(200)
    expect((await login(email, HASH, '192.0.2.2')).status).toBe(200)
  })

  it('never counts successful logins', async () => {
    await owner()
    for (let i = 0; i < 7; i++) expect((await login(loginName('owner'))).status).toBe(200)
  })

  it('limits an unknown email the same way', async () => {
    for (let i = 0; i < 5; i++) expect((await login('nobody@example.test', WRONG)).status).toBe(400)
    expect((await login('nobody@example.test', WRONG)).status).toBe(429)
  })
})
