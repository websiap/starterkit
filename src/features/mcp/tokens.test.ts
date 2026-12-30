import { describe, expect, it } from 'vitest'
import { accountSession, call, loginName } from '../../../tests/helpers'
import { MAX_TOKEN_NAME, type McpListing } from './contract'
import plugin from './plugin'
import { ACCESS_TTL, GRANT_LIFETIME, MAX_GRANTS_PER_USER, MAX_SPENT_REFRESH, REFRESH_IDLE, authenticate as authenticateAt, issueGrant, prune, refreshGrant } from './server'
import { newToken, sha256Hex, tokenHash } from './tokens'
import { CHATGPT, CLAUDE, authenticate, inMain, issue, latestUserId, mcpWorld, saveMcp } from './testing'

const DAY = 86_400_000
const refresh = (token: string, clientId = CLAUDE, now = Date.now()) => inMain(state => refreshGrant(state.storage, token, clientId, now))
const grantRow = (id: number) => inMain(state => state.storage.sql.exec<{ revoked_at: number | null; idle_expires_at: number; expires_at: number }>('SELECT revoked_at, idle_expires_at, expires_at FROM mcp_grants WHERE id = ?', id).toArray()[0])

describe('tokens', () => {
  it('are 256 random bits with a kind prefix, and only well-formed ones are ever hashed', async () => {
    const a = newToken('at')
    expect(a).toMatch(/^mcp_at_[A-Za-z0-9_-]{43}$/)
    expect(newToken('rt')).toMatch(/^mcp_rt_[A-Za-z0-9_-]{43}$/)
    expect(newToken('at')).not.toBe(a)
    expect(await tokenHash(a, 'at')).toBe(await sha256Hex(a))
    for (const bad of [a, null, undefined, 42, '', `${a}x`, `${a.slice(0, -1)}!`, 'x'.repeat(5_000)]) expect(await tokenHash(bad, 'rt')).toBeNull()
  })
})

