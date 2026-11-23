import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ActivityPage, Perm, Token } from '@/features/cf/contract'
import { PERMS } from '@/features/cf/contract'
import { cfId, fail, fakeCloudflare, ok, tokenValue } from '@/features/cf/fake-cloudflare'
import { SYNC_BUDGET } from '@/features/cf/sync'
import type { DnsRecord, DnsZone, RecordHit, ZoneRecords } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const stub = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(stub(), (_, state) => fn(state.storage.sql))
const TUNNEL = '6f2a9c1e-0b4d-4e8a-9c3f-1d2e3f4a5b6c'

type Rec = { id: string; type: string; name: string; content: string; proxied: boolean; ttl: number; priority?: number }
let fake: ReturnType<typeof fakeCloudflare>
let records: Map<string, Rec[]>
let nextId: number
let workers: { hostname: string; service: string; account: string }[]

beforeEach(() => {
  fake = fakeCloudflare()
  records = new Map()
  nextId = 0
  workers = []
  // DNS endpoints of the fake: list (paged), get, create, change, delete; and Worker custom domains.
  fake.route((method, path, query, t, body) => {
    const m = path.match(/^\/zones\/([0-9a-f]{32})\/dns_records(?:\/([0-9a-f]{32}))?$/)
    if (!m) {
      const w = path.match(/^\/accounts\/([0-9a-f]{32})\/workers\/domains$/)
      return w ? (fake.can(t, w[1]!, 'workers') ? ok(workers.filter((d) => d.account === w[1]).map(({ hostname, service }) => ({ hostname, service }))) : fail(403, 'Authentication error')) : null
    }
    const [, zone, id] = m as unknown as [string, string, string | undefined]
    const account = fake.zoneAccount(zone)
    if (!account || !fake.can(t, account, 'dns')) return fail(403, 'Authentication error')
    const list = records.get(zone) ?? []
    records.set(zone, list)
    const found = id ? list.find((r) => r.id === id) : undefined
    if (id && !found) return fail(404, 'Record does not exist.')
    if (method === 'GET') return id ? ok(found) : fake.page(list, query)
    if (method === 'DELETE') { list.splice(list.indexOf(found!), 1); return ok({ id }) }
    const b = body as Record<string, unknown>
    if (method === 'POST') {
      if (list.some((r) => r.name === b.name && ['A', 'AAAA', 'CNAME'].includes(r.type) && b.type === 'CNAME')) return fail(400, 'An A, AAAA, or CNAME record with that host already exists.')
      const rec = { id: cfId(`rec${++nextId}`), type: String(b.type), name: String(b.name), content: String(b.content ?? ''), proxied: !!b.proxied, ttl: Number(b.ttl), priority: b.priority as number | undefined }
      list.push(rec)
      return ok(rec)
    }
    if (method === 'PATCH') { Object.assign(found!, { name: b.name, content: b.content, proxied: !!b.proxied, ttl: b.ttl }); return ok(found) }
    return null
  })
})
afterEach(() => fake.restore())

const rec = (zone: string, type: string, name: string, content: string, extra: Partial<Rec> = {}) => {
  const list = records.get(zone) ?? []
  list.push({ id: cfId(`r${++nextId}`), type, name, content, proxied: false, ttl: 1, ...extra })
  records.set(zone, list)
}

async function setup(perms: Perm[] = [...PERMS]) {
  const { cookie } = await bootstrapAdmin()
  const pribadi = fake.account('Pribadi'), toko = fake.account('Toko')
  const z1 = fake.zone(pribadi, 'contoh.my.id'), z2 = fake.zone(toko, 'toko.id')
  rec(z1, 'A', 'contoh.my.id', '203.0.113.10', { proxied: true })
  rec(z1, 'CNAME', 'nas.contoh.my.id', `${TUNNEL}.cfargotunnel.com`, { proxied: true })
  rec(z1, 'AAAA', 'links.contoh.my.id', '100::', { proxied: true })
  rec(z2, 'A', 'toko.id', '198.51.100.24')
  rec(z2, 'MX', 'toko.id', 'route1.mx.cloudflare.net', { priority: 10 })
  workers = [{ hostname: 'links.contoh.my.id', service: 'shortlink', account: pribadi }]
  fake.token({ value: tokenValue('p'), accounts: [pribadi, toko], perms })
  const added = await call('/api/admin/cf/tokens', { method: 'POST', cookie, body: { label: 'Pribadi', token: tokenValue('p') } })
  expect(added.status).toBe(201)
  return { cookie, pribadi, toko, z1, z2 }
}

