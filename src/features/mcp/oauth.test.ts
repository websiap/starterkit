import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN, PASSWORD, STARTER_ACCOUNTS, accountSession, call, cookieOf, loginName, secretOf } from '../../../tests/helpers'
import type { McpListing } from './contract'
import { CLAUDE, BASE_URL, CHATGPT, authenticate, inMain, mcpWorld, saveMcp } from './testing'

// The OAuth flow through the real Worker, with real browser sessions: authorize, consent, code, tokens, refresh, revoke.

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const RESOURCE = `${BASE_URL}/mcp`
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

async function pkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  return { verifier, challenge }
}

// Each test uses its own client IP: the per-IP ceiling lives in the Durable Object and would otherwise be shared.
let nextIp = 0
const freshIp = () => `198.51.100.${(nextIp = nextIp % 250 + 1)}`

type Setup = Awaited<ReturnType<typeof setup>>
async function setup() {
  return { ...(await mcpWorld()), ip: freshIp() }
}

/** A valid authorization request; `overrides` replace a parameter, and `null` leaves it out. */
type Overrides = Record<string, string | null>
function query(challenge: string, overrides: Overrides = {}) {
  const params = new URLSearchParams({
    response_type: 'code', client_id: CLAUDE, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256',
    scope: 'mcp:read', resource: RESOURCE, state: 'state-123',
  })
  for (const [name, value] of Object.entries(overrides)) value === null ? params.delete(name) : params.set(name, value)
  return params
}

const authorize = (world: Setup, cookie: string, params: URLSearchParams) => call(`/oauth/authorize?${params}`, { cookie, ip: world.ip })

function formPost(path: string, fields: Record<string, string> | string, { cookie = '', ip, headers = {} }: { cookie?: string; ip?: string; headers?: Record<string, string> } = {}) {
  return exports.default.fetch(new Request(ORIGIN + path, {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, ...(ip ? { 'CF-Connecting-IP': ip } : {}), ...headers },
    body: typeof fields === 'string' ? fields : new URLSearchParams(fields),
  }))
}

const nonceOf = async (response: Response) => (await response.text()).match(/name="nonce" value="([^"]+)"/)?.[1] ?? ''
const rows = (table: string) => inMain(state => state.storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)
const location = (response: Response) => new URL(response.headers.get('location')!, ORIGIN)

type Tokens = { access_token: string; refresh_token: string; token_type: string; expires_in: number; scope: string }
const exchange = (world: Setup, fields: Record<string, string>) => formPost('/oauth/token', fields, { ip: world.ip })

/** Runs authorize and approve as `cookie`; resolves what the client would hold: the code, its verifier and the redirect. */
async function approve(world: Setup, cookie = world.alice, overrides: Overrides = {}) {
  const { verifier, challenge } = await pkce()
  const page = await authorize(world, cookie, query(challenge, overrides))
  expect(page.status, await page.clone().text()).toBe(200)
  const nonce = await nonceOf(page)
  const decision = await formPost('/oauth/authorize', { nonce, decision: 'approve' }, { cookie, ip: world.ip })
  expect(decision.status).toBe(303)
  const redirect = location(decision)
  return { verifier, challenge, nonce, redirect, code: redirect.searchParams.get('code') ?? '' }
}
const tokenFields = (flow: { code: string; verifier: string }, overrides: Record<string, string> = {}) => ({
  grant_type: 'authorization_code', code: flow.code, code_verifier: flow.verifier, redirect_uri: REDIRECT, client_id: CLAUDE, ...overrides,
})

describe('discovery', () => {
  it('serves both documents from the settings, with the flags clients look for', async () => {
    await mcpWorld()
    const resource = await call('/.well-known/oauth-protected-resource/mcp')
    expect(resource.status).toBe(200)
    expect(resource.headers.get('cache-control')).toBe('no-store')
    expect(await resource.json()).toEqual({ resource: RESOURCE, authorization_servers: [BASE_URL], scopes_supported: ['mcp:read', 'mcp:write'], bearer_methods_supported: ['header'] })

    // The request came to http://example.com, the configured URL is https://app.example.com: only the setting counts.
    const server = await (await call('/.well-known/oauth-authorization-server')).json<Record<string, unknown>>()
    expect(server).toMatchObject({
      issuer: BASE_URL, authorization_endpoint: `${BASE_URL}/oauth/authorize`, token_endpoint: `${BASE_URL}/oauth/token`, revocation_endpoint: `${BASE_URL}/oauth/revoke`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    })
  })

  it('follows the base URL setting, and answers 404 JSON while MCP is off', async () => {
    const world = await mcpWorld()
    await saveMcp(world.admin, { 'mcp.baseUrl': 'https://other.example.org' })
    expect(await (await call('/.well-known/oauth-authorization-server')).json()).toMatchObject({ issuer: 'https://other.example.org' })
    await saveMcp(world.admin, { 'mcp.enabled': false })
    for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/mcp']) {
      const response = await call(path)
      expect(response.status).toBe(404)
      expect(response.headers.get('content-type')).toContain('application/json')
    }
  })
})

