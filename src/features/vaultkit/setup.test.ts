import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, loginName } from '../../../tests/helpers'

// A vault is turned on from the vault page (/app) by a signed-in starter account; its email is the account's. Bitwarden's own
// "Create account" is refused.

const HASH = btoa('client-master-password-hash-32by')
const enc = (n: number) => `2.${btoa(`iv-${n}-padding!`)}|${btoa(`ciphertext-${n}`)}|${btoa(`mac-${n}-0123456789abcdef0123`)}`
const keys = { masterPasswordHash: HASH, key: enc(1), kdf: 0, kdfIterations: 600000, keys: { publicKey: btoa('x'.repeat(200)), encryptedPrivateKey: enc(2) } }
const setup = (cookie: string, body: Record<string, unknown> = keys) => call('/api/vaultkit/setup', { method: 'POST', cookie, body })
const status = async (cookie: string) => (await call('/api/vaultkit/status', { cookie })).json<Record<string, unknown>>()

describe('vault setup', () => {
  it('turns on one vault per account, with the account\'s email', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const alice = await accountSession(admin, 'alice')
    expect(await status(alice)).toMatchObject({ exists: false })
    expect((await setup(alice, { ...keys, email: 'someone-else@example.test' })).status).toBe(200)
    expect(await status(alice)).toMatchObject({ exists: true, email: loginName('alice'), items: 0, folders: 0, apps: 0 })
    expect((await setup(alice)).status).toBe(409)

    const { exports } = await import('cloudflare:workers')
    const token = await exports.default.fetch('http://example.com/identity/connect/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'password', username: loginName('alice'), password: HASH, scope: 'api offline_access', client_id: 'cli' }),
    })
    expect(token.status).toBe(200)
    // The page's onboarding counts the app as connected once it holds a refresh token.
    expect(await status(alice)).toMatchObject({ apps: 1 })
  })

  it('has no public landing page: / leads to the app', async () => {
    const response = await call('/')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/app')
  })

  it('needs a session and refuses keys it does not support', async () => {
    expect((await call('/api/vaultkit/setup', { method: 'POST', body: keys })).status).toBe(401)
    const { cookie } = await bootstrapAdmin()
    expect((await setup(cookie, { ...keys, kdf: 1, kdfIterations: 3, kdfMemory: 64, kdfParallelism: 4 })).status).toBe(400)
    expect((await setup(cookie, { ...keys, key: 'plain' })).status).toBe(400)
    expect(await status(cookie)).toMatchObject({ exists: false })
  })

  it('refuses registration from a Bitwarden client', async () => {
    for (const path of ['/api/bw/identity/accounts/register', '/identity/accounts/register', '/api/accounts/register']) {
      const response = await call(path, { method: 'POST', headers: { Origin: 'chrome-extension://bitwarden' }, body: { email: 'x@example.test', ...keys } })
      expect(response.status, path).toBe(403)
      expect(await response.json(), path).toMatchObject({ object: 'error' })
    }
  })
})

describe('who may log in', () => {
  const inMain = async <T>(run: (sql: SqlStorage) => T) => {
    const { runInDurableObject } = await import('cloudflare:test')
    const { env } = await import('cloudflare:workers')
    return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
  }
  const token = async (form: Record<string, string>) => {
    const { exports } = await import('cloudflare:workers')
    return exports.default.fetch('http://example.com/identity/connect/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form),
    })
  }
  const passwordLogin = () => token({ grant_type: 'password', username: loginName('alice'), password: HASH, scope: 'api offline_access', client_id: 'cli' })
  const sync = (access: string) => call('/api/sync', { headers: { Authorization: `Bearer ${access}` } })

  /** Alice's vault, signed in: her starter id and the tokens of a client. */
  async function aliceSignedIn() {
    const { cookie: admin } = await bootstrapAdmin()
    expect((await setup(await accountSession(admin, 'alice'))).status).toBe(200)
    const tokens = await (await passwordLogin()).json<{ access_token: string; refresh_token: string }>()
    expect((await sync(tokens.access_token)).status).toBe(200)
    const id = await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE email = ?', loginName('alice')).one().id)
    return { admin, id, ...tokens }
  }
  const refused = async (access: string, refresh: string) => {
    expect((await sync(access)).status).toBe(401)
    expect((await token({ grant_type: 'refresh_token', refresh_token: refresh })).status).toBe(400)
    expect((await passwordLogin()).status).toBe(400)
  }

  it('refuses a disabled starter account at once, tokens issued before included', async () => {
    const { admin, id, access_token, refresh_token } = await aliceSignedIn()
    expect((await call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin, body: { active: false } })).status).toBe(200)
    await refused(access_token, refresh_token)
  })

  it('refuses a disabled vault and a vault without a starter account', async () => {
    const { access_token, refresh_token } = await aliceSignedIn()
    await inMain(sql => sql.exec("UPDATE vaultkit_accounts SET disabled_at = 'now'"))
    await refused(access_token, refresh_token)
    await inMain(sql => sql.exec('UPDATE vaultkit_accounts SET disabled_at = NULL, user_id = NULL'))
    await refused(access_token, refresh_token)
  })
})

describe('account deletion', () => {
  it('removes the vault with its items, folders, and refresh tokens', async () => {
    const { runInDurableObject } = await import('cloudflare:test')
    const { env, exports } = await import('cloudflare:workers')
    const inMain = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
    const { cookie: admin } = await bootstrapAdmin()
    expect((await setup(await accountSession(admin, 'alice'))).status).toBe(200)
    const tokens = await (await exports.default.fetch('http://example.com/identity/connect/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'password', username: loginName('alice'), password: HASH, scope: 'api offline_access', client_id: 'cli' }),
    })).json<{ access_token: string }>()
    const auth = { Authorization: `Bearer ${tokens.access_token}` }
    expect((await call('/api/folders', { method: 'POST', headers: auth, body: { name: enc(5) } })).status).toBe(200)
    expect((await call('/api/ciphers', { method: 'POST', headers: auth, body: { type: 1, name: enc(6) } })).status).toBe(200)

    const count = () => inMain(sql => ['vaultkit_accounts', 'vaultkit_ciphers', 'vaultkit_folders', 'vaultkit_refresh_tokens']
      .map(table => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n))
    expect(await count()).toEqual([1, 1, 1, 1])
    const id = await inMain(sql => sql.exec<{ id: number }>('SELECT id FROM users WHERE email = ?', loginName('alice')).one().id)
    expect((await call(`/api/admin/users/${id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await count()).toEqual([0, 0, 0, 0])
  })
})
