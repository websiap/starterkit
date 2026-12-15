import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The vault API as a Bitwarden client calls it: cross-origin (no Origin of this site), form-urlencoded at the token
// endpoint, Bearer tokens elsewhere. The server never decrypts, so shaped EncStrings stand in for real ones.

const enc = (n: number) => `2.${btoa(`iv-${n}-padding!`)}|${btoa(`ciphertext-${n}`)}|${btoa(`mac-${n}-0123456789abcdef0123`)}`
const HASH = btoa('client-master-password-hash-32by')
const PUBLIC_KEY = btoa('x'.repeat(200))

const client = (path: string, init: { method?: string; body?: unknown; token?: string; form?: Record<string, string> } = {}) =>
  call(`/api/bw${path}`, {
    method: init.method ?? (init.body || init.form ? 'POST' : 'GET'),
    body: init.form ? undefined : init.body,
    headers: {
      Origin: 'chrome-extension://bitwarden',
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      ...(init.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
  })

const login = () => fetchToken('me@example.test', HASH)

/** The token endpoint as a client calls it: form-urlencoded, no Origin. */
async function fetchToken(email: string, password: string) {
  const { exports } = await import('cloudflare:workers')
  return exports.default.fetch(new Request('http://example.com/api/bw/identity/connect/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Device-Type': '8' },
    body: new URLSearchParams({ grant_type: 'password', username: email, password, scope: 'api offline_access', client_id: 'cli' }),
  }))
}

/** The vault of `me@example.test`: a starter account (the first admin, `loginName('me')`) turns it on from /app/vault. */
async function register() {
  const { cookie } = await bootstrapAdmin('me')
  return call('/api/vaultkit/setup', {
    method: 'POST', cookie,
    body: { masterPasswordHash: HASH, key: enc(1), kdf: 0, kdfIterations: 600000, keys: { publicKey: PUBLIC_KEY, encryptedPrivateKey: enc(2) } },
  })
}

describe('vaultkit API', () => {
  it('registers, signs in, and syncs a cipher end to end', async () => {
    expect((await register()).status).toBe(200)
    const prelogin = await client('/identity/accounts/prelogin', { body: { email: 'ME@example.test' } })
    expect(await prelogin.json()).toMatchObject({ kdf: 0, kdfIterations: 600000 })

    const tokenResponse = await login()
    expect(tokenResponse.status).toBe(200)
    const token = await tokenResponse.json() as { access_token: string; refresh_token: string; Key: string }
    expect(token.Key).toBe(enc(1))

    const created = await client('/api/ciphers', { token: token.access_token, body: { type: 1, name: enc(3), login: { username: enc(4) } } })
    expect(created.status).toBe(200)
    const sync = await (await client('/api/sync', { token: token.access_token })).json() as { profile: { email: string }; ciphers: { name: string; login: { username: string } }[] }
    expect(sync.profile.email).toBe('me@example.test')
    expect(sync.ciphers).toMatchObject([{ name: enc(3), login: { username: enc(4) } }])

    const { exports } = await import('cloudflare:workers')
    const refreshed = await exports.default.fetch(new Request('http://example.com/api/bw/identity/connect/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refresh_token }),
    }))
    expect(refreshed.status).toBe(200)
  })

  it('refuses a wrong password and a missing token', async () => {
    await register()
    const wrong = await fetchToken('me@example.test', btoa('another-master-password-hash-32b'))
    expect(wrong.status).toBe(400)
    expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' })
    expect((await client('/api/sync')).status).toBe(401)
  })

  // Chrome checks CORS for an extension (Firefox does not): every Bitwarden client header must be allowed.
  it('answers the preflight of a browser extension', async () => {
    const requested = ['authorization', 'content-type', 'bitwarden-client-name', 'bitwarden-client-version', 'device-type', 'is-prerelease']
    for (const path of ['/api/bw/api/sync', '/api/sync', '/identity/connect/token']) {
      const response = await call(path, {
        method: 'OPTIONS',
        headers: { Origin: 'chrome-extension://bitwarden', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': requested.join(',') },
      })
      expect(response.status, path).toBe(204)
      expect(response.headers.get('Access-Control-Allow-Origin'), path).toBe('*')
      const allowed = response.headers.get('Access-Control-Allow-Headers')!.toLowerCase()
      for (const header of requested) expect(allowed, `${path} ${header}`).toContain(header)
    }
  })
})

