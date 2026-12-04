import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Installation } from './contract'
import { CLOUDFLARE_API } from './relay'

const ACCOUNT = '0123456789abcdef0123456789abcdef'
const OTHER_ACCOUNT = 'fedcba9876543210fedcba9876543210'
const TOKEN = 'Bearer test-token-abcdefghijklmnop'
const input = { accountId: ACCOUNT, workerName: 'resto', usecase: 'resto', version: '1.0.0' }

/** A Cloudflare account reachable with TOKEN: ACCOUNT ("Toko") with the Worker `resto` and the subdomain `toko`. */
function cloudflare({ workers = ['resto'], domains = (): { hostname: string; service: string; environment?: string }[] | null => [] } = {}) {
  const calls: string[] = []
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init)
    if (!request.url.startsWith(CLOUDFLARE_API)) return real(input as RequestInfo, init)
    const path = request.url.slice(CLOUDFLARE_API.length)
    calls.push(`${request.method} ${path}`)
    const answer = (status: number, result: unknown) => Response.json({ success: status < 400, result, errors: [] }, { status })
    if (request.headers.get('authorization') !== TOKEN) return answer(401, null)
    if (path === '/accounts?per_page=50') return answer(200, [{ id: ACCOUNT, name: 'Toko' }])
    if (path === `/accounts/${ACCOUNT}/workers/subdomain`) return answer(200, { subdomain: 'toko' })
    if (path === `/accounts/${ACCOUNT}/workers/domains?service=resto&environment=production&enabled=true`) {
      const found = domains()
      return found ? answer(200, found) : answer(403, null)
    }
    const script = new RegExp(`^/accounts/${ACCOUNT}/workers/scripts/([a-z0-9-]+)/settings$`).exec(path)
    if (script) return workers.includes(script[1]!) ? answer(200, { bindings: [] }) : answer(404, null)
    return answer(404, null)
  })
  return calls
}

const record = (cookie: string, body: unknown = input, token = TOKEN) =>
  call('/api/installations', { method: 'POST', cookie, body, headers: { Authorization: token } })
const list = async (cookie: string) => (await (await call('/api/installations', { cookie })).json<{ installations: Installation[] }>()).installations

let admin = ''
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  for (const version of ['1.0.0', '1.1.0']) await env.RELEASES.put(`resto/${version}/resto-${version}.json`, '{}')
})
afterEach(async () => {
  vi.restoreAllMocks()
  const listed = await env.RELEASES.list()
  if (listed.objects.length) await env.RELEASES.delete(listed.objects.map(object => object.key))
})

