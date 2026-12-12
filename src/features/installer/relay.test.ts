import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:workers'
import { bootstrapAdmin, call as rawCall, ORIGIN } from '../../../tests/helpers'
import { allowed, CLOUDFLARE_API } from './relay'
import { relayClient } from './deploy/cloudflare'

const ACCOUNT = '0123456789abcdef0123456789abcdef'
const TOKEN = 'Bearer test-token-abcdefghijklmnop'

afterEach(() => vi.restoreAllMocks())

// The relay and the probe need a session: every call below is signed in unless it says otherwise.
let session = ''
beforeEach(async () => { session = (await bootstrapAdmin()).cookie })
const call = (path: string, options: Parameters<typeof rawCall>[1] = {}) => rawCall(path, { cookie: session, ...options })

/** Replaces outbound fetch; records each call and answers `body`. */
function upstream(body: unknown = { success: true, result: [] }, status = 200) {
  const calls: { url: string; method: string; headers: Headers; body: string; redirect: RequestRedirect }[] = []
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init)
    if (!request.url.startsWith(CLOUDFLARE_API) && !request.url.includes('.workers.dev/')) return real(input as RequestInfo, init)
    calls.push({ url: request.url, method: request.method, headers: request.headers, body: new TextDecoder().decode(await request.arrayBuffer()), redirect: request.redirect })
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'cf=1' } })
  })
  return calls
}