const drain = async () => { for (let i = 0; i < 20 && await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cf_accounts WHERE queued = 1').one().n); i++) await runDurableObjectAlarm(stub()) }
const snapshot = () => inDb((sql) => sql.exec<{ name: string; type: string }>('SELECT name, type FROM cfdns_records ORDER BY name, type').toArray())

describe('DNS sync', () => {
  it('fills the record snapshot zone by zone, with Worker domains, and search finds names and contents across accounts', async () => {
    const { cookie } = await setup()
    await drain()
    expect((await snapshot()).map((r) => r.name)).toEqual(['contoh.my.id', 'links.contoh.my.id', 'nas.contoh.my.id', 'toko.id', 'toko.id'])
    const hits = await (await call('/api/admin/cfdns/search?q=198.51.100', { cookie })).json<RecordHit[]>()
    expect(hits.map((h) => [h.name, h.zone_name, h.account_name])).toEqual([['toko.id', 'toko.id', 'Toko']])
    expect((await (await call('/api/admin/cfdns/search?q=contoh', { cookie })).json<RecordHit[]>()).length).toBe(3)
    expect((await call('/api/admin/cfdns/search?q=x', { cookie })).status).toBe(400)
    const zones = await (await call('/api/admin/cfdns/zones', { cookie })).json<DnsZone[]>()
    expect(zones.map((z) => [z.name, z.records, z.canEdit])).toEqual([['contoh.my.id', 3, true], ['toko.id', 2, true]])
    const tokens = await (await call('/api/admin/cf/tokens', { cookie })).json<Token[]>()
    expect(tokens[0]!.accounts.map((a) => a.sync_status)).toEqual(['ok', 'ok'])
  })

  it('keeps records through a rescan and drops those of a zone gone from Cloudflare', async () => {
    const { z1 } = await setup()
    await drain()
    await inDb((sql) => sql.exec('UPDATE cf_accounts SET queued = 1'))
    fake.removeZone('toko.id')
    await drain()
    expect((await snapshot()).map((r) => r.name)).toEqual(['contoh.my.id', 'links.contoh.my.id', 'nas.contoh.my.id'])
    expect(await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cfdns_records WHERE zone_id = ?', z1).one().n)).toBe(3)
  })

  it('spreads many zones over several alarm runs, each within the call budget', async () => {
    const { cookie } = await bootstrapAdmin()
    const big = fake.account('Besar')
    for (let i = 0; i < 90; i++) rec(fake.zone(big, `d${i}.contoh.id`), 'A', `d${i}.contoh.id`, '192.0.2.1')
    fake.token({ value: tokenValue('b'), accounts: [big], perms: [...PERMS] })
    await call('/api/admin/cf/tokens', { method: 'POST', cookie, body: { label: 'Besar', token: tokenValue('b') } })
    let runs = 0
    for (; runs < 10; runs++) {
      fake.calls.length = 0
      await runDurableObjectAlarm(stub())
      expect(fake.calls.length).toBeLessThanOrEqual(SYNC_BUDGET)
      if (!await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cf_accounts WHERE queued = 1').one().n)) break
    }
    expect(runs).toBeGreaterThanOrEqual(2)
    expect((await snapshot()).length).toBe(90)
  })

  it('marks the sync partial when the token cannot read DNS', async () => {
    const { cookie } = await setup(['zone', 'account', 'tunnel'])
    await drain()
    const tokens = await (await call('/api/admin/cf/tokens', { cookie })).json<Token[]>()
    expect(tokens[0]!.accounts.map((a) => [a.sync_status, a.sync_error])).toEqual([['partial', 'DNS: token kurang izin'], ['partial', 'DNS: token kurang izin']])
    expect(await snapshot()).toEqual([])
  })
})

describe('DNS records, live', () => {
  const base = (s: { pribadi: string; z1: string }) => `/api/admin/cfdns/${s.pribadi}/${s.z1}/records`

  it('lists a zone live, marking tunnel CNAMEs and Worker domains, and only for the zone’s own account', async () => {
    const s = await setup()
    await drain()
    const page = await (await call(base(s), { cookie: s.cookie })).json<ZoneRecords>()
    expect(page.zone).toMatchObject({ name: 'contoh.my.id', account_name: 'Pribadi' })
    const byName = Object.fromEntries(page.records.map((r) => [r.name, r]))
    expect(byName['nas.contoh.my.id']!.tunnel).toBe(TUNNEL)
    expect(byName['links.contoh.my.id']!.worker).toBe('shortlink')
    expect(byName['contoh.my.id']!).toMatchObject({ tunnel: null, worker: null, proxied: true })
    expect((await call(`/api/admin/cfdns/${s.toko}/${s.z1}/records`, { cookie: s.cookie })).status).toBe(404)
    expect((await call(`/api/admin/cfdns/nope/${s.z1}/records`, { cookie: s.cookie })).status).toBe(404)
  })

  it('creates, changes, and deletes records on Cloudflare, updates the snapshot, and logs before and after', async () => {
    const s = await setup()
    await drain()
    const created = await call(base(s), { method: 'POST', cookie: s.cookie, body: { type: 'A', name: 'www', content: '203.0.113.20', ttl: 1, proxied: true } })
    expect(created.status).toBe(201)
    const record = await created.json<DnsRecord>()
    expect(record).toMatchObject({ name: 'www.contoh.my.id', content: '203.0.113.20', proxied: true })
    const changed = await call(`${base(s)}/${record.id}`, { method: 'PATCH', cookie: s.cookie, body: { type: 'A', name: 'www', content: '203.0.113.21', ttl: 300, proxied: false } })
    expect((await changed.json<DnsRecord>()).content).toBe('203.0.113.21')
    expect((await snapshot()).some((r) => r.name === 'www.contoh.my.id')).toBe(true)
    expect((await call(`${base(s)}/${record.id}`, { method: 'DELETE', cookie: s.cookie })).status).toBe(200)
    expect((await snapshot()).some((r) => r.name === 'www.contoh.my.id')).toBe(false)
    const log = await (await call('/api/admin/cf/activity?kind=dns', { cookie: s.cookie })).json<ActivityPage>()
    expect(log.items.map((l) => [l.action, l.before, l.after])).toEqual([
      ['Hapus record', 'A www.contoh.my.id → 203.0.113.21', null],
      ['Ubah record', 'A www.contoh.my.id → 203.0.113.20 · proxied', 'A www.contoh.my.id → 203.0.113.21'],
      ['Buat record', null, 'A www.contoh.my.id → 203.0.113.20 · proxied'],
    ])
    expect(log.items[0]!.account_name).toBe('Pribadi')
  })

  it('refuses a tunnel’s CNAME, a changed type, bad input, Cloudflare’s own refusals, and a token without DNS', async () => {
    const s = await setup()
    await drain()
    const page = await (await call(base(s), { cookie: s.cookie })).json<ZoneRecords>()
    const tunnel = page.records.find((r) => r.tunnel)!, apex = page.records.find((r) => r.name === 'contoh.my.id')!
    expect((await call(`${base(s)}/${tunnel.id}`, { method: 'DELETE', cookie: s.cookie })).status).toBe(409)
    expect((await call(`${base(s)}/${apex.id}`, { method: 'PATCH', cookie: s.cookie, body: { type: 'AAAA', name: '@', content: '2001:db8::1', ttl: 1 } })).status).toBe(422)
    expect((await call(base(s), { method: 'POST', cookie: s.cookie, body: { type: 'A', name: 'www', content: 'not-an-ip', ttl: 1 } })).status).toBe(400)
    const clash = await call(base(s), { method: 'POST', cookie: s.cookie, body: { type: 'CNAME', name: '@', content: 'x.example.com', ttl: 1 } })
    expect(clash.status).toBe(422)
    expect((await clash.json<{ error: string }>()).error).toContain('already exists')
    await inDb((sql) => sql.exec(`UPDATE cf_accounts SET perms = '["zone"]'`))
    expect((await call(base(s), { method: 'POST', cookie: s.cookie, body: { type: 'A', name: 'www', content: '203.0.113.20', ttl: 1 } })).status).toBe(403)
  })

  it('writes MX, SRV, and CAA with their own fields', async () => {
    const s = await setup()
    await drain()
    const bodies: unknown[] = []
    fake.route((method, path, _q, _t, body) => { if (method === 'POST' && path.endsWith('/dns_records')) bodies.push(body); return null })
    await call(base(s), { method: 'POST', cookie: s.cookie, body: { type: 'MX', name: '@', content: 'mx.contoh.my.id', ttl: 1, priority: 10 } })
    await call(base(s), { method: 'POST', cookie: s.cookie, body: { type: 'SRV', name: '_sip._tcp', ttl: 1, srv: { priority: 10, weight: 5, port: 5060, target: 'sip.contoh.my.id' } } })
    await call(base(s), { method: 'POST', cookie: s.cookie, body: { type: 'CAA', name: '@', ttl: 3600, caa: { flags: 0, tag: 'issue', value: 'letsencrypt.org' } } })
    expect(bodies).toEqual([
      { type: 'MX', name: 'contoh.my.id', ttl: 1, content: 'mx.contoh.my.id', priority: 10 },
      { type: 'SRV', name: '_sip._tcp.contoh.my.id', ttl: 1, data: { priority: 10, weight: 5, port: 5060, target: 'sip.contoh.my.id' } },
      { type: 'CAA', name: 'contoh.my.id', ttl: 3600, data: { flags: 0, tag: 'issue', value: 'letsencrypt.org' } },
    ])
  })
})
