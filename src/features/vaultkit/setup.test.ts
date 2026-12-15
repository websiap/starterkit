import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, loginName } from '../../../tests/helpers'

// A vault is turned on from /app/vault by a signed-in starter account; its email is the account's. Bitwarden's own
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
    expect(await status(alice)).toMatchObject({ exists: true, email: loginName('alice'), items: 0, folders: 0 })
    expect((await setup(alice)).status).toBe(409)

    const { exports } = await import('cloudflare:workers')
    const token = await exports.default.fetch('http://example.com/identity/connect/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'password', username: loginName('alice'), password: HASH, scope: 'api offline_access', client_id: 'cli' }),
    })
    expect(token.status).toBe(200)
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
