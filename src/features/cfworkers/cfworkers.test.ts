import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Perm, Token } from '@/features/cf/contract'
import { PERMS } from '@/features/cf/contract'
import { cfId, fail, fakeCloudflare, ok, tokenValue } from '@/features/cf/fake-cloudflare'
import type { WorkerDetail, WorkersPage } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const stub = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(stub(), (_, state) => fn(state.storage.sql))

let fake: ReturnType<typeof fakeCloudflare>
let scripts: Map<string, { id: string; tag?: string; modified_on: string }[]>
let domains: Map<string, { hostname: string; service: string }[]>
let routes: Map<string, { id: string; pattern: string; script: string | null }[]>
let triggers: unknown
let devEnabled: Set<string>

beforeEach(() => {
  fake = fakeCloudflare()
  scripts = new Map(); domains = new Map(); routes = new Map(); devEnabled = new Set(['shortlink'])
  triggers = [
    { trigger_name: 'Preview', branch_includes: ['*'], repo_connection: { provider_type: 'github', provider_account_name: 'contoh', repo_name: 'shortlink' } },
    { trigger_name: 'Production', branch_includes: ['main'], repo_connection: { provider_type: 'github', provider_account_name: 'contoh', repo_name: 'shortlink' } },
  ]
  fake.route((method, path, query, t) => {
    if (method !== 'GET') return null
    const account = path.split('/')[2] ?? ''
    if (/^\/accounts\/[0-9a-f]{32}\/workers\/subdomain$/.test(path)) return fake.can(t, account, 'workers') ? ok({ subdomain: 'contoh' }) : fail(403, 'Authentication error')
    let s = path.match(/^\/accounts\/[0-9a-f]{32}\/workers\/scripts\/([\w-]+)\/(subdomain|deployments|versions|settings|schedules)$/)
    if (s) {
      if (!fake.can(t, account, 'workers')) return fail(403, 'Authentication error')
      const [, name, part] = s as unknown as [string, string, string]
      if (part === 'subdomain') return ok({ enabled: devEnabled.has(name), previews_enabled: false })
      if (part === 'deployments') return ok({ deployments: [{ id: 'd1', created_on: '2026-11-20T10:00:00Z', source: 'wrangler', author_email: 'dev@contoh.id', annotations: { 'workers/message': 'rilis 1.2' }, versions: [{ version_id: 'v2', percentage: 100 }] }] })
      if (part === 'versions') return ok({ items: [{ id: 'v2', number: 2, metadata: { created_on: '2026-11-20T10:00:00Z', author_email: 'dev@contoh.id', source: 'wrangler' } }] })
      if (part === 'settings') return ok({ compatibility_date: '2026-01-01', compatibility_flags: ['nodejs_compat'], usage_model: 'standard', placement: { mode: 'smart' }, logpush: false, observability: { enabled: true }, bindings: [{ type: 'kv_namespace', name: 'LINKS' }] })
      return ok({ schedules: [{ cron: '0 * * * *' }] })
    }
    s = path.match(/^\/accounts\/[0-9a-f]{32}\/builds\/workers\/([\w-]+)\/(triggers|builds)$/)
    if (s) {
      if (!fake.can(t, account, 'ci')) return fail(403, 'Authentication error')
      return s[2] === 'triggers' ? ok(s[1] === 'tag-shortlink' ? triggers : []) : ok([{ build_uuid: 'b1', status: 'stopped', build_outcome: 'success', created_on: '2026-11-20T09:58:00Z', build_trigger_metadata: { branch: 'main', commit_hash: 'abc1234' } }])
    }
    let m = path.match(/^\/accounts\/([0-9a-f]{32})\/workers\/(scripts|domains)$/)
    if (m) return fake.can(t, m[1]!, 'workers') ? ok((m[2] === 'scripts' ? scripts : domains).get(m[1]!) ?? []) : fail(403, 'Authentication error')
    m = path.match(/^\/zones\/([0-9a-f]{32})\/workers\/routes$/)
    if (m) return fake.can(t, fake.zoneAccount(m[1]!)!, 'routes') ? fake.page(routes.get(m[1]!) ?? [], query) : fail(403, 'Authentication error')
    return null
  })
})
afterEach(() => fake.restore())

