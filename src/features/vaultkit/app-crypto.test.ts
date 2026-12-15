import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, loginName } from '../../../tests/helpers'
import { decryptEncString, makeVaultKeys, openUserKey } from './app/crypto'

// The browser side of /app/vault: keys made from a master password open a vault the server accepts, and the same
// password unwraps them again, as a Bitwarden client does. 100,000 iterations keep the test fast (setup accepts it).

const PASSWORD = 'correct horse battery staple'
const ITERATIONS = 100_000

describe('vault keys made in the browser', () => {
  it('turn a vault on, sign in, and unwrap again with the same password only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const alice = await accountSession(admin, 'alice')
    const email = loginName('alice')
    const body = await makeVaultKeys(PASSWORD, email, ITERATIONS)
    expect(body).toMatchObject({ kdf: 0, kdfIterations: ITERATIONS })
    expect((await call('/api/vaultkit/setup', { method: 'POST', cookie: alice, body })).status).toBe(200)

    const { exports } = await import('cloudflare:workers')
    const token = await exports.default.fetch('http://example.com/identity/connect/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'password', username: email, password: body.masterPasswordHash, scope: 'api offline_access', client_id: 'cli' }),
    })
    expect(token.status).toBe(200)
    const { Key, PrivateKey } = await token.json<{ Key: string; PrivateKey: string }>()
    expect(Key).toBe(body.key)

    const userKey = await openUserKey(Key, PASSWORD, email, ITERATIONS)
    expect(userKey.length).toBe(64)
    const pkcs8 = await decryptEncString(PrivateKey, userKey)
    await expect(crypto.subtle.importKey('pkcs8', pkcs8, { name: 'RSA-OAEP', hash: 'SHA-1' }, false, ['decrypt'])).resolves.toBeDefined()

    await expect(openUserKey(Key, 'wrong password', email, ITERATIONS)).rejects.toThrow()
    await expect(openUserKey(Key, PASSWORD, 'other@example.test', ITERATIONS)).rejects.toThrow()
  })
})