describe('the authorization flow', () => {
  it('goes from consent to tokens, and the access token authenticates as the approving user', async () => {
    const world = await setup()
    const flow = await approve(world, world.alice, { scope: 'mcp:read mcp:write' })
    expect(flow.redirect.origin + flow.redirect.pathname).toBe(REDIRECT)
    expect(flow.redirect.searchParams.get('state')).toBe('state-123')
    expect(flow.redirect.searchParams.get('iss')).toBe(BASE_URL)
    expect(flow.code).toMatch(/^mcp_ac_[A-Za-z0-9_-]{43}$/)

    const response = await exchange(world, tokenFields(flow, { resource: RESOURCE }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const tokens = await response.json<Tokens>()
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 900, scope: 'mcp:read mcp:write' })
    expect(await authenticate(tokens.access_token)).toMatchObject({ ok: true, user: { id: world.aliceId, username: loginName('alice') }, scopes: ['mcp:read', 'mcp:write'] })
  })

  it('shows the consent only to a signed-in user, who is sent to log in and back otherwise', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    const params = query(challenge)
    const anonymous = await authorize(world, '', params)
    expect(anonymous.status).toBe(302)
    expect(location(anonymous).pathname).toBe('/login')
    expect(location(anonymous).searchParams.get('next')).toBe(`/oauth/authorize?${params}`)
    expect(await rows('mcp_consents')).toBe(0)

    const signedIn = await authorize(world, world.alice, params)
    const html = await signedIn.text()
    expect(signedIn.status).toBe(200)
    expect(signedIn.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(signedIn.headers.get('x-frame-options')).toBe('DENY')
    expect(html).toContain('Claude')
    expect(html).toContain('https://claude.ai')
    expect(html).toContain('alice')
    expect(html).toContain('Membaca profil akun Anda.')
    expect(html).not.toContain('class="write"')
    // A GET shows the request; it grants nothing.
    expect([await rows('mcp_consents'), await rows('mcp_codes'), await rows('mcp_grants')]).toEqual([1, 0, 0])
  })

  it('asks for read only when no scope is given', async () => {
    const world = await setup()
    const flow = await approve(world, world.alice, { scope: null })
    expect(await (await exchange(world, tokenFields(flow))).json()).toMatchObject({ scope: 'mcp:read' })
  })

  it.skipIf(!STARTER_ACCOUNTS)('sends a member who must change the password to /password, with no consent stored', async () => {
    const world = await setup()
    await call('/api/admin/users', { method: 'POST', cookie: world.admin, body: { username: 'temp', password: secretOf('member'), role: 'member' } })
    const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'temp', password: secretOf('member') } }))
    const { challenge } = await pkce()
    const response = await authorize(world, cookie, query(challenge))
    expect(response.status).toBe(302)
    expect(location(response).pathname).toBe('/password')
    expect(await rows('mcp_consents')).toBe(0)
  })

  it('denies with access_denied, state and issuer, stores no code, and spends the consent', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    const nonce = await nonceOf(await authorize(world, world.alice, query(challenge)))
    const denied = await formPost('/oauth/authorize', { nonce, decision: 'deny' }, { cookie: world.alice, ip: world.ip })
    expect(denied.status).toBe(303)
    expect(Object.fromEntries(location(denied).searchParams)).toMatchObject({ error: 'access_denied', state: 'state-123', iss: BASE_URL })
    expect(await rows('mcp_codes')).toBe(0)
    const again = await formPost('/oauth/authorize', { nonce, decision: 'approve' }, { cookie: world.alice, ip: world.ip })
    expect(again.status).toBe(400)
    expect(await rows('mcp_codes')).toBe(0)
  })
})

describe('request validation', () => {
  it('never redirects to an unregistered client or redirect: it shows an error page', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    const unregistered: Overrides[] = [
      { client_id: 'https://evil.example/client.json' },
      { client_id: CHATGPT }, // a real preset the admin has not enabled
      { redirect_uri: 'https://evil.example/callback' },
      { redirect_uri: `${REDIRECT}/` },
      { redirect_uri: `${REDIRECT}?x=1` },
      { client_id: '' },
    ]
    for (const overrides of unregistered) {
      const response = await authorize(world, world.alice, query(challenge, overrides))
      expect(response.status, JSON.stringify(overrides)).toBe(400)
      expect(response.headers.get('location')).toBeNull()
    }
    expect((await authorize(world, world.alice, query(challenge, { redirect_uri: null }))).status).toBe(400)
    const twice = new URLSearchParams(`${query(challenge)}&client_id=${encodeURIComponent(CHATGPT)}`)
    expect((await authorize(world, world.alice, twice)).status).toBe(400)
    expect(await rows('mcp_consents')).toBe(0)
  })

  it('returns other errors to the registered redirect, with state and issuer, and stores nothing', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    const cases: [Record<string, string>, string][] = [
      [{ response_type: 'token' }, 'unsupported_response_type'],
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge: 'short' }, 'invalid_request'],
      [{ scope: 'mcp:admin' }, 'invalid_scope'],
      [{ scope: 'mcp:read mcp:read' }, 'invalid_scope'],
      [{ scope: '' }, 'invalid_scope'],
      [{ resource: 'https://app.example.com/other' }, 'invalid_target'],
      [{ resource: `${BASE_URL}/mcp/` }, 'invalid_target'],
      [{ state: 'x'.repeat(513) }, 'invalid_request'],
    ]
    for (const [overrides, error] of cases) {
      const response = await authorize(world, world.alice, query(challenge, overrides))
      expect(response.status, JSON.stringify(overrides)).toBe(302)
      const target = location(response)
      expect(target.origin + target.pathname).toBe(REDIRECT)
      expect(target.searchParams.get('error'), JSON.stringify(overrides)).toBe(error)
      expect(target.searchParams.get('iss')).toBe(BASE_URL)
      if (overrides.state === undefined) expect(target.searchParams.get('state')).toBe('state-123')
    }
    expect(location(await authorize(world, world.alice, query(challenge, { code_challenge: null }))).searchParams.get('error')).toBe('invalid_request')
    expect(location(await authorize(world, world.alice, query(challenge, { resource: null }))).searchParams.get('error')).toBe('invalid_target')
    const twice = new URLSearchParams(`${query(challenge)}&scope=mcp:write`)
    expect(location(await authorize(world, world.alice, twice)).searchParams.get('error')).toBe('invalid_request')
    expect(await rows('mcp_consents')).toBe(0)
  })
})

