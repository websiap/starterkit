import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Perm, Token } from '@/features/cf/contract'
import { PERMS } from '@/features/cf/contract'
import { cfId, fail, fakeCloudflare, ok, tokenValue } from '@/features/cf/fake-cloudflare'
import type { WorkersPage } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const stub = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(stub(), (_, state) => fn(state.storage.sql))

let fake: ReturnType<typeof fakeCloudflare>
let scripts: Map<string, { id: string; modified_on: string }[]>
let domains: Map<string, { hostname: string; service: string }[]>
let routes: Map<string, { id: string; pattern: string; script: string | null }[]>

beforeEach(() => {
  fake = fakeCloudflare()
  scripts = new Map(); domains = new Map(); routes = new Map()
  fake.route((method, path, query, t) => {
    if (method !== 'GET') return null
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
  scripts.set(pribadi, [{ id: 'shortlink', modified_on: '2026-11-20T10:00:00Z' }, { id: 'og-image', modified_on: '2026-10-02T10:00:00Z' }])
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
    expect(page.workers.map((w) => [w.name, w.domains, w.routes, w.modified_on])).toEqual([
      ['og-image', [], ['contoh.my.id/og/*'], '2026-10-02T10:00:00Z'],
      ['shortlink', ['links.contoh.my.id'], [], '2026-11-20T10:00:00Z'],
    ])
    expect(page.accounts.map((a) => [a.name, a.canRead, a.canRoutes])).toEqual([['Pribadi', true, true], ['Toko', false, false]])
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

  it('is admin only', async () => {
    expect((await call('/api/admin/cfworkers')).status).toBe(401)
  })
})