describe('vaultkit server URL at the root', () => {
  /** A client set to `https://<host>`: the same calls without the `/api/bw` prefix. */
  const atRoot = async (path: string, init: { method?: string; body?: BodyInit; token?: string; type?: string } = {}) => {
    const { exports } = await import('cloudflare:workers')
    return exports.default.fetch(new Request(`http://example.com${path}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      body: init.body,
      headers: {
        'Device-Type': '8',
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
        ...(init.type ? { 'Content-Type': init.type } : {}),
      },
    }))
  }

  it('signs in, syncs, and reports the root as the server URL', async () => {
    expect((await register()).status).toBe(200)
    const prelogin = await atRoot('/identity/accounts/prelogin', { body: JSON.stringify({ email: 'me@example.test' }), type: 'application/json' })
    expect(await prelogin.json()).toMatchObject({ kdf: 0 })
    const tokenResponse = await atRoot('/identity/connect/token', {
      body: new URLSearchParams({ grant_type: 'password', username: 'me@example.test', password: HASH, scope: 'api offline_access', client_id: 'cli' }),
      type: 'application/x-www-form-urlencoded',
    })
    expect(tokenResponse.status).toBe(200)
    const { access_token } = await tokenResponse.json() as { access_token: string }
    const sync = await atRoot('/api/sync', { token: access_token })
    expect(sync.status).toBe(200)
    expect(await sync.json()).toMatchObject({ profile: { email: 'me@example.test' } })

    const config = await (await atRoot('/api/config')).json() as { environment: { api: string; identity: string } }
    expect(config.environment).toMatchObject({ api: 'http://example.com/api', identity: 'http://example.com/identity' })
    expect((await (await atRoot('/config')).json() as { object: string }).object).toBe('config')
  })

  // Guard: a starter or plugin route under the same `/api/<x>` would take a Bitwarden path from the vault. Every vault
  // route must still reach the vault at the root: never the starter's session refusal, never a 404.
  it('serves every vault route at the root', async () => {
    const modules = import.meta.glob<Record<string, unknown>>('/src/features/vaultkit/routes/api/bw/**/*.ts', { eager: true })
    const paths = Object.entries(modules).map(([file, module]) => ({
      path: file.replace(/^\/src\/features\/vaultkit\/routes\/api\/bw/, '').replace(/\.ts$/, '').replace(/\/index$/, '').replace(/\[\w+\]/g, 'x'),
      method: ['GET', 'POST', 'PUT', 'DELETE'].find(method => method in module)!,
    }))
    expect(paths.length).toBeGreaterThan(10)
    for (const { path, method } of paths) {
      const response = await atRoot(path, { method, ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}', type: 'application/json' }) })
      const text = await response.text()
      expect(response.status, `${method} ${path}`).not.toBe(404)
      expect(text, `${method} ${path}`).not.toContain('Silakan login')
    }
  })
})

describe('vaultkit cipher shapes from other clients', () => {
  const token = async () => {
    expect((await register()).status).toBe(200)
    return (await (await login()).json() as { access_token: string }).access_token
  }

  it('accepts a cipher wrapped in Cipher or cipher, PascalCase fields, and a numeric-string type', async () => {
    const access = await token()
    for (const body of [
      { Cipher: { type: 1, name: enc(10) } },
      { cipher: { type: 1, name: enc(11) } },
      { Type: 2, Name: enc(12), SecureNote: { type: 0 } },
      { type: '1', name: enc(13) },
    ]) {
      const response = await client('/api/ciphers', { token: access, body })
      expect(response.status, JSON.stringify(Object.keys(body))).toBe(200)
      const saved = await response.json() as { type: number; name: string }
      expect(typeof saved.type).toBe('number')
      expect(saved.name).toMatch(/^2\./)
    }
  })

  // bitwarden/android CipherJsonRequest: `name` is nullable and the cipher may come as an encrypted `data` blob.
  it('accepts a cipher whose name is null when its data is an EncString, and returns data on sync', async () => {
    const access = await token()
    const created = await client('/api/ciphers', { token: access, body: { type: 1, name: null, data: enc(20), encryptedFor: 'me' } })
    expect(created.status).toBe(200)
    const sync = await (await client('/api/sync', { token: access })).json() as { ciphers: { data: string }[] }
    expect(sync.ciphers.map(cipher => cipher.data)).toContain(enc(20))
    const neither = await (await client('/api/ciphers', { token: access, body: { type: 1, name: null, data: 'polos' } })).json() as { message: string }
    expect(neither.message).toContain('name')
  })

  it('says which field is wrong, without echoing its value', async () => {
    const access = await token()
    const missing = await (await client('/api/ciphers', { token: access, body: { type: 1 } })).json() as { message: string }
    expect(missing.message).toContain('name')
    const plain = await (await client('/api/ciphers', { token: access, body: { type: 1, name: 'rahasia-polos' } })).json() as { message: string }
    expect(plain.message).toContain('name')
    expect(plain.message).not.toContain('rahasia-polos')
    const badType = await (await client('/api/ciphers', { token: access, body: { type: 'login', name: enc(1) } })).json() as { message: string }
    expect(badType.message).toContain('type')
  })
})