describe('the consent decision', () => {
  it('belongs to the browser session and user it was made for, and to this site', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    const nonce = await nonceOf(await authorize(world, world.alice, query(challenge)))
    const post = (cookie: string, headers: Record<string, string> = {}, fields: Record<string, string> = { nonce, decision: 'approve' }) => formPost('/oauth/authorize', fields, { cookie, ip: world.ip, headers })

    const bob = await accountSession(world.admin, 'bob')
    expect((await post(bob)).status).toBe(400) // another user's session
    expect((await post('')).status).toBe(400) // no session
    expect((await post(world.alice, { Origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(world.alice, { Origin: '' })).status).toBe(403)
    expect((await post(world.alice, {}, { nonce: 'mcp_cn_' + 'A'.repeat(43), decision: 'approve' })).status).toBe(400) // a made-up nonce
    expect((await post(world.alice, {}, { nonce, decision: 'maybe' })).status).toBe(400)
    expect((await post(world.alice, { 'Content-Type': 'application/json' }, {})).status).toBe(400)
    expect(await rows('mcp_codes')).toBe(0)
    // None of that spent it: the owner can still decide.
    expect((await post(world.alice)).status).toBe(303)
    expect(await rows('mcp_codes')).toBe(1)
  })

  it('takes scope, client and redirect only from the stored request, whatever the form says', async () => {
    const world = await setup()
    const { verifier, challenge } = await pkce()
    const nonce = await nonceOf(await authorize(world, world.alice, query(challenge)))
    const decision = await formPost('/oauth/authorize', { nonce, decision: 'approve', scope: 'mcp:read mcp:write', redirect_uri: 'https://evil.example/cb', client_id: CHATGPT }, { cookie: world.alice, ip: world.ip })
    const redirect = location(decision)
    expect(redirect.origin + redirect.pathname).toBe(REDIRECT)
    const tokens = await (await exchange(world, tokenFields({ code: redirect.searchParams.get('code')!, verifier }))).json<Tokens>()
    expect(tokens.scope).toBe('mcp:read')
  })

  it('expires after ten minutes, when MCP is paused, when the client is no longer allowed, and when the user is gone', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    const start = async () => nonceOf(await authorize(world, world.alice, query(challenge)))
    const decide = async (nonce: string) => (await formPost('/oauth/authorize', { nonce, decision: 'approve' }, { cookie: world.alice, ip: world.ip })).status

    const expired = await start()
    await inMain(state => state.storage.sql.exec('UPDATE mcp_consents SET expires_at = 1'))
    expect(await decide(expired)).toBe(400)

    const paused = await start()
    await saveMcp(world.admin, { 'mcp.enabled': false })
    expect(await decide(paused)).toBe(404)
    await saveMcp(world.admin, { 'mcp.enabled': true })

    const removed = await start()
    await saveMcp(world.admin, { 'mcp.allowedClients': ['chatgpt'] })
    expect(await decide(removed)).toBe(400)
    await saveMcp(world.admin, { 'mcp.allowedClients': ['claude'] })

    // Deactivating goes through the starter's users API, which a project with its own accounts replaces.
    if (STARTER_ACCOUNTS) {
      const deactivated = await start()
      await call(`/api/admin/users/${world.aliceId}`, { method: 'PUT', cookie: world.admin, body: { active: false } })
      expect(await decide(deactivated)).toBe(400)
    }
    expect(await rows('mcp_codes')).toBe(0)
  })
})

describe('MCP for admins only', () => {
  it('refuses members at consent, call and refresh, pausing their grants, and lets admins on', async () => {
    const world = await setup()
    const tokens = await (await exchange(world, tokenFields(await approve(world)))).json<Tokens>()
    const refresh = () => exchange(world, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: CLAUDE })
    expect((await saveMcp(world.admin, { 'mcp.access': 'admin' })).status).toBe(200)

    expect(await authenticate(tokens.access_token)).toMatchObject({ ok: false })
    expect(await (await refresh()).json()).toMatchObject({ error: 'invalid_grant' })
    const { challenge } = await pkce()
    const refused = await authorize(world, world.alice, query(challenge))
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('hanya untuk administrator')
    expect(await rows('mcp_consents')).toBe(0)
    expect((await exchange(world, tokenFields(await approve(world, world.admin)))).status).toBe(200)

    // A pause, not a revoke: back to every user, the member's grant works again.
    await saveMcp(world.admin, { 'mcp.access': 'user' })
    expect(await authenticate(tokens.access_token)).toMatchObject({ ok: true, user: { id: world.aliceId } })
    expect((await refresh()).status).toBe(200)
  })

  it('refuses a consent a member opened before MCP became admin only', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    const nonce = await nonceOf(await authorize(world, world.alice, query(challenge)))
    await saveMcp(world.admin, { 'mcp.access': 'admin' })
    expect((await formPost('/oauth/authorize', { nonce, decision: 'approve' }, { cookie: world.alice, ip: world.ip })).status).toBe(400)
    expect(await rows('mcp_codes')).toBe(0)
  })
})

