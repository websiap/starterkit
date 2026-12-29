import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ActivityPage, Perm } from '@/features/cf/contract'
import { PERMS } from '@/features/cf/contract'
import { cfId, fail, fakeCloudflare, ok, tokenValue } from '@/features/cf/fake-cloudflare'
import type { CheckResult, HostnameRow, Plan, SaveResult, Tunnel, TunnelConfig } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const stub = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(stub(), (_, state) => fn(state.storage.sql))
const T1 = '6f2a9c1e-0b4d-4e8a-9c3f-1d2e3f4a5b6c', T2 = '5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b', OTHER = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const target = (t: string) => `${t}.cfargotunnel.com`

type Rec = { id: string; type: string; name: string; content: string; proxied: boolean; ttl: number }
type Cfg = { version: number; config: { ingress: Record<string, unknown>[]; [k: string]: unknown } }
let fake: ReturnType<typeof fakeCloudflare>
let records: Map<string, Rec[]>
let configs: Map<string, Cfg>
let tunnels: { id: string; name: string; account: string; remote: boolean }[]
let puts: unknown[]
let n: number
/** What happens to a DNS call: 'refused' (400) and 'down' (502) change nothing, 'lost' applies it and then answers 502. */
let fault: (method: string, path: string) => 'refused' | 'down' | 'lost' | null
/** The names that had a record and were left with none by a DNS write. */
let emptied: string[]

beforeEach(() => {
  fake = fakeCloudflare()
  records = new Map(); configs = new Map(); tunnels = []; puts = []; n = 0; fault = () => null; emptied = []
  fake.route((method, path, query, t, body) => {
    let m = path.match(/^\/accounts\/([0-9a-f]{32})\/cfd_tunnel(?:\/([0-9a-f-]{36})(\/configurations)?)?$/)
    if (m) {
      const [, account, id, configuration] = m as unknown as [string, string, string?, string?]
      if (!fake.can(t, account, 'tunnel')) return fail(403, 'Authentication error')
      const mine = tunnels.filter((x) => x.account === account)
      const view = (x: typeof tunnels[number]) => ({ id: x.id, name: x.name, status: 'healthy', connections: [{}, {}], remote_config: x.remote, config_src: x.remote ? 'cloudflare' : 'local' })
      if (!id) return fake.page(mine.map(view), query)
      const tunnel = mine.find((x) => x.id === id)
      if (!tunnel) return fail(404, 'Tunnel not found')
      if (!configuration) return ok(view(tunnel))
      if (method === 'GET') return configs.has(id) ? ok({ tunnel_id: id, ...configs.get(id) }) : fail(404, 'Configuration not found')
      if (method === 'PUT') {
        puts.push(body)
        const cfg = { version: (configs.get(id)?.version ?? 0) + 1, config: (body as Cfg).config }
        configs.set(id, cfg)
        return ok({ tunnel_id: id, ...cfg })
      }
    }
    m = path.match(/^\/zones\/([0-9a-f]{32})\/dns_records(?:\/([0-9a-f]{32}|batch))?$/)
    if (!m) return null
    const broken = fault(method, path)
    if (broken === 'refused') return fail(400, 'Invalid request')
    if (broken === 'down') return fail(502, 'Bad gateway')
    const [, zone, id] = m as unknown as [string, string, string?]
    if (!fake.can(t, fake.zoneAccount(zone)!, 'dns')) return fail(403, 'Authentication error')
    const list = records.get(zone) ?? []
    records.set(zone, list)
    if (method === 'GET') return fake.page(list.filter((r) => !query.get('name') || r.name === query.get('name')), query)
    // Like Cloudflare: a batch is one transaction (deletes, patches, posts), and a CNAME stands alone at its name.
    type Batch = { deletes?: { id: string }[]; patches?: Rec[]; posts?: Rec[] }
    const batch: Batch | null = id === 'batch' ? body as Batch : method === 'POST' ? { posts: [body as Rec] }
      : method === 'PATCH' ? { patches: [{ ...body as Rec, id: id! }] } : method === 'DELETE' ? { deletes: [{ id: id! }] } : null
    if (!batch) return null
    const next = list.map((r) => ({ ...r }))
    const done = { deletes: [] as Rec[], patches: [] as Rec[], posts: [] as Rec[] }
    for (const { id: gone } of batch.deletes ?? []) {
      const at = next.findIndex((r) => r.id === gone)
      if (at < 0) return fail(404, 'Record does not exist.')
      done.deletes.push(...next.splice(at, 1))
    }
    for (const patch of batch.patches ?? []) {
      const found = next.find((r) => r.id === patch.id)
      if (!found) return fail(404, 'Record does not exist.')
      done.patches.push(Object.assign(found, patch))
    }
    for (const post of batch.posts ?? []) {
      if (next.some((r) => r.name === post.name && (r.type === 'CNAME' || post.type === 'CNAME'))) return fail(400, 'A record with that host already exists.')
      const made = { ...post, id: cfId(`n${++n}`) }
      next.push(made); done.posts.push(made)
    }
    emptied.push(...new Set(list.map((r) => r.name).filter((name) => !next.some((r) => r.name === name))))
    records.set(zone, next)
    if (broken === 'lost') return fail(502, 'Bad gateway')
    return ok(id === 'batch' ? done : method === 'DELETE' ? { id } : (done.posts[0] ?? done.patches[0]))
  })
})
afterEach(() => fake.restore())