describe('relay allowlist', () => {
  it('allows the install calls and nothing that deletes or reaches elsewhere', () => {
    expect(allowed('json', 'GET', '/accounts?per_page=50')).toBe(true)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/workers/scripts`)).toBe(true)
    expect(allowed('json', 'POST', `/accounts/${ACCOUNT}/r2/buckets`)).toBe(true)
    expect(allowed('json', 'POST', `/accounts/${ACCOUNT}/workers/scripts/resto/assets-upload-session`)).toBe(true)
    expect(allowed('multipart', 'PUT', `/accounts/${ACCOUNT}/workers/scripts/resto`)).toBe(true)
    expect(allowed('multipart', 'POST', `/accounts/${ACCOUNT}/workers/assets/upload?base64=true`)).toBe(true)

    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/storage/kv/namespaces?per_page=100&page=1`)).toBe(true)
    expect(allowed('json', 'POST', `/accounts/${ACCOUNT}/storage/kv/namespaces`)).toBe(true)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/storage/kv/namespaces/${ACCOUNT}/values/kit`)).toBe(true)
    expect(allowed('json', 'PUT', `/accounts/${ACCOUNT}/storage/kv/namespaces/${ACCOUNT}/values/kit`)).toBe(true)

    expect(allowed('json', 'GET', `/zones?account.id=${ACCOUNT}&status=active&per_page=50&page=1`)).toBe(true)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/workers/domains?service=resto`)).toBe(true)
    expect(allowed('json', 'PUT', `/accounts/${ACCOUNT}/workers/domains`)).toBe(true)

    expect(allowed('json', 'DELETE', `/accounts/${ACCOUNT}/workers/domains/${ACCOUNT}`)).toBe(false) // never removes a domain
    expect(allowed('json', 'POST', '/zones')).toBe(false)
    expect(allowed('json', 'GET', '/zones/0123456789abcdef0123456789abcdef/dns_records')).toBe(false) // zones, not their DNS
    expect(allowed('json', 'PUT', '/zones/0123456789abcdef0123456789abcdef/settings/ssl')).toBe(false)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/storage/kv/namespaces/${ACCOUNT}/values/session`)).toBe(false) // only the kit's key
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/storage/kv/namespaces/${ACCOUNT}/keys`)).toBe(false)
    expect(allowed('json', 'DELETE', `/accounts/${ACCOUNT}/storage/kv/namespaces/${ACCOUNT}`)).toBe(false)
    expect(allowed('json', 'PUT', `/accounts/${ACCOUNT}/workers/scripts/resto`)).toBe(false) // a script upload is multipart
    expect(allowed('json', 'PUT', `/accounts/${ACCOUNT}/workers/scripts/resto/secrets`)).toBe(false) // recovery uses its fixed endpoint
    expect(allowed('json', 'DELETE', `/accounts/${ACCOUNT}/workers/scripts/resto`)).toBe(false)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/workers/scripts/resto/content`)).toBe(false)
    expect(allowed('json', 'GET', '/user/tokens')).toBe(false)
    expect(allowed('json', 'POST', '/user/tokens')).toBe(false)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/../user/tokens`)).toBe(false)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/workers/scripts/Bad_Name/settings`)).toBe(false)
    expect(allowed('json', 'GET', '//evil.example/accounts')).toBe(false)
  })

  it('allows reading and creating Vectorize indexes and their metadata indexes, and nothing else of Vectorize', () => {
    const base = `/accounts/${ACCOUNT}/vectorize/v2/indexes`
    expect(allowed('json', 'GET', base)).toBe(true)
    expect(allowed('json', 'POST', base)).toBe(true)
    expect(allowed('json', 'GET', `${base}/feedback-vectors`)).toBe(true)
    expect(allowed('json', 'GET', `${base}/v-1app-vectors/metadata_index/list`)).toBe(true)
    expect(allowed('json', 'POST', `${base}/feedback-vectors/metadata_index/create`)).toBe(true)

    expect(allowed('json', 'DELETE', `${base}/feedback-vectors`)).toBe(false)
    expect(allowed('json', 'POST', `${base}/feedback-vectors/metadata_index/delete`)).toBe(false)
    for (const action of ['query', 'insert', 'upsert', 'get_by_ids', 'delete_by_ids', 'list', 'info']) {
      expect(allowed('json', 'POST', `${base}/feedback-vectors/${action}`)).toBe(false) // never the vectors
      expect(allowed('json', 'GET', `${base}/feedback-vectors/${action}`)).toBe(false)
    }
    expect(allowed('json', 'GET', `${base}/1app-vectors`)).toBe(false) // an index name starts with a letter
    expect(allowed('json', 'GET', `${base}/Feedback`)).toBe(false)
    expect(allowed('json', 'GET', `${base}/${'a'.repeat(65)}`)).toBe(false)
    expect(allowed('json', 'GET', `${base}?per_page=1`)).toBe(false)
    expect(allowed('json', 'GET', `/accounts/${ACCOUNT}/vectorize/indexes/feedback-vectors`)).toBe(false) // not the deprecated v1 API
    expect(allowed('multipart', 'POST', `${base}/feedback-vectors/insert`)).toBe(false)
  })
})

describe('POST /api/relay', () => {
  it('forwards one call with the token and answers with Cloudflare status and JSON only', async () => {
    const calls = upstream({ success: true, result: [{ id: ACCOUNT, name: 'Toko' }] })
    const response = await call('/api/relay', { method: 'POST', body: { method: 'GET', path: '/accounts?per_page=50' }, headers: { Authorization: TOKEN } })
    expect(response.status).toBe(200)
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(await response.json()).toEqual({ success: true, result: [{ id: ACCOUNT, name: 'Toko' }] })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ url: `${CLOUDFLARE_API}/accounts?per_page=50`, method: 'GET' })
    expect(calls[0]!.headers.get('authorization')).toBe(TOKEN)
  })

  it('sends a body as JSON and passes Cloudflare errors through', async () => {
    const calls = upstream({ success: false, errors: [{ code: 10004, message: 'bucket exists' }] }, 409)
    const response = await call('/api/relay', { method: 'POST', body: { method: 'POST', path: `/accounts/${ACCOUNT}/r2/buckets`, body: { name: 'resto-files' } }, headers: { Authorization: TOKEN } })
    expect(response.status).toBe(409)
    expect(calls[0]!.body).toBe('{"name":"resto-files"}')
    expect(calls[0]!.headers.get('content-type')).toBe('application/json')
  })

  it('refuses a call outside the list, a missing token, another origin, and a bad envelope, without calling out', async () => {
    const calls = upstream()
    const outside = await call('/api/relay', { method: 'POST', body: { method: 'GET', path: '/user/tokens' }, headers: { Authorization: TOKEN } })
    expect(outside.status).toBe(403)
    const noToken = await call('/api/relay', { method: 'POST', body: { method: 'GET', path: '/accounts' } })
    expect(noToken.status).toBe(401)
    const foreign = await call('/api/relay', { method: 'POST', body: { method: 'GET', path: '/accounts' }, headers: { Authorization: TOKEN, Origin: 'https://evil.example' } })
    expect(foreign.status).toBe(403)
    const bad = await call('/api/relay', { method: 'POST', body: { path: '/accounts' }, headers: { Authorization: TOKEN } })
    expect(bad.status).toBe(400)
    expect(calls).toHaveLength(0)
  })
})

describe('without a session', () => {
  it('refuses the relay, the upload, the probe, and a release zip, without calling out', async () => {
    const calls = upstream()
    const anonymous = { cookie: '' }
    expect((await call('/api/relay', { ...anonymous, method: 'POST', body: { method: 'GET', path: '/accounts' }, headers: { Authorization: TOKEN } })).status).toBe(401)
    const upload = new Request(`${ORIGIN}/api/relay/upload`, {
      method: 'POST', body: new FormData(),
      headers: { Origin: ORIGIN, Authorization: TOKEN, 'X-Relay-Method': 'PUT', 'X-Relay-Path': `/accounts/${ACCOUNT}/workers/scripts/resto` },
    })
    expect((await (await import('cloudflare:workers')).exports.default.fetch(upload)).status).toBe(401)
    expect((await call('/api/probe?host=resto.toko.workers.dev', anonymous)).status).toBe(401)
    expect((await call('/api/releases/resto/1.0.0/zip', anonymous)).status).toBe(401)
    expect(calls).toHaveLength(0)
  })
})

describe('POST /api/relay/upload', () => {
  it('streams a multipart body through with its content type', async () => {
    const calls = upstream({ success: true, result: { id: 'resto' } })
    const form = new FormData()
    form.append('metadata', new Blob(['{"main_module":"index.js"}'], { type: 'application/json' }))
    const request = new Request(`${ORIGIN}/api/relay/upload`, {
      method: 'POST', body: form,
      headers: { Origin: ORIGIN, Cookie: session, Authorization: TOKEN, 'X-Relay-Method': 'PUT', 'X-Relay-Path': `/accounts/${ACCOUNT}/workers/scripts/resto` },
    })
    const response = await (await import('cloudflare:workers')).exports.default.fetch(request)
    expect(response.status).toBe(200)
    expect(calls[0]).toMatchObject({ method: 'PUT', url: `${CLOUDFLARE_API}/accounts/${ACCOUNT}/workers/scripts/resto` })
    expect(calls[0]!.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/)
    expect(calls[0]!.body).toContain('{"main_module":"index.js"}')
  })

  it('forwards a JSON body too large for /api/relay, sent as one multipart part, as JSON', async () => {
    const calls = upstream({ success: true, result: { jwt: 'j', buckets: [] } })
    const manifest = Object.fromEntries(Array.from({ length: 12_000 }, (_, i) => [`/api/v1/villages/${i}.json`, { hash: 'a'.repeat(32), size: i }]))
    const json = JSON.stringify({ manifest })
    expect(json.length).toBeGreaterThan(512 * 1024) // over the JSON route's limit
    const form = new FormData()
    form.append('json', new Blob([json], { type: 'application/json' }))
    const path = `/accounts/${ACCOUNT}/workers/scripts/wilayah/assets-upload-session`
    const send = (relayPath: string, body: FormData) => (async () => (await import('cloudflare:workers')).exports.default.fetch(new Request(`${ORIGIN}/api/relay/upload`, {
      method: 'POST', body,
      headers: { Origin: ORIGIN, Cookie: session, Authorization: TOKEN, 'X-Relay-Method': 'POST', 'X-Relay-Path': relayPath, 'X-Relay-Body': 'json' },
    })))()
    expect((await send(path, form)).status).toBe(200)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ method: 'POST', url: `${CLOUDFLARE_API}${path}`, body: json })
    expect(calls[0]!.headers.get('content-type')).toBe('application/json')

    // Only calls the list allows as JSON, and only with the one part.
    expect((await send(`/accounts/${ACCOUNT}/workers/scripts/wilayah`, form)).status).toBe(403) // a script upload is multipart
    expect((await send(path, new FormData())).status).toBe(400)
    expect(calls).toHaveLength(1)
  })

  it('sends a large JSON body from the page through the upload route, and a small one as before', async () => {
    const sent: { url: string; headers: Headers; body: BodyInit | null | undefined }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      sent.push({ url, headers: new Headers(init.headers), body: init.body })
      return new Response(JSON.stringify({ success: true, result: { ok: 1 } }), { status: 200 })
    }) as typeof fetch
    const cf = relayClient('test-token-abcdefghijklmnop', fetcher)
    const big = { manifest: Object.fromEntries(Array.from({ length: 6_000 }, (_, i) => [`/f/${i}.json`, { hash: 'b'.repeat(32), size: i }])) }
    const path = `/accounts/${ACCOUNT}/workers/scripts/wilayah/assets-upload-session`
    expect((await cf({ method: 'POST', path, json: big })).result).toEqual({ ok: 1 })
    expect(sent[0]!.url).toBe('/api/relay/upload')
    expect(sent[0]!.headers.get('X-Relay-Body')).toBe('json')
    expect(sent[0]!.headers.get('X-Relay-Path')).toBe(path)
    expect(await ((sent[0]!.body as FormData).get('json') as Blob).text()).toBe(JSON.stringify(big))
    await cf({ method: 'POST', path, json: { manifest: {} } })
    expect(sent[1]!.url).toBe('/api/relay')
  })

  it('refuses a JSON call sent as an upload', async () => {
    const calls = upstream()
    const request = new Request(`${ORIGIN}/api/relay/upload`, {
      method: 'POST', body: new FormData(),
      headers: { Origin: ORIGIN, Cookie: session, Authorization: TOKEN, 'X-Relay-Method': 'POST', 'X-Relay-Path': `/accounts/${ACCOUNT}/r2/buckets` },
    })
    expect((await (await import('cloudflare:workers')).exports.default.fetch(request)).status).toBe(403)
    expect(calls).toHaveLength(0)
  })
})

describe('GET /api/probe', () => {
  it('reads /api/version of a workers.dev app', async () => {
    const calls = upstream({ usecase: 'resto', version: '1.0.0', commit: 'abc', migrations: ['0001_auth'] })
    const response = await call('/api/probe?host=resto.toko.workers.dev')
    expect(await response.json()).toEqual({ status: 200, version: { usecase: 'resto', version: '1.0.0', commit: 'abc', migrations: ['0001_auth'] } })
    expect(calls.map(request => request.url)).toEqual(['https://resto.toko.workers.dev/api/version'])
  })

  it.each([[true, 200, true], [false, 200, false], ['true', 200, null], [true, 302, null]] as const)(
    'reads only the public setup flag (%s, HTTP %s)', async (setup, status, expected) => {
      const calls = upstream({ setup, user: { id: 1 }, setupCode: true }, status)
      const response = await call('/api/probe?host=resto.toko.workers.dev&setup=1', { headers: { Authorization: TOKEN } })
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({ status, version: null, setup: expected })
      const auth = calls.find(request => request.url.endsWith('/api/auth/me'))
      expect(auth).toMatchObject({ url: 'https://resto.toko.workers.dev/api/auth/me', method: 'GET', redirect: 'manual' })
      expect(auth!.headers.has('cookie')).toBe(false)
      expect(auth!.headers.has('authorization')).toBe(false)
    },
  )

  it('refuses any other host', async () => {
    const calls = upstream()
    for (const host of ['example.com', 'a.b.c.workers.dev', 'toko.workers.dev', 'resto.toko.workers.dev/x', 'resto.toko.workers.dev@evil.example']) {
      expect((await call(`/api/probe?host=${encodeURIComponent(host)}&setup=1`)).status).toBe(400)
    }
    expect(calls).toHaveLength(0)
  })
})

describe('GET /api/installer/config', () => {
  it('answers the OAuth client ID, or null', async () => {
    expect(await (await call('/api/installer/config')).json()).toEqual({ oauthClientId: env.CF_OAUTH_CLIENT_ID || null })
  })
})