describe('the token endpoint', () => {
  it('spends a code once: a replay fails, and so does a wrong verifier, redirect or client, which also spend it', async () => {
    const world = await setup()
    await saveMcp(world.admin, { 'mcp.allowedClients': ['claude', 'chatgpt'] }) // so a code can be offered by the wrong client
    const flow = await approve(world)
    expect((await exchange(world, tokenFields(flow))).status).toBe(200)
    const replay = await exchange(world, tokenFields(flow))
    expect(replay.status).toBe(400)
    expect(await replay.json()).toMatchObject({ error: 'invalid_grant' })

    const other = await pkce()
    const wrong: Record<string, string>[] = [{ code_verifier: other.verifier }, { redirect_uri: 'https://claude.ai/other' }, { client_id: CHATGPT }, { resource: `${BASE_URL}/other` }]
    for (const overrides of wrong) {
      const next = await approve(world)
      const bad = await exchange(world, tokenFields(next, overrides))
      expect(bad.status, JSON.stringify(overrides)).toBe(400)
      expect((await exchange(world, tokenFields(next))).status, 'the failed attempt spent the code').toBe(400)
    }
    expect(await rows('mcp_grants')).toBe(1)
  })

  it('lets only one of two concurrent exchanges of a code win', async () => {
    const world = await setup()
    const flow = await approve(world)
    const results = await Promise.all([exchange(world, tokenFields(flow)), exchange(world, tokenFields(flow))])
    expect(results.map(response => response.status).sort()).toEqual([200, 400])
    expect(await rows('mcp_grants')).toBe(1)
  })

  it('refuses an expired code, a code made before the URL changed, and a client no longer allowed', async () => {
    const world = await setup()
    const expired = await approve(world)
    await inMain(state => state.storage.sql.exec('UPDATE mcp_codes SET expires_at = 1'))
    expect((await exchange(world, tokenFields(expired))).status).toBe(400)

    const moved = await approve(world)
    await saveMcp(world.admin, { 'mcp.baseUrl': 'https://moved.example.org' })
    expect((await exchange(world, tokenFields(moved))).status).toBe(400)
    await saveMcp(world.admin, { 'mcp.baseUrl': BASE_URL })

    const removed = await approve(world)
    await saveMcp(world.admin, { 'mcp.allowedClients': ['chatgpt'] })
    expect(await (await exchange(world, tokenFields(removed))).json()).toMatchObject({ error: 'invalid_client' })
    expect(await rows('mcp_grants')).toBe(0)
  })

  it('answers in OAuth’s own JSON shape for a malformed request, never HTML', async () => {
    const world = await setup()
    const post = (body: Record<string, string> | string, headers: Record<string, string> = {}) => formPost('/oauth/token', body, { ip: world.ip, headers })
    const cases: [Response, number, string][] = [
      [await post({}), 400, 'invalid_client'],
      [await post({ client_id: CLAUDE }), 400, 'unsupported_grant_type'],
      [await post({ client_id: CLAUDE, grant_type: 'password' }), 400, 'unsupported_grant_type'],
      [await post({ client_id: 'nope', grant_type: 'authorization_code' }), 400, 'invalid_client'],
      [await post({ client_id: CLAUDE, grant_type: 'authorization_code', code: 'mcp_ac_' + 'A'.repeat(43), redirect_uri: REDIRECT }), 400, 'invalid_request'],
      [await post({ client_id: CLAUDE, grant_type: 'authorization_code', code: 'junk', code_verifier: 'v'.repeat(43), redirect_uri: REDIRECT }), 400, 'invalid_grant'],
      [await post(`client_id=${encodeURIComponent(CLAUDE)}&grant_type=refresh_token&grant_type=refresh_token`), 400, 'invalid_request'],
      [await post({ client_id: CLAUDE, grant_type: 'refresh_token', refresh_token: 'mcp_rt_' + 'A'.repeat(43) }), 400, 'invalid_grant'],
      [await post(JSON.stringify({ grant_type: 'refresh_token' }), { 'Content-Type': 'application/json' }), 400, 'invalid_request'],
      [await post('x'.repeat(17 * 1024)), 413, 'invalid_request'],
    ]
    for (const [response, status, error] of cases) {
      expect(response.status, error).toBe(status)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toMatchObject({ error })
    }
    const get = await call('/oauth/token', { ip: world.ip })
    expect(get.status).toBe(405)
    expect(get.headers.get('allow')).toBe('POST, OPTIONS')
    expect(get.headers.get('content-type')).toContain('application/json')
  })

  it('answers 404 JSON and issues nothing while MCP is paused', async () => {
    const world = await setup()
    const flow = await approve(world)
    await saveMcp(world.admin, { 'mcp.enabled': false })
    const response = await exchange(world, tokenFields(flow))
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await rows('mcp_grants')).toBe(0)
    expect((await authorize(world, world.alice, query(flow.challenge))).status).toBe(404)
    await saveMcp(world.admin, { 'mcp.enabled': true })
    expect((await exchange(world, tokenFields(flow))).status).toBe(200) // the code was waiting; it is still valid
  })
})