describe('a grant', () => {
  it('stores only hashes and answers with the live account, scopes and grant', async () => {
    const { aliceId } = await mcpWorld()
    const issued = await issue(aliceId, ['mcp:read', 'mcp:write'])
    const stored = await inMain(state => ['mcp_grants', 'mcp_access_tokens', 'mcp_refresh_tokens']
      .map(table => JSON.stringify([...state.storage.sql.exec(`SELECT * FROM ${table}`).raw()])).join(''))
    expect(stored).not.toContain(issued.accessToken)
    expect(stored).not.toContain(issued.refreshToken)
    expect(stored).toContain(await sha256Hex(issued.accessToken))
    const result = await authenticate(issued.accessToken)
    expect(result).toMatchObject({ ok: true, grantId: issued.grantId, scopes: ['mcp:read', 'mcp:write'], user: { id: aliceId, username: loginName('alice'), role: 'member', must_change_password: false, active: true } })
    expect(JSON.stringify(result)).not.toMatch(/password_hash|pbkdf2/)
  })

  it('shows the same account fields as the browser session does', async () => {
    const { alice, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    const browser = await (await call('/api/auth/me', { cookie: alice })).json<{ user: unknown }>()
    expect(await authenticate(issued.accessToken)).toMatchObject({ ok: true, user: browser.user })
  })

  it('is refused for a client that is not allowed, a missing scope, or a paused MCP', async () => {
    const { admin, aliceId } = await mcpWorld()
    const attempt = (clientId: string, scopes: ('mcp:read' | 'mcp:write')[]) => inMain(state => issueGrant(state.storage, { userId: aliceId, clientId, scopes }))
    expect(await attempt(CHATGPT, ['mcp:read'])).toEqual({ error: 'unavailable' })
    expect(await attempt(CLAUDE, [])).toEqual({ error: 'unavailable' })
    expect(await attempt('https://evil.example/client.json', ['mcp:read'])).toEqual({ error: 'unavailable' })
    await saveMcp(admin, { 'mcp.enabled': false })
    expect(await attempt(CLAUDE, ['mcp:read'])).toEqual({ error: 'unavailable' })
  })

  it('stops working when its access token expires', async () => {
    const { aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    const at = (now: number) => inMain(state => authenticateAt(state.storage.sql, state, issued.accessToken, now))
    expect((await at(Date.now() + ACCESS_TTL - 5_000)).ok).toBe(true)
    expect(await at(Date.now() + ACCESS_TTL + 5_000)).toMatchObject({ ok: false, reason: 'invalid_token' })
  })

  it('rejects a refresh token, a made-up token and a token of another shape as access tokens', async () => {
    const { aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    for (const token of [issued.refreshToken, newToken('at'), 'not a token', '']) expect(await authenticate(token)).toMatchObject({ ok: false, reason: 'invalid_token' })
  })

  it('is capped per user, and revoking one makes room', async () => {
    const { adminId, alice, aliceId } = await mcpWorld()
    for (let i = 0; i < MAX_GRANTS_PER_USER; i++) await issue(aliceId)
    expect(await inMain(state => issueGrant(state.storage, { userId: aliceId, clientId: CLAUDE, scopes: ['mcp:read'] }))).toEqual({ error: 'too_many_grants' })
    await issue(adminId)
    const { connections } = await (await call('/api/mcp/connections', { cookie: alice })).json<{ connections: { id: number }[] }>()
    expect(connections).toHaveLength(MAX_GRANTS_PER_USER)
    expect((await call(`/api/mcp/connections/${connections[0]!.id}`, { method: 'DELETE', cookie: alice })).status).toBe(200)
    await issue(aliceId)
  })

  it('removes expired grants and their tokens, and long-revoked ones, in bounded batches', async () => {
    const { aliceId } = await mcpWorld()
    const old = await issue(aliceId)
    const revoked = await issue(aliceId)
    await inMain(state => state.storage.sql.exec('UPDATE mcp_grants SET revoked_at = ? WHERE id = ?', Date.now(), revoked.grantId))
    const later = Date.now() + GRANT_LIFETIME + DAY
    await inMain(state => issueGrant(state.storage, { userId: aliceId, clientId: CLAUDE, scopes: ['mcp:read'] }, later))
    const ids = await inMain(state => state.storage.sql.exec<{ id: number }>('SELECT id FROM mcp_grants').toArray().map(row => row.id))
    expect(ids).not.toContain(old.grantId)
    expect(ids).not.toContain(revoked.grantId)
    expect(await inMain(state => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM mcp_access_tokens WHERE grant_id IN (?, ?)', old.grantId, revoked.grantId).one().n)).toBe(0)
  })
})

describe('refresh rotation', () => {
  it('spends the old token, issues a new pair, and moves the idle expiry forward', async () => {
    const { aliceId } = await mcpWorld()
    const first = await issue(aliceId)
    const later = Date.now() + 3 * DAY
    const second = await refresh(first.refreshToken, CLAUDE, later)
    if ('error' in second) throw new Error(second.error)
    expect(second.grantId).toBe(first.grantId)
    expect(second.refreshToken).not.toBe(first.refreshToken)
    expect((await grantRow(first.grantId))!.idle_expires_at).toBe(later + REFRESH_IDLE)
    expect(await inMain(state => authenticateAt(state.storage.sql, state, second.accessToken, later + 1_000))).toMatchObject({ ok: true })
  })

  it('ends the grant when a spent token is presented again', async () => {
    const { aliceId } = await mcpWorld()
    const first = await issue(aliceId)
    const second = await refresh(first.refreshToken)
    if ('error' in second) throw new Error(second.error)
    expect(await refresh(first.refreshToken)).toEqual({ error: 'invalid_grant' })
    expect((await grantRow(first.grantId))!.revoked_at).not.toBeNull()
    expect(await authenticate(second.accessToken)).toMatchObject({ ok: false })
    expect(await refresh(second.refreshToken)).toEqual({ error: 'invalid_grant' })
  })

  it('has one winner among concurrent refreshes, and the loser ends the grant', async () => {
    const { aliceId } = await mcpWorld()
    const first = await issue(aliceId)
    const results = await inMain(state => Promise.all([refreshGrant(state.storage, first.refreshToken, CLAUDE), refreshGrant(state.storage, first.refreshToken, CLAUDE)]))
    expect(results.filter(result => 'accessToken' in result)).toHaveLength(1)
    expect(results.filter(result => 'error' in result)).toEqual([{ error: 'invalid_grant' }])
    expect((await grantRow(first.grantId))!.revoked_at).not.toBeNull()
  })

  it('never extends a grant past its absolute lifetime, and fails once idle too long', async () => {
    const { aliceId } = await mcpWorld()
    let token = (await issue(aliceId)).refreshToken
    const start = Date.now()
    let grantId = 0
    for (let day = 6; day <= 24; day += 6) {
      const next = await refresh(token, CLAUDE, start + day * DAY)
      if ('error' in next) throw new Error(`refresh at day ${day}: ${next.error}`)
      token = next.refreshToken
      grantId = next.grantId
      const row = (await grantRow(grantId))!
      expect(row.idle_expires_at).toBeLessThanOrEqual(row.expires_at)
    }
    expect((await grantRow(grantId))!.idle_expires_at).toBeLessThanOrEqual(start + GRANT_LIFETIME + 1_000)
    expect(await refresh(token, CLAUDE, start + GRANT_LIFETIME + DAY)).toEqual({ error: 'invalid_grant' })
    const idle = await issue(aliceId)
    expect(await refresh(idle.refreshToken, CLAUDE, Date.now() + REFRESH_IDLE + DAY)).toEqual({ error: 'invalid_grant' })
  })

  it('refuses another client and ends the grant', async () => {
    const { admin, aliceId } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['claude', 'chatgpt'] })
    const issued = await issue(aliceId)
    expect(await refresh(issued.refreshToken, CHATGPT)).toEqual({ error: 'invalid_grant' })
    expect((await grantRow(issued.grantId))!.revoked_at).not.toBeNull()
  })

  it('refuses while MCP is paused without ending the grant, and resumes when enabled again', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    await saveMcp(admin, { 'mcp.enabled': false })
    expect(await refresh(issued.refreshToken)).toEqual({ error: 'invalid_grant' })
    expect((await grantRow(issued.grantId))!.revoked_at).toBeNull()
    await saveMcp(admin, { 'mcp.enabled': true })
    expect(await refresh(issued.refreshToken)).toMatchObject({ grantId: issued.grantId })
  })

  it('ends a grant that reached the spent-token cap, so the client reconnects', async () => {
    const { aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    await inMain(async state => {
      const sql = state.storage.sql
      for (let i = 0; i < MAX_SPENT_REFRESH; i++) sql.exec('INSERT INTO mcp_refresh_tokens (token_hash, grant_id, consumed_at, expires_at) VALUES (?, ?, 1, 1)', i.toString(16).padStart(64, '0'), issued.grantId)
    })
    expect(await refresh(issued.refreshToken)).toEqual({ error: 'invalid_grant' })
    expect((await grantRow(issued.grantId))!.revoked_at).not.toBeNull()
  })
})

describe('connections', () => {
  it('lists only the signed-in user’s own, and another user cannot revoke them', async () => {
    const { admin, alice, aliceId } = await mcpWorld()
    const bob = await accountSession(admin, 'bob')
    const bobId = await latestUserId()
    const a = await issue(aliceId)
    const b = await issue(bobId, ['mcp:read', 'mcp:write'])
    const listed = async (cookie: string) => (await (await call('/api/mcp/connections', { cookie })).json<{ connections: { id: number; client: string; scopes: string[] }[] }>()).connections
    expect((await listed(alice)).map(item => item.id)).toEqual([a.grantId])
    expect((await listed(bob)).map(item => item.id)).toEqual([b.grantId])
    expect((await listed(alice))[0]).toMatchObject({ client: expect.stringContaining('Claude'), scopes: ['mcp:read'] })
    expect((await call(`/api/mcp/connections/${a.grantId}`, { method: 'DELETE', cookie: bob })).status).toBe(404)
    expect(await authenticate(a.accessToken)).toMatchObject({ ok: true })
    expect((await call('/api/mcp/connections/abc', { method: 'DELETE', cookie: alice })).status).toBe(400)
    expect((await call('/api/mcp/connections')).status).toBe(401)
  })

  it('stops a token at once when its owner revokes the connection, and keeps working while MCP is paused', async () => {
    const { admin, alice, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    await saveMcp(admin, { 'mcp.enabled': false })
    expect((await call('/api/mcp/connections', { cookie: alice })).status).toBe(200)
    expect((await call(`/api/mcp/connections/${issued.grantId}`, { method: 'DELETE', cookie: alice })).status).toBe(200)
    await saveMcp(admin, { 'mcp.enabled': true })
    expect(await authenticate(issued.accessToken)).toMatchObject({ ok: false, reason: 'invalid_token' })
    expect((await call(`/api/mcp/connections/${issued.grantId}`, { method: 'DELETE', cookie: alice })).status).toBe(404)
  })

  it('requires the same origin for a revoke, like every browser write', async () => {
    const { alice, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    const response = await call(`/api/mcp/connections/${issued.grantId}`, { method: 'DELETE', cookie: alice, headers: { Origin: 'https://evil.example' } })
    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(await authenticate(issued.accessToken)).toMatchObject({ ok: true })
  })
})

describe('manual coding-agent credentials', () => {
  const endpoint = '/api/mcp/connections'
  const create = (cookie: string, scope: unknown = 'mcp:read', more: object = {}) => call(endpoint, { method: 'POST', cookie, body: { scope, ...more } })
  const listed = async (cookie: string) => (await call(endpoint, { cookie })).json<McpListing>()

  it('lives as long as chosen, from a fixed list: a year only for a token that cannot write', async () => {
    const { admin, alice } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['coding-agent'] })
    for (const [scope, days] of [['mcp:read', 7], ['mcp:read', 90], ['mcp:read', 365], ['mcp:read mcp:write', 90]] as const) {
      const response = await create(alice, scope, { days })
      expect(response.status, `${scope} ${days}`).toBe(201)
      const { token, expires_at } = await response.json<{ token: string; expires_at: string }>()
      const expiry = Date.parse(expires_at)
      expect(Math.abs(expiry - Date.now() - days * DAY), `${scope} ${days}`).toBeLessThan(10_000)
      // Neither the idle end, the access token's own end, nor the pruning of a later write cuts it short.
      await inMain(state => prune(state.storage.sql, expiry - 1))
      expect(await inMain(state => authenticateAt(state.storage.sql, state, token, expiry - 1)), `${scope} ${days}`).toMatchObject({ ok: true })
      expect(await inMain(state => authenticateAt(state.storage.sql, state, token, expiry)), `${scope} ${days}`).toMatchObject({ ok: false })
      for (const { id } of (await listed(alice)).connections) await call(`${endpoint}/${id}`, { method: 'DELETE', cookie: alice })
    }
    for (const days of [0, -7, 1, 31, 366, 7.5, '30', null, [30]]) expect((await create(alice, 'mcp:read', { days })).status, JSON.stringify(days)).toBe(400)
    expect((await create(alice, 'mcp:read mcp:write', { days: 365 })).status).toBe(400)
    expect((await listed(alice)).connections).toEqual([])
  })

  it('carries the name its user gave, and a general one without', async () => {
    const { admin, alice } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['coding-agent'] })
    const longest = 'é'.repeat(MAX_TOKEN_NAME)
    for (const name of ['  Laptop kantor ', '', '   ', undefined, longest]) expect((await create(alice, 'mcp:read', { name })).status, JSON.stringify(name)).toBe(201)
    for (const name of [`${longest}x`, 'a\nb', 42, null, ['x']]) expect((await create(alice, 'mcp:read', { name })).status, JSON.stringify(name)).toBe(400)
    expect((await listed(alice)).connections.map(item => item.client)).toEqual([longest, 'Token akses', 'Token akses', 'Token akses', 'Laptop kantor'])
  })

  it('keeps working when it was made before tokens had names', async () => {
    const { admin, alice } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['coding-agent'] })
    const { token } = await (await create(alice)).json<{ token: string }>()
    const migration = plugin.migrations!.find(item => item.name === 'mcp_0004_token_names')!
    await inMain(state => {
      state.storage.sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      state.storage.sql.exec(migration.sql!)
    })
    expect(await authenticate(token)).toMatchObject({ ok: true })
    expect((await listed(alice)).connections).toMatchObject([{ client: 'Token akses', manual: true }])
  })

  it('requires sign-in, same origin, allowed setting and a valid scope; honors admins-only mode', async () => {
    const { admin, alice } = await mcpWorld()
    expect((await create('')).status).toBe(401)
    expect((await create(alice)).status).toBe(403)
    expect(await (await call(endpoint, { cookie: alice })).json()).toMatchObject({ canCreateToken: false })
    expect((await saveMcp(admin, { 'mcp.allowedClients': ['coding-agent'] })).status).toBe(200)
    expect(await (await call(endpoint, { cookie: alice })).json()).toMatchObject({ canCreateToken: true })
    for (const scope of ['mcp:write', 'admin', '', null, ['mcp:read']]) expect((await create(alice, scope)).status).toBe(400)
    expect((await call(endpoint, { method: 'POST', cookie: alice, body: { scope: 'mcp:read' }, headers: { Origin: 'https://evil.example' } })).status).toBe(403)
    await saveMcp(admin, { 'mcp.access': 'admin' })
    expect((await create(alice)).status).toBe(403)
    expect(await (await call(endpoint, { cookie: alice })).json()).toMatchObject({ canCreateToken: false })
    expect((await create(admin)).status).toBe(201)
    await saveMcp(admin, { 'mcp.enabled': false })
    expect((await create(admin)).status).toBe(403)
  })

  it('returns the token once, stores only its hash, and expires without refresh or idle renewal', async () => {
    const { admin, alice, aliceId } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['coding-agent'] })
    const response = await create(alice, 'mcp:read mcp:write')
    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const issued = await response.json<{ token: string; expires_at: string }>()
    expect(issued.token).toMatch(/^mcp_at_[A-Za-z0-9_-]{43}$/)
    expect(issued).not.toHaveProperty('refresh_token')
    const listing = await (await call(endpoint, { cookie: alice })).text()
    expect(listing).not.toContain(issued.token)
    expect(JSON.parse(listing).connections).toMatchObject([{ manual: true, scopes: ['mcp:read', 'mcp:write'], expires_at: issued.expires_at }])
    const stored = await inMain(state => ({ access: state.storage.sql.exec('SELECT token_hash FROM mcp_access_tokens').toArray(), refresh: state.storage.sql.exec('SELECT * FROM mcp_refresh_tokens').toArray() }))
    expect(stored).toEqual({ access: [{ token_hash: await sha256Hex(issued.token) }], refresh: [] })
    const expiry = Date.parse(issued.expires_at)
    expect(expiry - Date.now()).toBeGreaterThan(GRANT_LIFETIME - 10_000)
    expect(await inMain(state => authenticateAt(state.storage.sql, state, issued.token, expiry - 1))).toMatchObject({ ok: true, user: { id: aliceId }, scopes: ['mcp:read', 'mcp:write'] })
    expect(await inMain(state => authenticateAt(state.storage.sql, state, issued.token, expiry))).toMatchObject({ ok: false, reason: 'invalid_token' })
  })

  it('shares the per-user grant cap, follows settings and revokes without redisclosure', async () => {
    const { admin, alice, aliceId } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['claude', 'coding-agent'] })
    for (let i = 0; i < MAX_GRANTS_PER_USER - 1; i++) await issue(aliceId)
    const { token } = await (await create(alice)).json<{ token: string }>()
    expect((await create(alice)).status).toBe(409)
    expect(await authenticate(token)).toMatchObject({ ok: true, scopes: ['mcp:read'] })
    await saveMcp(admin, { 'mcp.access': 'admin' })
    expect(await authenticate(token)).toMatchObject({ ok: false, reason: 'invalid_token' })
    await saveMcp(admin, { 'mcp.access': 'user' })
    expect(await authenticate(token)).toMatchObject({ ok: true })
    await saveMcp(admin, { 'mcp.enabled': false })
    expect(await authenticate(token)).toEqual({ ok: false, reason: 'disabled' })
    await saveMcp(admin, { 'mcp.enabled': true })
    expect(await authenticate(token)).toMatchObject({ ok: true })
    await saveMcp(admin, { 'mcp.allowedClients': ['claude'] })
    expect(await authenticate(token)).toMatchObject({ ok: false, reason: 'invalid_token' })
    await saveMcp(admin, { 'mcp.allowedClients': ['claude', 'coding-agent'] })
    expect(await authenticate(token)).toMatchObject({ ok: true })
    const list = await (await call(endpoint, { cookie: alice })).json<{ connections: { id: number; manual: boolean }[] }>()
    const id = list.connections.find(item => item.manual)!.id
    expect((await call(`${endpoint}/${id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
    expect((await call(`${endpoint}/${id}`, { method: 'DELETE', cookie: alice })).status).toBe(200)
    expect(await authenticate(token)).toMatchObject({ ok: false, reason: 'invalid_token' })
    expect((await create(alice)).status).toBe(201)
  })
})
