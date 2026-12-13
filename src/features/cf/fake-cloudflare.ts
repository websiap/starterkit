// Tests only: an in-memory Cloudflare API behind a spy on `fetch`, so no test reaches api.cloudflare.com.
// Product plugins add their own endpoints with `fake.route(...)`.
import { vi } from 'vitest'
import { CF_API } from './api'
import type { Perm } from './contract'

export type FakeToken = { value: string; accounts: string[]; perms: Perm[]; valid?: boolean; listAccounts?: boolean }
type Route = (method: string, path: string, query: URLSearchParams, token: FakeToken, body: unknown) => Response | null

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
export const ok = (result: unknown, info?: object) => json(200, { success: true, errors: [], result, ...(info ? { result_info: info } : {}) })
export const fail = (status: number, message: string) => json(status, { success: false, errors: [{ code: status, message }], result: null })

/** A made-up 32-hex Cloudflare ID from a short name. */
export const cfId = (name: string) => [...name].map((c) => c.charCodeAt(0).toString(16)).join('').padEnd(32, '0').slice(0, 32)

export function fakeCloudflare() {
  const accounts = new Map<string, string>()
  const zones: { id: string; name: string; account: string; status: string }[] = []
  const tokens = new Map<string, FakeToken>()
  const routes: Route[] = []
  const sites = new Map<string, () => Response>()
  const calls: string[] = []
  let limited = 0

  const page = (items: unknown[], query: URLSearchParams) => {
    const per = Number(query.get('per_page') ?? 20), n = Number(query.get('page') ?? 1)
    return ok(items.slice((n - 1) * per, n * per), { page: n, per_page: per, total_pages: Math.max(1, Math.ceil(items.length / per)), total_count: items.length })
  }
  const can = (t: FakeToken, account: string, perm: Perm) => t.accounts.includes(account) && t.perms.includes(perm)
  const zoneOf = (id: string) => zones.find((z) => z.id === id)

  const core: Route = (method, path, query, t, body) => {
    if (method === 'POST' && path === '/graphql') {
      const account = (body as { variables?: { account?: string } } | undefined)?.variables?.account ?? ''
      if (!can(t, account, 'analytics')) {
        return json(200, { data: { viewer: { accounts: [] } }, errors: [{ message: 'not authorized for this resource', extensions: { code: 'authz' } }] })
      }
      return json(200, {
        data: {
          viewer: {
            accounts: [{
              workers: [], doInvocations: [], doPeriodic: [], doStorage: [], r2Operations: [], r2Storage: [], ai: [], vectorizeQueries: [], vectorizeStorage: [],
              workersInvocationsAdaptive: [],
            }],
          },
        },
        errors: null,
      })
    }
    if (method !== 'GET') return null
    if (path === '/accounts') return t.listAccounts === false || !t.perms.includes('account') ? fail(403, 'Unauthorized to access requested resource') : page(t.accounts.map((id) => ({ id, name: accounts.get(id) })), query)
    if (path === '/zones') {
      if (!t.perms.includes('zone')) return fail(403, 'Unauthorized to access requested resource')
      const only = query.get('account.id')
      return page(zones.filter((z) => t.accounts.includes(z.account) && (!only || z.account === only))
        .map((z) => ({ id: z.id, name: z.name, status: z.status, plan: { name: 'Free Website' }, account: { id: z.account, name: accounts.get(z.account) } })), query)
    }
    let m = path.match(/^\/zones\/([0-9a-f]{32})\/(dns_records|workers\/routes)$/)
    if (m) { const z = zoneOf(m[1]!); return z && can(t, z.account, m[2] === 'dns_records' ? 'dns' : 'routes') ? page([], query) : fail(403, 'Authentication error') }
    if (/^\/accounts\/[0-9a-f]{32}\/builds\//.test(path)) return can(t, path.split('/')[2]!, 'ci') ? ok([]) : fail(403, 'Authentication error')
    if (/^\/accounts\/[0-9a-f]{32}\/workers\/domains$/.test(path)) return can(t, path.split('/')[2]!, 'workers') ? ok([]) : fail(403, 'Authentication error')
    if (/^\/accounts\/[0-9a-f]{32}\/workers\/durable_objects\/namespaces$/.test(path)) return can(t, path.split('/')[2]!, 'workers') ? ok([]) : fail(403, 'Authentication error')
    m = path.match(/^\/accounts\/([0-9a-f]{32})\/(cfd_tunnel|workers\/scripts)$/)
    if (m) return can(t, m[1]!, m[2] === 'cfd_tunnel' ? 'tunnel' : 'workers') ? page([], query) : fail(403, 'Authentication error')
    return null
  }

  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init)
    const url = new URL(request.url)
    if (!request.url.startsWith(CF_API)) {
      const site = sites.get(url.hostname)
      if (site) return site()
      throw new Error(`unexpected fetch in a test: ${request.url}`)
    }
    const path = url.pathname.slice(new URL(CF_API).pathname.length)
    calls.push(`${request.method} ${path}${url.search}`)
    if (limited > 0) { limited--; return fail(429, 'Rate limited') }
    const t = tokens.get((request.headers.get('Authorization') ?? '').replace(/^Bearer /, ''))
    if (!t || t.valid === false) return fail(401, 'Invalid API Token')
    const body = request.method === 'GET' ? undefined : await request.json().catch(() => undefined)
    for (const route of [...routes, core]) {
      const answer = route(request.method, path, url.searchParams, t, body)
      if (answer) return answer
    }
    return fail(404, `No route for ${request.method} ${path}`)
  })

  return {
    calls,
    account(name: string) { const id = cfId(name); accounts.set(id, name); return id },
    zone(account: string, name: string, status = 'active') { const id = cfId('z' + name); zones.push({ id, name, account, status }); return id },
    removeZone(name: string) { zones.splice(zones.findIndex((z) => z.name === name), 1) },
    token(t: FakeToken) { tokens.set(t.value, t); return t },
    route(r: Route) { routes.unshift(r) },
    /** A website at `hostname` (for status checks); other hostnames fail like an unreachable host. */
    site(hostname: string, answer: () => Response) { sites.set(hostname, answer) },
    /** For product routes: a list answer with paging, the permission check, and a zone's account. */
    page,
    can,
    zoneAccount: (id: string) => zoneOf(id)?.account,
    /** The next `n` calls answer 429. */
    rateLimit(n: number) { limited = n },
    restore: () => spy.mockRestore(),
  }
}

/** A token value of the right shape. */
export const tokenValue = (tag: string) => `tok_${tag}`.padEnd(40, 'x')