describe('refresh', () => {
  it('rotates the refresh token, keeps the scopes, and ends the grant when a spent token returns', async () => {
    const world = await setup()
    const first = await (await exchange(world, tokenFields(await approve(world, world.alice, { scope: 'mcp:read mcp:write' })))).json<Tokens>()
    const refresh = (token: string) => exchange(world, { grant_type: 'refresh_token', refresh_token: token, client_id: CLAUDE })

    const second = await (await refresh(first.refresh_token)).json<Tokens>()
    expect(second.refresh_token).not.toBe(first.refresh_token)
    expect(second.scope).toBe('mcp:read mcp:write')
    expect(await authenticate(second.access_token)).toMatchObject({ ok: true })

    const replay = await refresh(first.refresh_token)
    expect(replay.status).toBe(400)
    expect(await replay.json()).toMatchObject({ error: 'invalid_grant' })
    expect(await authenticate(second.access_token)).toMatchObject({ ok: false, reason: 'invalid_token' })
    expect((await refresh(second.refresh_token)).status).toBe(400)
  })

  it('lets one of two concurrent refreshes win and ends the grant for the other’s replay', async () => {
    const world = await setup()
    const first = await (await exchange(world, tokenFields(await approve(world)))).json<Tokens>()
    const refresh = () => exchange(world, { grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: CLAUDE })
    const results = await Promise.all([refresh(), refresh()])
    expect(results.map(response => response.status).sort()).toEqual([200, 400])
    const winner = await results.find(response => response.status === 200)!.json<Tokens>()
    expect(await authenticate(winner.access_token)).toMatchObject({ ok: false })
  })

  it('refuses another client’s refresh token', async () => {
    const world = await setup()
    await saveMcp(world.admin, { 'mcp.allowedClients': ['claude', 'chatgpt'] })
    const tokens = await (await exchange(world, tokenFields(await approve(world)))).json<Tokens>()
    const wrong = await exchange(world, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: CHATGPT })
    expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' })
  })
})

describe('revocation', () => {
  const revoke = (world: Setup, token: string, clientId = CLAUDE) => formPost('/oauth/revoke', { token, client_id: clientId }, { ip: world.ip })

  it('ends the grant from either token, and answers 200 whatever it was given', async () => {
    const world = await setup()
    const first = await (await exchange(world, tokenFields(await approve(world)))).json<Tokens>()
    expect((await revoke(world, first.refresh_token)).status).toBe(200)
    expect(await authenticate(first.access_token)).toMatchObject({ ok: false })
    expect((await exchange(world, { grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: CLAUDE })).status).toBe(400)

    const second = await (await exchange(world, tokenFields(await approve(world)))).json<Tokens>()
    expect((await revoke(world, second.access_token)).status).toBe(200)
    expect(await authenticate(second.access_token)).toMatchObject({ ok: false })

    for (const token of ['mcp_rt_' + 'A'.repeat(43), 'junk', '']) expect((await revoke(world, token)).status).toBe(200)
  })

  it('does nothing for another client’s token, and is allowed while MCP is paused', async () => {
    const world = await setup()
    const tokens = await (await exchange(world, tokenFields(await approve(world)))).json<Tokens>()
    expect((await revoke(world, tokens.refresh_token, CHATGPT)).status).toBe(200)
    expect((await formPost('/oauth/revoke', { token: tokens.refresh_token }, { ip: world.ip })).status).toBe(200)
    expect(await authenticate(tokens.access_token)).toMatchObject({ ok: true })
    await saveMcp(world.admin, { 'mcp.enabled': false })
    expect((await revoke(world, tokens.refresh_token)).status).toBe(200)
    await saveMcp(world.admin, { 'mcp.enabled': true })
    expect(await authenticate(tokens.access_token)).toMatchObject({ ok: false })
  })

  it('admin “revoke all” also drops pending consents and codes', async () => {
    const world = await setup()
    const { challenge } = await pkce()
    await authorize(world, world.alice, query(challenge)) // a pending consent
    const waiting = await approve(world) // a pending code
    const live = await (await exchange(world, tokenFields(await approve(world)))).json<Tokens>()
    expect([await rows('mcp_consents'), await rows('mcp_codes')]).toEqual([1, 1])
    const response = await call('/api/admin/mcp/revoke-all', { method: 'POST', cookie: world.admin, body: {} })
    expect(response.status).toBe(200)
    expect([await rows('mcp_consents'), await rows('mcp_codes')]).toEqual([0, 0])
    expect((await exchange(world, tokenFields(waiting))).status).toBe(400)
    expect(await authenticate(live.access_token)).toMatchObject({ ok: false })
  })
})