const drain = async () => { for (let i = 0; i < 20 && await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cf_accounts WHERE queued = 1').one().n); i++) await runDurableObjectAlarm(stub()) }

async function setup(perms: Perm[] = [...PERMS]) {
  const { cookie } = await bootstrapAdmin()
  const pribadi = fake.account('Pribadi'), toko = fake.account('Toko')
  const zone = fake.zone(pribadi, 'contoh.my.id')
  fake.zone(toko, 'toko.id')
  scripts.set(pribadi, [{ id: 'shortlink', tag: 'tag-shortlink', modified_on: '2026-11-20T10:00:00Z' }, { id: 'og-image', tag: 'tag-og', modified_on: '2026-10-02T10:00:00Z' }])
  domains.set(pribadi, [{ hostname: 'links.contoh.my.id', service: 'shortlink' }])
  routes.set(zone, [{ id: cfId('route1'), pattern: 'contoh.my.id/og/*', script: 'og-image' }, { id: cfId('route2'), pattern: 'contoh.my.id/off/*', script: null }])
  fake.token({ value: tokenValue('p'), accounts: [pribadi], perms })
  fake.token({ value: tokenValue('t'), accounts: [toko], perms: ['zone', 'dns', 'tunnel', 'account'] })
  for (const [label, value] of [['Pribadi', tokenValue('p')], ['Toko', tokenValue('t')]]) {
    expect((await call('/api/admin/cf/tokens', { method: 'POST', cookie, body: { label, token: value } })).status).toBe(201)
  }
  await drain()
  return { cookie, pribadi, toko, zone }
}

describe('workers', () => {
  it('lists scripts with their custom domains and routes, and which accounts cannot read Workers', async () => {
    const { cookie } = await setup()
    const page = await (await call('/api/admin/cfworkers', { cookie })).json<WorkersPage>()
    expect(page.workers.map((w) => [w.name, w.domains, w.routes, w.modified_on, w.workers_dev])).toEqual([
      ['og-image', [], ['contoh.my.id/og/*'], '2026-10-02T10:00:00Z', null],
      ['shortlink', ['links.contoh.my.id'], [], '2026-11-20T10:00:00Z', 'https://shortlink.contoh.workers.dev'],
    ])
    expect(page.workers.map((w) => w.repo)).toEqual([null, { provider: 'github', owner: 'contoh', name: 'shortlink', branch: 'main', url: 'https://github.com/contoh/shortlink' }])
    expect(page.accounts.map((a) => [a.name, a.canRead, a.canRoutes, a.canCi])).toEqual([['Pribadi', true, true, true], ['Toko', false, false, false]])
    const tokens = await (await call('/api/admin/cf/tokens', { cookie })).json<Token[]>()
    expect(tokens.find((t) => t.label === 'Toko')!.accounts[0]!.sync_error).toContain('Workers: token kurang izin')
  })

  it('skips routes without the Workers Routes permission, and drops scripts gone from Cloudflare', async () => {
    const { cookie } = await setup(['zone', 'dns', 'tunnel', 'account', 'workers'])
    expect(fake.calls.some((c) => c.includes('/workers/routes') && !c.includes('per_page=1'))).toBe(true) // the permission probe only
    let page = await (await call('/api/admin/cfworkers', { cookie })).json<WorkersPage>()
    expect(page.workers.flatMap((w) => w.routes)).toEqual([])
    expect(fake.calls.filter((c) => c.startsWith('GET /zones/') && c.includes('/workers/routes?page=')).length).toBe(0)
    scripts.set(page.accounts[0]!.account_id, [{ id: 'shortlink', modified_on: '2026-11-21T10:00:00Z' }])
    await inDb((sql) => sql.exec('UPDATE cf_accounts SET queued = 1'))
    await drain()
    page = await (await call('/api/admin/cfworkers', { cookie })).json<WorkersPage>()
    expect(page.workers.map((w) => w.name)).toEqual(['shortlink'])
  })

  it('reads a Worker’s details live: deployment, versions, settings, cron, repository, builds', async () => {
    const { cookie, pribadi } = await setup()
    const detail = await (await call(`/api/admin/cfworkers/${pribadi}/shortlink`, { cookie })).json<WorkerDetail>()
    expect(detail).toMatchObject({
      name: 'shortlink', workers_dev: 'https://shortlink.contoh.workers.dev', canCi: true, errors: [], rawTriggers: null, schedules: ['0 * * * *'],
      repo: { url: 'https://github.com/contoh/shortlink', branch: 'main' },
      deployment: { author_email: 'dev@contoh.id', source: 'wrangler', message: 'rilis 1.2', versions: [{ version_id: 'v2', percentage: 100 }] },
      versions: [{ id: 'v2', number: 2, source: 'wrangler' }],
      settings: { compatibility_date: '2026-01-01', compatibility_flags: ['nodejs_compat'], placement: 'smart', observability: true, bindings: [{ type: 'kv_namespace', name: 'LINKS' }] },
      builds: [{ id: 'b1', outcome: 'success', branch: 'main', commit: 'abc1234' }],
    })
    expect((await call(`/api/admin/cfworkers/${pribadi}/nope`, { cookie })).status).toBe(404)
  })

  it('shows the raw triggers when no repository can be read from them, and no builds without Workers CI', async () => {
    triggers = [{ something: 'else' }]
    const { cookie, pribadi } = await setup()
    const detail = await (await call(`/api/admin/cfworkers/${pribadi}/shortlink`, { cookie })).json<WorkerDetail>()
    expect(detail.repo).toBe(null)
    expect(detail.rawTriggers).toEqual([{ something: 'else' }])
    await inDb((sql) => sql.exec(`UPDATE cf_accounts SET perms = '["zone","workers"]'`))
    const without = await (await call(`/api/admin/cfworkers/${pribadi}/shortlink`, { cookie })).json<WorkerDetail>()
    expect(without).toMatchObject({ canCi: false, builds: null, rawTriggers: null })
  })

  it('is admin only', async () => {
    expect((await call('/api/admin/cfworkers')).status).toBe(401)
  })
})