const rec = (zone: string, type: string, name: string, content: string) => {
  const list = records.get(zone) ?? []
  list.push({ id: cfId(`r${++n}`), type, name, content, proxied: true, ttl: 1 })
  records.set(zone, list)
}
const cnames = (zone: string) => (records.get(zone) ?? []).map((r) => `${r.type} ${r.name} ${r.content === target(T1) ? 'T1' : r.content}`).sort()

async function setup(perms: Perm[] = [...PERMS]) {
  const { cookie } = await bootstrapAdmin()
  const account = fake.account('Pribadi'), other = fake.account('Toko')
  const zone = fake.zone(account, 'contoh.my.id'), otherZone = fake.zone(other, 'toko.id')
  tunnels = [{ id: T1, name: 'homelab', account, remote: true }, { id: T2, name: 'server-klinik', account, remote: false }]
  configs.set(T1, { version: 7, config: { 'warp-routing': { enabled: true }, ingress: [
    { hostname: 'nas.contoh.my.id', service: 'http://192.168.1.10:5000', originRequest: { noTLSVerify: true } },
    { hostname: 'app.contoh.my.id', path: '/admin/*', service: 'http://localhost:4000' },
    { hostname: 'app.contoh.my.id', service: 'http://localhost:5173' },
    { hostname: 'lama.contoh.my.id', service: 'http://localhost:9000' },
    { hostname: 'luar.contoh.my.id', service: 'http://localhost:9001' },
    { service: 'http_status:404' },
  ] } })
  rec(zone, 'CNAME', 'nas.contoh.my.id', target(T1))
  rec(zone, 'CNAME', 'app.contoh.my.id', target(T1))
  rec(zone, 'CNAME', 'lama.contoh.my.id', target(T1))
  rec(zone, 'CNAME', 'luar.contoh.my.id', target(OTHER)) // repointed by hand to another tunnel
  rec(zone, 'A', 'web.contoh.my.id', '203.0.113.10')
  fake.token({ value: tokenValue('p'), accounts: [account, other], perms })
  expect((await call('/api/admin/cf/tokens', { method: 'POST', cookie, body: { label: 'Pribadi', token: tokenValue('p') } })).status).toBe(201)
  for (let i = 0; i < 10 && await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cf_accounts WHERE queued = 1').one().n); i++) await runDurableObjectAlarm(stub())
  return { cookie, account, other, zone, otherZone, url: `/api/admin/cftunnel/${account}/${T1}` }
}

const editorInput = (cfg: TunnelConfig, change: (rules: TunnelConfig['ingress']) => TunnelConfig['ingress'], manageDns = true) =>
  ({ version: cfg.version, ingress: change(cfg.ingress.map((r) => ({ ...r }))), catchAll: cfg.catchAll, manageDns })

describe('tunnel snapshot', () => {
  it('syncs tunnels and their ingress hostnames, marking local tunnels and hostnames outside the account’s zones', async () => {
    const { cookie } = await setup()
    const list = await (await call('/api/admin/cftunnel/tunnels', { cookie })).json<Tunnel[]>()
    expect(list.map((t) => [t.name, t.managed, t.version, t.routes, t.conns])).toEqual([['homelab', 'remote', 7, 5, 2], ['server-klinik', 'local', null, 0, 2]])
    configs.get(T1)!.config.ingress.unshift({ hostname: 'x.lain.id', service: 'http://localhost:1' })
    await inDb((sql) => sql.exec('UPDATE cf_accounts SET queued = 1'))
    tunnels = tunnels.filter((t) => t.id === T1)
    for (let i = 0; i < 5; i++) await runDurableObjectAlarm(stub())
    const hosts = await (await call('/api/admin/cftunnel/hostnames', { cookie })).json<HostnameRow[]>()
    expect(hosts.map((h) => [h.hostname, h.path, h.in_zone])).toEqual([
      ['app.contoh.my.id', '', true], ['app.contoh.my.id', '/admin/*', true], ['lama.contoh.my.id', '', true], ['luar.contoh.my.id', '', true], ['nas.contoh.my.id', '', true], ['x.lain.id', '', false],
    ])
    expect((await (await call('/api/admin/cftunnel/tunnels', { cookie })).json<Tunnel[]>()).map((t) => t.name)).toEqual(['homelab'])
  })
})

describe('tunnel editor', () => {
  it('reads the configuration live, keeping fields it does not edit, and makes local tunnels read-only', async () => {
    const s = await setup()
    const cfg = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
    expect(cfg).toMatchObject({ version: 7, canEdit: true, reason: null, canDns: true, autoDns: true, catchAll: { service: 'http_status:404' } })
    expect(cfg.ingress[0]).toEqual({ hostname: 'nas.contoh.my.id', path: '', service: 'http://192.168.1.10:5000', extra: { originRequest: { noTLSVerify: true } } })
    expect(cfg.zones.map((z) => z.name)).toEqual(['contoh.my.id'])
    const local = await (await call(`/api/admin/cftunnel/${s.account}/${T2}`, { cookie: s.cookie })).json<TunnelConfig>()
    expect(local).toMatchObject({ canEdit: false, ingress: [] })
    expect(local.reason).toContain('lokal')
    expect((await call(`/api/admin/cftunnel/${s.other}/${T1}`, { cookie: s.cookie })).status).toBe(404)
  })

  it('previews route and DNS changes without writing anything', async () => {
    const s = await setup()
    const cfg = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
    const input = editorInput(cfg, (rules) => [
      ...rules.filter((r) => r.hostname !== 'lama.contoh.my.id' && r.hostname !== 'luar.contoh.my.id').map((r) => (r.hostname === 'nas.contoh.my.id' ? { ...r, service: 'http://192.168.1.10:5001' } : r)),
      { hostname: 'baru.contoh.my.id', path: '', service: 'http://localhost:8080' },
      { hostname: 'web.contoh.my.id', path: '', service: 'http://localhost:8081' },
    ])
    const plan = await (await call(`${s.url}/preview`, { method: 'POST', cookie: s.cookie, body: input })).json<Plan>()
    expect(plan.added.map((r) => r.hostname)).toEqual(['baru.contoh.my.id', 'web.contoh.my.id'])
    expect(plan.removed.map((r) => r.hostname)).toEqual(['lama.contoh.my.id', 'luar.contoh.my.id'])
    expect(plan.changed.map((c) => c.after.service)).toEqual(['http://192.168.1.10:5001'])
    expect(plan.dns.map((d) => [d.op, d.hostname, d.current])).toEqual([
      ['create', 'baru.contoh.my.id', null],
      ['repoint', 'web.contoh.my.id', 'A 203.0.113.10'],
      ['delete', 'lama.contoh.my.id', `CNAME ${target(T1)}`],
      ['skip', 'luar.contoh.my.id', `CNAME ${target(OTHER)}`],
    ])
    expect(puts).toEqual([])
    expect(cnames(s.zone)).toContain('A web.contoh.my.id 203.0.113.10')
  })

  it('saves the whole ingress with untouched fields, reconciles DNS, updates both snapshots, and logs it all', async () => {
    const s = await setup()
    const cfg = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
    const input = editorInput(cfg, (rules) => [
      ...rules.filter((r) => r.hostname !== 'lama.contoh.my.id' && r.hostname !== 'luar.contoh.my.id'),
      { hostname: 'baru.contoh.my.id', path: '', service: 'http://localhost:8080' },
      { hostname: 'web.contoh.my.id', path: '', service: 'http://localhost:8081' },
    ])
    const response = await call(s.url, { method: 'PUT', cookie: s.cookie, body: input })
    expect(response.status).toBe(200)
    const result = await response.json<SaveResult>()
    expect(result.version).toBe(8)
    expect(result.dns.map((d) => [d.op, d.done, d.error])).toEqual([['create', true, null], ['repoint', true, null], ['delete', true, null], ['skip', true, null]])
    expect(puts).toEqual([{ config: { 'warp-routing': { enabled: true }, ingress: [
      { hostname: 'nas.contoh.my.id', service: 'http://192.168.1.10:5000', originRequest: { noTLSVerify: true } },
      { hostname: 'app.contoh.my.id', path: '/admin/*', service: 'http://localhost:4000' },
      { hostname: 'app.contoh.my.id', service: 'http://localhost:5173' },
      { hostname: 'baru.contoh.my.id', service: 'http://localhost:8080' },
      { hostname: 'web.contoh.my.id', service: 'http://localhost:8081' },
      { service: 'http_status:404' },
    ] } }])
    expect(cnames(s.zone)).toEqual([
      'CNAME app.contoh.my.id T1', 'CNAME baru.contoh.my.id T1', `CNAME luar.contoh.my.id ${target(OTHER)}`, 'CNAME nas.contoh.my.id T1', 'CNAME web.contoh.my.id T1',
    ])
    const dnsSnapshot = await inDb((sql) => sql.exec<{ name: string; type: string }>(`SELECT name, type FROM cfdns_records WHERE name IN ('baru.contoh.my.id', 'web.contoh.my.id', 'lama.contoh.my.id') ORDER BY name`).toArray())
    expect(dnsSnapshot).toEqual([{ name: 'baru.contoh.my.id', type: 'CNAME' }, { name: 'web.contoh.my.id', type: 'CNAME' }])
    const routes = await inDb((sql) => sql.exec<{ hostname: string }>(`SELECT hostname FROM cftunnel_routes WHERE tunnel_id = ? ORDER BY position`, T1).toArray().map((r) => r.hostname))
    expect(routes).toEqual(['nas.contoh.my.id', 'app.contoh.my.id', 'app.contoh.my.id', 'baru.contoh.my.id', 'web.contoh.my.id'])
    const log = await (await call('/api/admin/cf/activity', { cookie: s.cookie })).json<ActivityPage>()
    expect(log.items.slice(0, 4).map((l) => [l.kind, l.action, l.target])).toEqual([
      ['dns', 'Hapus record (tunnel homelab)', 'lama.contoh.my.id'],
      ['dns', 'Ubah record (tunnel homelab)', 'web.contoh.my.id'],
      ['dns', 'Buat record (tunnel homelab)', 'baru.contoh.my.id'],
      ['tunnel', 'Simpan ingress', 'homelab'],
    ])
    expect(log.items[3]!.after).toContain('baru.contoh.my.id → http://localhost:8080')
  })

  describe('a hostname that already has records', () => {
    const NAME = 'web.contoh.my.id'
    const at = (zone: string) => (records.get(zone) ?? []).filter((r) => r.name === NAME).map((r) => `${r.type} ${r.content === target(T1) ? 'T1' : r.content}`)
    const snapshot = () => inDb((sql) => sql.exec<{ type: string; content: string }>('SELECT type, content FROM cfdns_records WHERE name = ? ORDER BY type', NAME).toArray().map((r) => `${r.type} ${r.content === target(T1) ? 'T1' : r.content}`))
    /** Saves `web` into the tunnel (all other routes stay), with `before` run after the page was opened. */
    async function point(before: (s: Awaited<ReturnType<typeof setup>>) => void = () => {}) {
      const s = await setup()
      const cfg = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
      before(s)
      const response = await call(s.url, { method: 'PUT', cookie: s.cookie, body: editorInput(cfg, (r) => [...r, { hostname: NAME, path: '', service: 'http://localhost:8081' }]) })
      expect(response.status).toBe(200)
      const { dns } = await response.json<SaveResult>()
      const log = (await (await call('/api/admin/cf/activity', { cookie: s.cookie })).json<ActivityPage>()).items
      return { ...s, dns: dns[0]!, log: log.find((l) => l.kind === 'dns')! }
    }
    const batchFails = (how: 'refused' | 'down' | 'lost') => { fault = (method, path) => (method === 'POST' && path.endsWith('/batch') ? how : null) }

    it('swaps all its A and AAAA records for the CNAME in one call', async () => {
      const s = await point(({ zone }) => rec(zone, 'AAAA', NAME, '2001:db8::1'))
      expect(s.dns).toMatchObject({ op: 'repoint', done: true, error: null, current: 'A 203.0.113.10, AAAA 2001:db8::1' })
      expect(fake.calls.filter((c) => c.includes('dns_records') && !c.startsWith('GET'))).toEqual([`POST /zones/${s.zone}/dns_records/batch`])
      expect(at(s.zone)).toEqual(['CNAME T1'])
      expect(emptied).toEqual([])
      expect(await snapshot()).toEqual(['CNAME T1'])
      expect(s.log).toMatchObject({ action: 'Ubah record (tunnel homelab)', before: 'A 203.0.113.10, AAAA 2001:db8::1', after: `CNAME ${NAME} → ${target(T1)} · proxied` })
    })

    it('changes a CNAME that points elsewhere in place', async () => {
      const s = await point(({ zone }) => records.set(zone, records.get(zone)!.map((r) => (r.name === NAME ? { ...r, type: 'CNAME', content: 'lain.example' } : r))))
      expect(s.dns).toMatchObject({ op: 'repoint', done: true, current: 'CNAME lain.example' })
      expect(at(s.zone)).toEqual(['CNAME T1'])
      expect(await snapshot()).toEqual(['CNAME T1'])
    })

    it('keeps the old record when making the CNAME fails after the delete', async () => {
      const s = await point(({ zone }) => rec(zone, 'NS', NAME, 'ns1.example.net')) // Cloudflare refuses the CNAME next to it
      expect(s.dns).toMatchObject({ op: 'repoint', done: false })
      expect(s.dns.error).toContain('already exists')
      expect(s.dns.error).toContain('Record lama tidak berubah: A 203.0.113.10.')
      expect(at(s.zone)).toEqual(['A 203.0.113.10', 'NS ns1.example.net'])
      expect(emptied).toEqual([])
      expect(await snapshot()).toEqual(['A 203.0.113.10'])
      expect(s.log).toMatchObject({ action: 'Ubah record gagal (tunnel homelab)', before: 'A 203.0.113.10', after: s.dns.error })
      expect(configs.get(T1)!.version).toBe(8) // the ingress stays saved
    })

    it('says so and keeps the snapshot when Cloudflare is down for the change', async () => {
      const s = await point(() => batchFails('down'))
      expect(s.dns).toMatchObject({ done: false })
      expect(s.dns.error).toContain('Record lama tidak berubah')
      expect(at(s.zone)).toEqual(['A 203.0.113.10'])
      expect(await snapshot()).toEqual(['A 203.0.113.10'])
    })

    it('counts the change as made when only its answer was lost', async () => {
      const s = await point(() => batchFails('lost'))
      expect(s.dns).toMatchObject({ done: true, error: null })
      expect(at(s.zone)).toEqual(['CNAME T1'])
      expect(await snapshot()).toEqual(['CNAME T1'])
      expect(s.log).toMatchObject({ action: 'Ubah record (tunnel homelab)', before: 'A 203.0.113.10', after: `CNAME ${NAME} → ${target(T1)} · proxied` })
    })

    it.each([['down', 'tidak bisa dibaca'], ['refused', 'Record DNS tidak diubah']] as const)('says what is known when it cannot read the record after the change was %s', async (how, text) => {
      let tried = false
      const s = await point(() => { fault = (method, path) => (method === 'POST' && path.endsWith('/batch') ? (tried = true, how) : tried ? 'down' : null) })
      expect(s.dns).toMatchObject({ done: false })
      expect(s.dns.error).toContain(text)
      expect(await snapshot()).toEqual(['A 203.0.113.10'])
      expect(s.log.action).toBe('Ubah record gagal (tunnel homelab)')
    })
  })

  it('follows Cloudflare when a create or a delete answers with an error', async () => {
    const s = await setup()
    const save = async (how: 'down' | 'lost', change: (rules: TunnelConfig['ingress']) => TunnelConfig['ingress']) => {
      const cfg = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
      fault = (method) => (method === 'GET' ? null : how)
      return (await (await call(s.url, { method: 'PUT', cookie: s.cookie, body: editorInput(cfg, change) })).json<SaveResult>()).dns[0]!
    }
    const known = (name: string) => inDb((sql) => sql.exec('SELECT 1 FROM cfdns_records WHERE name = ?', name).toArray().length)
    const without = (name: string) => (rules: TunnelConfig['ingress']) => rules.filter((r) => r.hostname !== name)
    const add = (hostname: string) => (rules: TunnelConfig['ingress']) => [...rules, { hostname, path: '', service: 'http://localhost:1' }]

    const failed = await save('down', without('lama.contoh.my.id'))
    expect(failed).toMatchObject({ op: 'delete', done: false })
    expect(failed.error).toContain('Record lama tidak berubah')
    expect(await known('lama.contoh.my.id')).toBe(1)
    expect(await save('lost', without('nas.contoh.my.id'))).toMatchObject({ op: 'delete', done: true, error: null })
    expect(await known('nas.contoh.my.id')).toBe(0)

    const missing = await save('down', add('satu.contoh.my.id'))
    expect(missing).toMatchObject({ op: 'create', done: false })
    expect(missing.error).toContain('tidak punya record DNS')
    expect(await known('satu.contoh.my.id')).toBe(0)
    expect(await save('lost', add('dua.contoh.my.id'))).toMatchObject({ op: 'create', done: true, error: null })
    expect(await known('dua.contoh.my.id')).toBe(1)
  })

  it('refuses a save when the configuration changed meanwhile, and writes nothing', async () => {
    const s = await setup()
    const cfg = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
    configs.get(T1)!.version = 9 // someone saved in the dashboard
    const response = await call(s.url, { method: 'PUT', cookie: s.cookie, body: editorInput(cfg, (r) => r.slice(1)) })
    expect(response.status).toBe(409)
    expect((await response.json<{ error: string }>()).error).toContain('versi 7 → 9')
    expect(puts).toEqual([])
  })

  it('refuses hostnames outside the account, DNS without permission, too many DNS changes, a local tunnel, and bad input', async () => {
    const s = await setup()
    const cfg = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
    const save = (body: unknown, url = s.url) => call(url, { method: 'PUT', cookie: s.cookie, body })
    expect((await save(editorInput(cfg, (r) => [...r, { hostname: 'shop.toko.id', path: '', service: 'http://localhost:1' }]))).status).toBe(422)
    const many = editorInput(cfg, (r) => [...r, ...Array.from({ length: 11 }, (_, i) => ({ hostname: `h${i}.contoh.my.id`, path: '', service: 'http://localhost:1' }))])
    expect((await save(many)).status).toBe(422)
    expect((await save({ ...many, manageDns: false })).status).toBe(200) // without DNS, no limit
    expect((await save(editorInput(cfg, (r) => [...r, { hostname: 'x.contoh.my.id', path: '', service: 'ftp://nope' }]))).status).toBe(400)
    expect((await save(editorInput(cfg, (r) => [...r, r[0]!]))).status).toBe(400)
    expect((await save({ version: null, ingress: [], catchAll: { service: 'http_status:404' }, manageDns: false }, `/api/admin/cftunnel/${s.account}/${T2}`)).status).toBe(409)
    await inDb((sql) => sql.exec(`UPDATE cf_accounts SET perms = '["zone","tunnel"]'`))
    const fresh = await (await call(s.url, { cookie: s.cookie })).json<TunnelConfig>()
    expect(fresh).toMatchObject({ canDns: false, autoDns: false })
    expect((await save(editorInput(fresh, (r) => r.slice(1)))).status).toBe(403)
    expect((await save(editorInput(fresh, (r) => r.slice(1), false))).status).toBe(200)
  })
})

describe('status check', () => {
  it('probes only hostnames the snapshot knows, and reports status, latency, colo, and failures', async () => {
    const s = await setup()
    fake.site('nas.contoh.my.id', () => new Response('ok', { status: 200, headers: { 'cf-ray': '8f1a2b3c4d5e6f70-CGK' } }))
    fake.site('app.contoh.my.id', () => new Response('', { status: 530 }))
    const response = await call('/api/admin/cftunnel/check', { method: 'POST', cookie: s.cookie, body: { hostnames: ['nas.contoh.my.id', 'app.contoh.my.id', 'lama.contoh.my.id', 'example.com'] } })
    const results = await response.json<CheckResult[]>()
    expect(results.map((r) => [r.hostname, r.online, r.status, r.colo, r.error])).toEqual([
      ['nas.contoh.my.id', true, 200, 'CGK', null],
      ['app.contoh.my.id', false, 530, null, null],
      ['lama.contoh.my.id', false, null, null, 'Tidak bisa dihubungi.'],
    ])
    expect((await call('/api/admin/cftunnel/check', { method: 'POST', cookie: s.cookie, body: { hostnames: Array(9).fill('a.b') } })).status).toBe(400)
  })
})
