import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { database, lockOf } from '@/server/db'
import { STARTER_ACCOUNTS, call, cookieOf, loginName, roleChange, secretOf } from '../../../tests/helpers'
import { CLAUDE, authenticate, inMain, issue, mcpWorld, saveMcp } from './testing'
import { issueGrant, refreshGrant } from './server'

// One test per row of docs/mcp/SPEC.md 7.3. Settings and accounts change through the real routes; nothing in auth or
// settings knows MCP exists.

const valid = async (token: string) => (await authenticate(token)).ok
const invalid = async (token: string) => expect(await authenticate(token)).toMatchObject({ ok: false, reason: 'invalid_token' })
// The starter's user management API; a project with its own accounts replaces it, so tests that use it skip.
const accountIt = it.skipIf(!STARTER_ACCOUNTS)
const putUser = (admin: string, id: number, body: unknown) => call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin, body })
const grantCount = () => inMain(state => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM mcp_grants').one().n)

describe('a user revokes a connection', () => {
  it('ends its tokens at once (see tokens.test.ts); other connections of the user keep working', async () => {
    const { alice, aliceId } = await mcpWorld()
    const one = await issue(aliceId)
    const two = await issue(aliceId)
    expect((await call(`/api/mcp/connections/${one.grantId}`, { method: 'DELETE', cookie: alice })).status).toBe(200)
    await invalid(one.accessToken)
    expect(await valid(two.accessToken)).toBe(true)
  })
})

describe('an admin revokes all connections', () => {
  it('ends every grant of every user, and also works while MCP is paused', async () => {
    const { admin, adminId, aliceId } = await mcpWorld()
    const a = await issue(aliceId)
    const b = await issue(adminId)
    await saveMcp(admin, { 'mcp.enabled': false })
    const response = await call('/api/admin/mcp/revoke-all', { method: 'POST', cookie: admin })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ revoked: 2 })
    await saveMcp(admin, { 'mcp.enabled': true })
    await invalid(a.accessToken)
    await invalid(b.accessToken)
    expect(await inMain(state => refreshGrant(state.storage, a.refreshToken, CLAUDE))).toEqual({ error: 'invalid_grant' })
  })

  it('is for admins only', async () => {
    const { alice, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    expect((await call('/api/admin/mcp/revoke-all', { method: 'POST', cookie: alice })).status).toBe(403)
    expect((await call('/api/admin/mcp/revoke-all', { method: 'POST' })).status).toBe(401)
    expect(await valid(issued.accessToken)).toBe(true)
  })
})

describe('MCP is disabled, then enabled again', () => {
  it('pauses every call, and the same unexpired grants resume', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    await saveMcp(admin, { 'mcp.enabled': false })
    expect(await authenticate(issued.accessToken)).toEqual({ ok: false, reason: 'disabled' })
    await saveMcp(admin, { 'mcp.enabled': true })
    expect(await valid(issued.accessToken)).toBe(true)
  })

  it('fails closed while enabled without a valid URL or without a client', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    const refused = await saveMcp(admin, { 'mcp.baseUrl': 'https://app.example.com/path' })
    expect(refused.status).toBe(422)
    await saveMcp(admin, { 'mcp.baseUrl': null })
    expect(await authenticate(issued.accessToken)).toEqual({ ok: false, reason: 'disabled' })
    await saveMcp(admin, { 'mcp.baseUrl': 'https://app.example.com', 'mcp.allowedClients': [] })
    expect(await authenticate(issued.accessToken)).toEqual({ ok: false, reason: 'disabled' })
  })
})