describe('installations', () => {
  it('records an app once Cloudflare confirms it, with the address and account name from Cloudflare', async () => {
    cloudflare()
    const alice = await accountSession(admin, 'alice')
    const response = await record(alice)
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ account_id: ACCOUNT, account_name: 'Toko', worker_name: 'resto', usecase: 'resto', version: '1.0.0', host: 'resto.toko.workers.dev' })
    expect((await list(alice)).map(entry => entry.worker_name)).toEqual(['resto'])
    expect(await list(admin)).toEqual([])
  })

  it('refuses an account the token cannot reach, a missing Worker, an unknown release, a bad token, and bad input', async () => {
    const calls = cloudflare()
    const alice = await accountSession(admin, 'alice')
    const refusals: [unknown, string, number][] = [
      [{ ...input, accountId: OTHER_ACCOUNT }, TOKEN, 400],
      [{ ...input, workerName: 'kasir' }, TOKEN, 400],
      [{ ...input, version: '9.9.9' }, TOKEN, 400],
      [input, 'Bearer another-token-abcdefghijk', 400],
      [input, '', 401],
      [{ ...input, workerName: 'Bad_Name' }, TOKEN, 400],
    ]
    for (const [body, token, status] of refusals) expect((await record(alice, body, token)).status).toBe(status)
    expect(await list(alice)).toEqual([])
    expect(calls.some(entry => entry.startsWith('DELETE'))).toBe(false)
  })

  it('updates the record on an upgrade and moves it to whoever upgraded', async () => {
    cloudflare()
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    const first = await (await record(alice)).json<Installation>()
    const upgraded = await (await record(bob, { ...input, version: '1.1.0' })).json<Installation>()
    expect(upgraded).toMatchObject({ id: first.id, version: '1.1.0', created_at: first.created_at })
    expect(await list(alice)).toEqual([])
    expect((await list(bob)).map(entry => entry.version)).toEqual(['1.1.0'])
  })

  it('syncs only the owner’s verified custom domain and keeps workers.dev as the fallback', async () => {
    let domains: { hostname: string; service: string; environment?: string }[] | null = [
      { hostname: 'kasir.toko.id', service: 'resto', environment: 'production' },
      { hostname: 'other.toko.id', service: 'other' },
      { hostname: 'preview.toko.id', service: 'resto', environment: 'preview' },
      { hostname: 'site.id/path', service: 'resto' },
    ]
    cloudflare({ domains: () => domains })
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    const first = await (await record(alice)).json<Installation>()
    const sync = (cookie: string) => call('/api/installations/domain', { method: 'PUT', cookie, headers: { Authorization: TOKEN },
      body: { accountId: ACCOUNT, workerName: 'resto', hostname: 'unverified.example' } })
    expect((await sync(bob)).status).toBe(404)
    expect((await list(alice))[0]?.custom_domain).toBeNull()
    expect(await (await sync(alice)).json()).toEqual({ custom_domain: 'kasir.toko.id' })
    expect((await list(alice))[0]).toMatchObject({ custom_domain: 'kasir.toko.id', host: first.host, updated_at: first.updated_at })
    expect(await (await record(alice, { ...input, version: '1.1.0' })).json()).toMatchObject({ custom_domain: 'kasir.toko.id' })
    domains = null
    expect((await sync(alice)).status).toBe(502)
    expect((await list(alice))[0]?.custom_domain).toBe('kasir.toko.id')
    domains = []
    expect(await (await sync(alice)).json()).toEqual({ custom_domain: null })
  })

  it('issues a one-hour recovery code only for the owner after setup on a supported build', async () => {
    cloudflare()
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    const { id } = await (await record(alice)).json<Installation>()
    const cloudflareFetch = globalThis.fetch
    const host = 'resto.new-toko.workers.dev'
    const accountPath = `${CLOUDFLARE_API}/accounts/${ACCOUNT}/workers`
    let setup = true
    let capabilities: string[] = []
    let writes = 0
    let savedCode = ''
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input as RequestInfo, init)
      if (request.url === `${accountPath}/subdomain`) {
        return request.headers.get('authorization') === TOKEN
          ? Response.json({ success: true, result: { subdomain: 'new-toko' } }) : new Response(null, { status: 403 })
      }
      if (request.url === `https://${host}/api/version`) return Response.json({ usecase: 'resto', version: '1.0.0', migrations: [], capabilities })
      if (request.url === `https://${host}/api/auth/me`) return Response.json({ setup })
      if (request.url === `${accountPath}/scripts/resto/secrets`) {
        writes++
        expect(request.method).toBe('PUT')
        expect(request.redirect).toBe('manual')
        expect(request.headers.get('authorization')).toBe(TOKEN)
        const result = await request.json<{ text: string }>()
        expect(result).toEqual({ name: 'ADMIN_RECOVERY_CODE', type: 'secret_text', text: expect.stringMatching(/^\d{10}\.[a-f0-9]{64}$/) })
        savedCode = result.text
        return Response.json({ success: true, result: { text: 'upstream-private-data' } })
      }
      return cloudflareFetch(input, init)
    })
    const recover = (cookie: string, token = TOKEN) => call('/api/installations/recovery', { method: 'POST', cookie,
      headers: { Authorization: token }, body: { id, host: 'untrusted.example' } })
    expect((await recover('')).status).toBe(401)
    expect((await recover(bob)).status).toBe(404)
    expect((await recover(alice, 'Bearer another-token-abcdefghijk')).status).toBe(403)
    expect((await recover(alice)).status).toBe(409)
    setup = false
    expect((await recover(alice)).status).toBe(409)
    expect(writes).toBe(0)
    capabilities = ['admin-recovery']
    const response = await recover(alice)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const result = await response.json<{ host: string; code: string }>()
    expect(result).toEqual({ host, code: savedCode })
    const secondsLeft = Number(result.code.split('.')[0]) - Math.floor(Date.now() / 1000)
    expect(secondsLeft).toBeGreaterThanOrEqual(3590)
    expect(secondsLeft).toBeLessThanOrEqual(3600)
    expect(writes).toBe(1)
  })

  it('sets a ten-minute backup export code only for the owner on a build that serves it', async () => {
    cloudflare()
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    const { id } = await (await record(alice)).json<Installation>()
    const cloudflareFetch = globalThis.fetch
    const host = 'resto.new-toko.workers.dev'
    const accountPath = `${CLOUDFLARE_API}/accounts/${ACCOUNT}/workers`
    let capabilities: string[] = ['admin-recovery']
    let saved: { name: string; text: string } | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input as RequestInfo, init)
      if (request.url === `${accountPath}/subdomain`) {
        return request.headers.get('authorization') === TOKEN
          ? Response.json({ success: true, result: { subdomain: 'new-toko' } }) : new Response(null, { status: 403 })
      }
      if (request.url === `https://${host}/api/version`) return Response.json({ usecase: 'resto', version: '1.0.0', migrations: [], capabilities })
      if (request.url === `${accountPath}/scripts/resto/secrets`) {
        saved = await request.json<{ name: string; text: string }>()
        return Response.json({ success: true, result: { text: 'upstream-private-data' } })
      }
      return cloudflareFetch(input, init)
    })
    const backup = (cookie: string, token = TOKEN) => call('/api/installations/backup', { method: 'POST', cookie, headers: { Authorization: token }, body: { id } })
    expect((await backup('')).status).toBe(401)
    expect((await backup(bob)).status).toBe(404)
    expect((await backup(alice, 'Bearer another-token-abcdefghijk')).status).toBe(403)
    expect((await backup(alice)).status).toBe(409) // an older build without /api/backup/export
    expect(saved).toBeNull()
    capabilities = ['admin-recovery', 'backup-export']
    const response = await backup(alice)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const result = await response.json<{ host: string; code: string }>()
    expect(saved).toEqual({ name: 'BACKUP_EXPORT_CODE', type: 'secret_text', text: result.code })
    expect(result.host).toBe(host)
    const secondsLeft = Number(result.code.split('.')[0]) - Math.floor(Date.now() / 1000)
    expect(secondsLeft).toBeGreaterThanOrEqual(590)
    expect(secondsLeft).toBeLessThanOrEqual(600)
  })

  it('forgets only the member\'s own record', async () => {
    cloudflare()
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    const { id } = await (await record(alice)).json<Installation>()
    expect((await call(`/api/installations/${id}`, { method: 'DELETE', cookie: bob })).status).toBe(404)
    expect((await call(`/api/installations/${id}`, { method: 'DELETE', cookie: alice })).status).toBe(200)
    expect(await list(alice)).toEqual([])
  })

  it('deletes the owner\'s app from Cloudflare, then its record; keeps the record when the Worker stays', async () => {
    cloudflare()
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    const { id } = await (await record(alice)).json<Installation>()
    vi.restoreAllMocks()
    const real = globalThis.fetch
    const base = `${CLOUDFLARE_API}/accounts/${ACCOUNT}`
    const calls: string[] = []
    let scriptDelete = 500
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const request = new Request(input as RequestInfo, init)
      if (!request.url.startsWith(CLOUDFLARE_API)) return real(input as RequestInfo, init)
      const answer = (status: number, result: unknown) => Response.json({ success: status < 400, result, errors: [] }, { status })
      if (!request.url.startsWith(base) || request.headers.get('authorization') !== TOKEN) return answer(401, null)
      const path = request.url.slice(base.length)
      calls.push(`${request.method} ${path}`)
      if (request.method === 'GET' && path === '/workers/scripts/resto/settings') {
        return answer(200, { bindings: [{ type: 'r2_bucket', name: 'FILES', bucket_name: 'resto-files' }, { type: 'vectorize', name: 'VECTORS', index_name: 'resto-vectors' }, { type: 'ai', name: 'AI' }, { type: 'durable_object_namespace', name: 'DB' }] })
      }
      if (request.method === 'DELETE' && path === '/workers/scripts/resto?force=true') return answer(scriptDelete, null)
      if (request.method === 'GET' && path === '/workers/domains?service=resto') return answer(200, [{ id: 'dom1', hostname: 'resto.toko.id', service: 'resto' }, { id: 'dom2', hostname: 'other.toko.id', service: 'other' }])
      if (request.method === 'DELETE' && path === '/workers/domains/dom1') return answer(403, null)
      if (request.method === 'GET' && path.startsWith('/storage/kv/namespaces?')) return answer(200, [{ id: 'a'.repeat(32), title: 'other-kit' }, { id: 'b'.repeat(32), title: 'resto-kit' }])
      if (request.method === 'DELETE' && path === `/storage/kv/namespaces/${'b'.repeat(32)}`) return answer(200, null)
      return answer(404, null)
    })
    const remove = (cookie: string, body: unknown = { id, kit: true }, token = TOKEN) =>
      call('/api/installations/uninstall', { method: 'POST', cookie, headers: { Authorization: token }, body })
    expect((await remove('')).status).toBe(401)
    expect((await remove(alice, { id })).status).toBe(400)
    expect((await remove(bob)).status).toBe(404)
    expect((await remove(alice, { id, kit: true }, 'Bearer another-token-abcdefghijk')).status).toBe(403)
    expect(calls).toEqual([])
    expect((await remove(alice)).status).toBe(502) // Cloudflare refused: nothing else is touched, the record stays
    expect(calls).toEqual(['GET /workers/scripts/resto/settings', 'DELETE /workers/scripts/resto?force=true'])
    expect(await list(alice)).toHaveLength(1)

    scriptDelete = 200
    calls.length = 0
    const response = await remove(alice)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ buckets: ['resto-files'], indexes: ['resto-vectors'], domains: ['resto.toko.id'], kit: 'deleted' })
    expect(calls.some(call => call.includes('vectorize'))).toBe(false) // indexes are kept, never touched
    expect(calls).toContain(`DELETE /storage/kv/namespaces/${'b'.repeat(32)}`)
    expect(calls).not.toContain('DELETE /workers/domains/dom2')
    expect(await list(alice)).toEqual([])
  })

  it('removes an account\'s records when an admin deletes the account', async () => {
    cloudflare()
    const alice = await accountSession(admin, 'alice')
    await record(alice)
    const { user } = await (await call('/api/auth/me', { cookie: alice })).json<{ user: { id: number } }>()
    expect((await call(`/api/admin/users/${user.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    const rows = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      state.storage.sql.exec('SELECT COUNT(*) AS n FROM installer_installations').one().n)
    expect(rows).toBe(0)
  })

  it('needs a session', async () => {
    expect((await call('/api/installations')).status).toBe(401)
  })
})