describe('limits and CORS', () => {
  it('limits authorize, token and revoke requests per client IP, and not other IPs', async () => {
    const world = await setup()
    const hit = (ip: string) => formPost('/oauth/token', { client_id: CLAUDE, grant_type: 'password' }, { ip })
    const statuses = []
    for (let i = 0; i < 31; i++) statuses.push((await hit('203.0.113.77')).status)
    expect(statuses.slice(0, 30).every(status => status === 400)).toBe(true)
    expect(statuses[30]).toBe(429)
    const limited = await hit('203.0.113.77')
    expect(limited.headers.get('retry-after')).toMatch(/^\d+$/)
    expect(await limited.json()).toMatchObject({ error: 'temporarily_unavailable' })
    expect((await hit('203.0.113.78')).status).toBe(400)
    expect((await call(`/oauth/authorize?${query('x')}`, { ip: '203.0.113.77', cookie: world.alice })).status).toBe(429)
  })

  it('refuses a new consent beyond 200 waiting, without touching the ones that wait', async () => {
    const world = await setup()
    await inMain(state => {
      for (let i = 0; i < 200; i++) {
        state.storage.sql.exec(`INSERT INTO mcp_consents (nonce_hash, user_id, session_hash, client_id, redirect_uri, scopes, code_challenge, expires_at)
          VALUES (lower(hex(randomblob(32))), ?, lower(hex(randomblob(32))), ?, ?, 'mcp:read', substr(lower(hex(randomblob(22))), 1, 43), ?)`, world.aliceId, CLAUDE, REDIRECT, Date.now() + 600_000)
      }
    })
    const { challenge } = await pkce()
    const response = await authorize(world, world.alice, query(challenge))
    expect(response.status).toBe(503)
    expect(await rows('mcp_consents')).toBe(200)
  })

  it('adds CORS only for the origin of an allowed client’s redirect, never a wildcard, never credentials', async () => {
    const world = await setup()
    await saveMcp(world.admin, { 'mcp.baseUrl': 'http://127.0.0.1:8787', 'mcp.allowedClients': ['inspector'] })
    const origin = 'http://127.0.0.1:6274'
    for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/mcp']) {
      const allowed = await call(path, { headers: { Origin: origin } })
      expect(allowed.headers.get('access-control-allow-origin')).toBe(origin)
      expect(allowed.headers.get('access-control-allow-credentials')).toBeNull()
      expect(allowed.headers.get('vary')).toContain('Origin')
      for (const stranger of ['https://evil.example', 'http://127.0.0.1:9999']) {
        expect((await call(path, { headers: { Origin: stranger } })).headers.get('access-control-allow-origin')).toBeNull()
      }
    }
    const preflight = await exports.default.fetch(new Request(`${ORIGIN}/oauth/token`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } }))
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin)
    expect(preflight.headers.get('access-control-allow-methods')).toBe('GET, POST, OPTIONS')
    const rejected = await exports.default.fetch(new Request(`${ORIGIN}/oauth/token`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }))
    expect(rejected.headers.get('access-control-allow-origin')).toBeNull()
    const token = await formPost('/oauth/token', { client_id: 'mcp-inspector-dev', grant_type: 'x' }, { headers: { Origin: ORIGIN } })
    expect(token.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('a client that registers itself (Gemini)', () => {
  const GEMINI = 'gemini'
  const RELAY = 'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-abc123'
  const register = (world: Setup, body: unknown) => call('/oauth/register', { method: 'POST', body, ip: world.ip })

  async function enable(world: Setup) {
    await saveMcp(world.admin, { 'mcp.allowedClients': ['claude', 'gemini'] })
  }

  it('is not offered, and answers 404 JSON, until an admin allows Gemini', async () => {
    const world = await setup()
    const server = await (await call('/.well-known/oauth-authorization-server')).json<Record<string, unknown>>()
    expect(server).not.toHaveProperty('registration_endpoint')
    const refused = await register(world, { redirect_uris: [RELAY] })
    expect(refused.status).toBe(404)
    expect(refused.headers.get('content-type')).toContain('application/json')
    await enable(world)
    expect(await (await call('/.well-known/oauth-authorization-server')).json()).toMatchObject({ registration_endpoint: `${BASE_URL}/oauth/register` })
    await saveMcp(world.admin, { 'mcp.enabled': false })
    expect((await register(world, { redirect_uris: [RELAY] })).status).toBe(404)
  })

  it('answers the fixed client ID and stores nothing, whatever name and auth method the client sends', async () => {
    const world = await setup()
    await enable(world)
    const uris = [RELAY, 'https://oauth-redirect.googleusercontent.com/a/abc', 'https://oauth-redirect-sandbox.googleusercontent.com/r/abc', 'https://oauth-redirect-test.googleusercontent.com/a/abc']
    const response = await register(world, { redirect_uris: uris, client_name: 'Claude <b>admin</b>', token_endpoint_auth_method: 'client_secret_basic' })
    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      client_id: GEMINI, client_name: 'Gemini', redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    })
    for (const table of ['mcp_consents', 'mcp_codes', 'mcp_grants']) expect(await rows(table)).toBe(0)
  })

  it.each([
    ['no redirect_uris', {}],
    ['an empty list', { redirect_uris: [] }],
    ['a list that is not strings', { redirect_uris: [1] }],
    ['seven URIs', { redirect_uris: Array.from({ length: 7 }, (_, i) => `https://oauth-redirect.googleusercontent.com/r/id${i}`) }],
    ['another host', { redirect_uris: ['https://evil.example/r/abc'] }],
    ['a look-alike host', { redirect_uris: ['https://oauth-redirect.googleusercontent.com.evil.test/r/abc'] }],
    ['plain HTTP', { redirect_uris: ['http://oauth-redirect.googleusercontent.com/r/abc'] }],
    ['a query string', { redirect_uris: ['https://oauth-redirect.googleusercontent.com/r/abc?x=1'] }],
    ['no path id', { redirect_uris: ['https://oauth-redirect.googleusercontent.com/r/'] }],
    ['another client’s redirect', { redirect_uris: [REDIRECT] }],
    ['one good URI and one bad', { redirect_uris: [RELAY, 'https://evil.example/cb'] }],
  ])('refuses %s', async (_, body) => {
    const world = await setup()
    await enable(world)
    const response = await register(world, body)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_redirect_uri' })
  })

  it('answers OAuth’s JSON shape for a body that is not JSON, or too large', async () => {
    const world = await setup()
    await enable(world)
    const wrong = await formPost('/oauth/register', { redirect_uris: RELAY }, { ip: world.ip })
    expect(wrong.status).toBe(400)
    expect(await wrong.json()).toMatchObject({ error: 'invalid_client_metadata' })
    const big = await call('/oauth/register', { method: 'POST', body: { redirect_uris: [RELAY], pad: 'x'.repeat(20_000) }, ip: world.ip })
    expect(big.status).toBe(413)
    expect(await big.json()).toMatchObject({ error: 'invalid_request' })
    const garbage = await exports.default.fetch(new Request(ORIGIN + '/oauth/register', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': world.ip }, body: '{' }))
    expect(garbage.status).toBe(400)
  })

  it('shares the per-IP ceiling', async () => {
    const world = await setup()
    await enable(world)
    const statuses = []
    for (let i = 0; i < 31; i++) statuses.push((await register(world, { redirect_uris: [RELAY] })).status)
    expect(statuses.slice(0, 30).every(status => status === 201)).toBe(true)
    expect(statuses[30]).toBe(429)
  })

  it('goes from registration through consent to tokens, and takes the redirect only from the preset’s patterns', async () => {
    const world = await setup()
    await enable(world)
    const { verifier, challenge } = await pkce()
    const params = (redirect: string) => query(challenge, { client_id: GEMINI, redirect_uri: redirect })

    // A redirect outside the patterns never reaches the consent, even for a client that did register.
    expect((await authorize(world, world.alice, params('https://evil.example/r/abc'))).status).toBe(400)
    expect((await authorize(world, world.alice, params(`${RELAY}?x=1`))).status).toBe(400)
    // Claude's redirect does not work for Gemini, and the other way round.
    expect((await authorize(world, world.alice, params(REDIRECT))).status).toBe(400)
    expect((await authorize(world, world.alice, query(challenge, { redirect_uri: RELAY }))).status).toBe(400)

    const page = await authorize(world, world.alice, params(RELAY))
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('Gemini')
    expect(html).toContain('oauth-redirect.googleusercontent.com')
    const nonce = html.match(/name="nonce" value="([^"]+)"/)?.[1] ?? ''
    const decision = await formPost('/oauth/authorize', { nonce, decision: 'approve' }, { cookie: world.alice, ip: world.ip })
    expect(decision.status).toBe(303)
    const redirect = location(decision)
    expect(redirect.origin + redirect.pathname).toBe(RELAY)
    expect(redirect.searchParams.get('iss')).toBe(BASE_URL)

    const fields = { grant_type: 'authorization_code', code: redirect.searchParams.get('code') ?? '', code_verifier: verifier, redirect_uri: RELAY, client_id: GEMINI }
    // The code is bound to the redirect it was issued for.
    const wrong = await exchange(world, { ...fields, redirect_uri: 'https://oauth-redirect.googleusercontent.com/r/other' })
    expect(wrong.status).toBe(400)
  })

  it('exchanges the code for tokens that authenticate as the approving user', async () => {
    const world = await setup()
    await enable(world)
    const { verifier, challenge } = await pkce()
    const page = await authorize(world, world.alice, query(challenge, { client_id: GEMINI, redirect_uri: RELAY, scope: 'mcp:read mcp:write' }))
    const nonce = await nonceOf(page)
    const redirect = location(await formPost('/oauth/authorize', { nonce, decision: 'approve' }, { cookie: world.alice, ip: world.ip }))
    const response = await exchange(world, { grant_type: 'authorization_code', code: redirect.searchParams.get('code') ?? '', code_verifier: verifier, redirect_uri: RELAY, client_id: GEMINI })
    expect(response.status).toBe(200)
    const tokens = await response.json<Tokens>()
    expect(await authenticate(tokens.access_token)).toMatchObject({ ok: true, user: { id: world.aliceId }, scopes: ['mcp:read', 'mcp:write'] })
  })

  it('stops working when the admin takes Gemini off the list', async () => {
    const world = await setup()
    await enable(world)
    const { challenge } = await pkce()
    await saveMcp(world.admin, { 'mcp.allowedClients': ['claude'] })
    expect((await authorize(world, world.alice, query(challenge, { client_id: GEMINI, redirect_uri: RELAY }))).status).toBe(400)
  })
})
describe('coding-agent native OAuth registration', () => {
  const register = (world: Setup, redirect: string, extra: Record<string, unknown> = {}) =>
    call('/oauth/register', { method: 'POST', body: { redirect_uris: [redirect], ...extra }, ip: world.ip })

  async function enable(world: Setup) {
    await saveMcp(world.admin, { 'mcp.allowedClients': ['claude', 'coding-agent'] })
  }

  const connected = async (world: Setup) => (await (await call('/api/mcp/connections', { cookie: world.alice })).json<McpListing>()).connections.map(item => item.client)

  it('deduplicates ephemeral loopback registrations and completes a PKCE grant', async () => {
    const world = await setup()
    await enable(world)
    const uri = 'http://localhost:49152/callback'
    const response = await register(world, uri, { client_name: 'Claude Code', token_endpoint_auth_method: 'none' })
    expect(response.status).toBe(201)
    const registration = await response.json<{ client_id: string; client_name: string }>()
    expect(registration.client_id).toMatch(/^mcp_native_[A-Za-z0-9_-]{43}$/)
    expect(registration.client_name).toBe('Coding agent')
    expect(await (await register(world, 'http://localhost:63821/callback')).json()).toMatchObject({ client_id: registration.client_id })

    const { verifier, challenge } = await pkce()
    const callback = 'http://localhost:49152/callback'
    const page = await authorize(world, world.alice, query(challenge, { client_id: registration.client_id, redirect_uri: callback }))
    expect(page.status, await page.clone().text()).toBe(200)
    expect(await page.clone().text()).toContain('Coding agent')
    expect(await page.clone().text()).not.toContain('Claude Code') // the name it gave itself
    const decision = await formPost('/oauth/authorize', { nonce: await nonceOf(page), decision: 'approve' }, { cookie: world.alice, ip: world.ip })
    expect(decision.status).toBe(303)
    const redirect = location(decision)
    const code = redirect.searchParams.get('code') ?? ''
    const responseToken = await exchange(world, { ...tokenFields({ code, verifier }, { client_id: registration.client_id, redirect_uri: callback }) })
    expect(responseToken.status).toBe(200)
    const tokens = await responseToken.json<Tokens>()
    expect(await authenticate(tokens.access_token)).toMatchObject({ ok: true, user: { id: world.aliceId }, scopes: ['mcp:read'] })
    const renewed = await exchange(world, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: registration.client_id })
    expect(renewed.status).toBe(200)
    expect(await authenticate((await renewed.json<Tokens>()).access_token)).toMatchObject({ ok: true, user: { id: world.aliceId } })
    expect(await connected(world)).toEqual(['Coding agent'])
  })

  it.each([
    ['Claude Code', 'https://claude.ai/oauth/claude-code-client-metadata'],
    ['Codex', 'https://chatgpt.com/oauth/codex/client.json'],
  ])('accepts the pinned client of %s only when enabled, and names it', async (name, client_id) => {
    const world = await setup()
    const { challenge } = await pkce()
    const redirect_uri = 'http://127.0.0.1:55023/callback'
    expect((await authorize(world, world.alice, query(challenge, { client_id, redirect_uri }))).status).toBe(400)
    await enable(world)
    expect(await (await authorize(world, world.alice, query(challenge, { client_id, redirect_uri }))).text()).toContain(`Izinkan ${name} memakai`)
    const flow = await approve(world, world.alice, { client_id, redirect_uri })
    const token = await exchange(world, tokenFields(flow, { client_id, redirect_uri }))
    expect(token.status).toBe(200)
    expect(await connected(world)).toEqual([name])
    expect(await authenticate((await token.json<Tokens>()).access_token)).toMatchObject({ ok: true, user: { id: world.aliceId } })
    for (const uri of ['http://localhost:1255/oauth/callback', 'http://[::1]:3456/callback', 'https://vscode.dev/redirect']) {
      expect((await authorize(world, world.alice, query(challenge, { client_id, redirect_uri: uri }))).status).toBe(400)
    }
  })

  it('keeps registered hosts and paths exact, and binds the code to the actual ephemeral port', async () => {
    const world = await setup()
    await enable(world)
    const redirect_uri = 'http://127.0.0.1:54321/oauth/callback'
    const { client_id } = await (await register(world, redirect_uri)).json<{ client_id: string }>()
    const { challenge } = await pkce()
    for (const uri of ['http://localhost:54321/oauth/callback', 'http://127.0.0.1:54321/callback', 'https://vscode.dev/redirect']) {
      const response = await authorize(world, world.alice, query(challenge, { client_id, redirect_uri: uri }))
      expect(response.status).toBe(400)
      expect(response.headers.get('location')).toBeNull()
    }
    const actual = 'http://127.0.0.1:62341/oauth/callback'
    const flow = await approve(world, world.alice, { client_id, redirect_uri: actual })
    expect((await exchange(world, tokenFields(flow, { client_id, redirect_uri }))).status).toBe(400)
    const next = await approve(world, world.alice, { client_id, redirect_uri: actual })
    expect((await exchange(world, tokenFields(next, { client_id, redirect_uri: actual }))).status).toBe(200)
    await inMain(state => state.storage.sql.exec('UPDATE mcp_native_clients SET expires_at = 0 WHERE client_id = ?', client_id))
    expect((await authorize(world, world.alice, query(challenge, { client_id, redirect_uri: actual }))).status).toBe(400)
  })

  it('limits the registration table, deduplicates existing clients and reclaims expired registrations', async () => {
    const world = await setup()
    await enable(world)
    const uri = 'http://localhost:12345/callback'
    expect((await register(world, uri)).status).toBe(201)
    await inMain(state => {
      for (let i = 0; i < 999; i++) state.storage.sql.exec('INSERT INTO mcp_native_clients VALUES (?, ?, ?)', `test-${i}`, '[]', Date.now() + 60_000)
    })
    expect((await register(world, 'http://localhost:12346/callback')).status).toBe(201)
    expect((await register(world, 'http://localhost:12345/other')).status).toBe(429)
    await inMain(state => state.storage.sql.exec('UPDATE mcp_native_clients SET expires_at = 0 WHERE client_id = ?', 'test-0'))
    expect((await register(world, 'http://localhost:12345/other')).status).toBe(201)
  })

  it.each([
    'http://127.1/callback',
    'http://0x7f000001/callback',
    'http://localhost:0/callback',
    'http://user@localhost/callback',
    'http://localhost/callback?',
    'http://localhost\\@evil.test/callback',
    'http://localhost/foo/../callback',
    'https://evil.test/callback',
  ])('rejects unapproved native redirect %s', async (uri) => {
    const world = await setup()
    await enable(world)
    const response = await register(world, uri)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_redirect_uri' })
    expect(await rows('mcp_native_clients')).toBe(0)
  })

  it('refuses unsupported OAuth authentication methods and never redirects an unregistered callback', async () => {
    const world = await setup()
    await enable(world)
    expect((await register(world, 'http://localhost:34567/callback', { token_endpoint_auth_method: 'client_secret_basic' })).status).toBe(400)
    const { challenge } = await pkce()
    const result = await authorize(world, world.alice, query(challenge, { client_id: `mcp_native_${'A'.repeat(43)}`, redirect_uri: 'http://localhost:34567/callback' }))
    expect(result.status).toBe(400)
  })
})