describe('the canonical URL or the allowed clients change', () => {
  it('invalidates grants made under the old URL; a refresh while it differs ends them for good', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    await saveMcp(admin, { 'mcp.baseUrl': 'https://other.example.com' })
    await invalid(issued.accessToken)
    // A refresh while the bindings differ ends the grant for good: restoring the URL does not bring it back.
    expect(await inMain(state => refreshGrant(state.storage, issued.refreshToken, CLAUDE))).toEqual({ error: 'invalid_grant' })
    await saveMcp(admin, { 'mcp.baseUrl': 'https://app.example.com' })
    await invalid(issued.accessToken)
  })

  it('invalidates grants when a client is added or removed (every grant is bound to the whole list)', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    await saveMcp(admin, { 'mcp.allowedClients': ['claude', 'chatgpt'] })
    await invalid(issued.accessToken)
    await saveMcp(admin, { 'mcp.allowedClients': ['chatgpt'] })
    await invalid(issued.accessToken)
  })

  it('does not invalidate anything when the same values are saved again', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    for (let i = 0; i < 2; i++) expect((await saveMcp(admin, { 'mcp.enabled': true, 'mcp.baseUrl': 'https://app.example.com', 'mcp.allowedClients': ['claude'] })).status).toBe(200)
    expect(await valid(issued.accessToken)).toBe(true)
  })

  it('treats the development preset as usable only with a loopback URL', async () => {
    const { admin, aliceId } = await mcpWorld()
    expect(await inMain(state => issueGrant(state.storage, { userId: aliceId, clientId: 'mcp-inspector-dev', scopes: ['mcp:read'] }))).toEqual({ error: 'unavailable' })
    await saveMcp(admin, { 'mcp.baseUrl': 'http://127.0.0.1:8787', 'mcp.allowedClients': ['inspector'] })
    const issued = await issue(aliceId, ['mcp:read'], 'mcp-inspector-dev')
    expect(await valid(issued.accessToken)).toBe(true)
    // Back on HTTPS the development preset no longer counts, so no client is allowed and MCP fails closed.
    await saveMcp(admin, { 'mcp.baseUrl': 'https://app.example.com' })
    expect(await authenticate(issued.accessToken)).toEqual({ ok: false, reason: 'disabled' })
  })
})

describe('a password changes', () => {
  it('invalidates grants when the user changes their own password', async () => {
    const { alice, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    const changed = await call('/api/auth/password', { method: 'POST', cookie: alice, body: { currentPassword: secretOf('member', 'Permanent-member-123!'), newPassword: secretOf('member', 'Another-password-456!') } })
    expect(changed.status).toBe(200)
    await invalid(issued.accessToken)
  })

  accountIt('invalidates grants when an admin resets it, and they stay invalid after the user sets a new one', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    expect((await putUser(admin, aliceId, { password: secretOf('member', 'Reset-password-789!') })).status).toBe(200)
    await invalid(issued.accessToken)
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: secretOf('member', 'Reset-password-789!') } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: secretOf('member', 'Reset-password-789!'), newPassword: secretOf('member', 'Final-password-321!') } })
    await invalid(issued.accessToken)
  })

  it('invalidates grants when a login upgrades the stored hash (rare, fails safe)', async () => {
    const { aliceId } = await mcpWorld()
    // Give alice a hash made with fewer iterations, as an older deployment would have, then bind a grant to it.
    const salt = '00112233445566778899aabbccddeeff'
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.AUTH_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const peppered = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(secretOf('member', 'Permanent-member-123!')))
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(salt.match(/../g)!.map(byte => Number.parseInt(byte, 16))), iterations: 1000, hash: 'SHA-256' }, await crypto.subtle.importKey('raw', peppered, 'PBKDF2', false, ['deriveBits']), 256)
    const legacy = `pbkdf2-sha256$1000$${salt}$${Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('')}`
    await inMain(state => state.storage.sql.exec('UPDATE users SET password_hash = ? WHERE id = ?', legacy, aliceId))
    const issued = await issue(aliceId)
    expect(await valid(issued.accessToken)).toBe(true)
    expect((await call('/api/auth/login', { method: 'POST', body: { username: loginName('alice'), password: secretOf('member', 'Permanent-member-123!') } })).status).toBe(200)
    const stored = await inMain(state => state.storage.sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', aliceId).one().password_hash)
    expect(stored).not.toBe(legacy)
    await invalid(issued.accessToken)
  })
})

describe('a role changes', () => {
  accountIt('invalidates grants; a refresh while it differs ends them for good, even if the role is restored', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    expect((await putUser(admin, aliceId, roleChange('admin'))).status).toBe(200)
    await invalid(issued.accessToken)
    expect(await inMain(state => refreshGrant(state.storage, issued.refreshToken, CLAUDE))).toEqual({ error: 'invalid_grant' })
    expect((await putUser(admin, aliceId, roleChange('member'))).status).toBe(200)
    await invalid(issued.accessToken)
  })
})

describe('an account is deactivated, reactivated or deleted', () => {
  accountIt('stops every call at once when deactivated, and resumes when reactivated (accepted tradeoff, at most 30 days)', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    expect((await putUser(admin, aliceId, { active: false })).status).toBe(200)
    await invalid(issued.accessToken)
    expect((await putUser(admin, aliceId, { active: true })).status).toBe(200)
    expect(await valid(issued.accessToken)).toBe(true)
  })

  accountIt('removes the grants and tokens with the account', async () => {
    const { admin, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    expect(await grantCount()).toBe(1)
    expect((await call(`/api/admin/users/${aliceId}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await grantCount()).toBe(0)
    expect(await inMain(state => state.storage.sql.exec<{ n: number }>('SELECT (SELECT count(*) FROM mcp_access_tokens) + (SELECT count(*) FROM mcp_refresh_tokens) AS n').one().n)).toBe(0)
    await invalid(issued.accessToken)
  })

  it('refuses an account that must change its password, even though its hash and role are unchanged', async () => {
    const { aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    // Only the flag changes, so the fingerprint still matches: this isolates the forced-password check.
    await inMain(state => state.storage.sql.exec('UPDATE users SET must_change_password = 1 WHERE id = ?', aliceId))
    await invalid(issued.accessToken)
    await inMain(state => state.storage.sql.exec('UPDATE users SET must_change_password = 0 WHERE id = ?', aliceId))
    expect(await valid(issued.accessToken)).toBe(true)
  })
})

describe('a browser logout', () => {
  it('has no effect on a delegated connection', async () => {
    const { alice, aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    expect((await call('/api/auth/logout', { method: 'POST', cookie: alice })).status).toBe(200)
    expect(await valid(issued.accessToken)).toBe(true)
  })

  it('is not an MCP credential: a session token is not accepted as an access token', async () => {
    const { alice, aliceId } = await mcpWorld()
    await issue(aliceId)
    const sessionToken = alice.split('=')[1]!
    expect(await authenticate(sessionToken)).toMatchObject({ ok: false, reason: 'invalid_token' })
  })
})

describe('backups', () => {
  it('lets MCP authentication proceed while a backup holds the write lock', async () => {
    const { aliceId } = await mcpWorld()
    const issued = await issue(aliceId)
    const main = env.DB.get(env.DB.idFromName('main'))
    const held = await runInDurableObject(main, instance => lockOf(instance).acquire())
    if ('error' in held) throw new Error(held.error)
    try {
      const outcome = await Promise.race([authenticate(issued.accessToken).then(result => result.ok), new Promise(resolve => setTimeout(() => resolve('waited'), 500))])
      expect(outcome).toBe(true)
      // A write (revoking a connection) does wait for the backup.
      const revoke = database(env).mcpRevokeConnection(aliceId, issued.grantId)
      expect(await Promise.race([revoke.then(() => 'done'), new Promise(resolve => setTimeout(() => resolve('waiting'), 100))])).toBe('waiting')
      await runInDurableObject(main, () => held.release())
      expect(await revoke).toBe(true)
    } finally {
      await runInDurableObject(main, () => held.release()).catch(() => {})
    }
  })

  it('keeps the schema of the MCP tables but none of their rows', async () => {
    const { admin, aliceId, alice } = await mcpWorld()
    await saveMcp(admin, { 'mcp.allowedClients': ['claude', 'coding-agent'] })
    await issue(aliceId)
    expect((await call('/api/mcp/connections', { method: 'POST', cookie: alice, body: { scope: 'mcp:read' } })).status).toBe(201)
    expect((await call('/oauth/register', { method: 'POST', body: { redirect_uris: ['http://127.0.0.1:34567/callback'] } })).status).toBe(201)
    expect(await grantCount()).toBe(2)
    const dump = (await inMain(state => [...dumpChunks(state.storage.sql, { appName: 'Starter', username: 'owner', now: new Date('2026-11-27T00:00:00Z') })])).join('')
    expect(dump).toContain('CREATE TABLE mcp_grants')
    expect(dump).toContain('CREATE TABLE mcp_refresh_tokens')
    expect(dump).toContain('CREATE TABLE mcp_native_clients')
    expect(dump).not.toMatch(/INSERT INTO "mcp_(grants|access_tokens|refresh_tokens|native_clients)"/)
    expect(dump).toContain('INSERT INTO "settings"')
  })
})
