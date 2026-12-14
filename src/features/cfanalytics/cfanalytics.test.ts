import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PERMS, type TokenResult } from '@/features/cf/contract'
import { cfId, fakeCloudflare, ok, tokenValue } from '@/features/cf/fake-cloudflare'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { maxQuotaShare, workerMaxShare, type AnalyticsPage, type RefreshAnalyticsResult } from './contract'
import { r2Class, usageReport, usageVariables } from './usage'

const stub = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(stub(), (_, state) => fn(state.storage.sql))
const ALL = [...PERMS]

let fake: ReturnType<typeof fakeCloudflare>
beforeEach(() => { fake = fakeCloudflare() })
afterEach(() => fake.restore())

describe('usage report aggregation', () => {
  it('computes UTC query variables, R2 classes, and aggregates Workers, DO, R2, AI, and Vectorize', () => {
    const vars = usageVariables('acc1', new Date('2026-12-14T10:30:00.000Z'))
    expect(vars).toMatchObject({ day: '2026-12-14', dayStart: '2026-12-14T00:00:00Z', monthStart: '2026-12-01T00:00:00Z', recent: '2026-12-13' })
    expect(r2Class('DeleteObject')).toBeNull()
    expect(r2Class('AbortMultipartUpload')).toBeNull()
    expect(r2Class('GetObject')).toBe('B')
    expect(r2Class('HeadBucket')).toBe('B')
    expect(r2Class('PutObject')).toBe('A')

    const report = usageReport(
      {
        workers: [
          { dimensions: { scriptName: 'api' }, sum: { requests: 85_000, errors: 12 }, quantiles: { cpuTimeP99: 4_500 } },
          { dimensions: { scriptName: 'web' }, sum: { requests: 10_000, errors: 0 }, quantiles: { cpuTimeP99: 1_200 } },
        ],
        doInvocations: [{ dimensions: { scriptName: 'api' }, sum: { requests: 20_000 } }],
        doPeriodic: [{ sum: { activeTime: 10_000_000, rowsRead: 500_000, rowsWritten: 2_500 } }],
        doStorage: [{ dimensions: { namespaceId: 'ns1' }, max: { storedBytes: 12_000_000 } }],
        r2Operations: [
          { dimensions: { bucketName: 'media', actionType: 'PutObject' }, sum: { requests: 5_000 } },
          { dimensions: { bucketName: 'media', actionType: 'GetObject' }, sum: { requests: 25_000 } },
          { dimensions: { bucketName: 'media', actionType: 'DeleteObject' }, sum: { requests: 1_000 } },
        ],
        r2Storage: [{ dimensions: { bucketName: 'media' }, max: { payloadSize: 50_000_000, metadataSize: 1_000 } }],
        ai: [{ sum: { totalNeurons: 2_000 } }],
        vectorizeQueries: [{ dimensions: { indexName: 'docs' }, sum: { queriedVectorDimensions: 100_000 } }],
        vectorizeStorage: [{ dimensions: { indexName: 'docs' }, max: { storedVectorDimensions: 50_000 } }],
      },
      { ns1: 'api' },
      vars,
      [],
    )

    expect(report.daily).toEqual({
      workerRequests: 95_000,
      workerErrors: 12,
      workerCpuP99Ms: 4.5,
      doRequests: 20_000,
      doGbSeconds: 1.28,
      doRowsRead: 500_000,
      doRowsWritten: 2_500,
      aiNeurons: 2_000,
    })
    expect(report.monthly).toEqual({ r2ClassA: 5_000, r2ClassB: 25_000, vectorizeQueried: 100_000 })
    expect(report.stored).toEqual({ doBytes: 12_000_000, r2Bytes: 50_001_000, vectorizeDimensions: 50_000 })
    expect(report.workers[0]).toEqual({ name: 'api', requests: 85_000, errors: 12, cpuP99Ms: 4.5, doRequests: 20_000, doBytes: 12_000_000 })
    expect(maxQuotaShare(report)).toBeCloseTo(0.95)
    expect(workerMaxShare(report.workers[0]!)).toBeCloseTo(0.85)

    // High CPU P99 (e.g. PBKDF2 login or cron burst) is a performance metric, not a consumable Free-plan quota.
    const burst = usageReport(
      { workers: [{ dimensions: { scriptName: 'auth' }, sum: { requests: 18, errors: 0 }, quantiles: { cpuTimeP99: 160_600 } }] },
      {},
      vars,
      [],
    )
    expect(burst.daily.workerCpuP99Ms).toBeCloseTo(160.6)
    expect(maxQuotaShare(burst)).toBeCloseTo(18 / 100_000)
    expect(workerMaxShare(burst.workers[0]!)).toBeCloseTo(18 / 100_000)
  })
})

describe('cfanalytics plugin sync and API', () => {
  it('syncs usage snapshots, sorts accounts by peak quota share, supports live refresh, and cascades on token delete', async () => {
    const { cookie } = await bootstrapAdmin()
    const busy = fake.account('Sibuk'), calm = fake.account('Tenang'), noPerm = fake.account('Tanpa Analytics')
    fake.zone(busy, 'sibuk.id'); fake.zone(calm, 'tenang.id'); fake.zone(noPerm, 'noperm.id')

    let liveBump = 0
    fake.route((method, path, _q, t, body) => {
      if (method === 'POST' && path === '/graphql') {
        const account = (body as { variables?: { account?: string } })?.variables?.account ?? ''
        if (!fake.can(t, account, 'analytics')) {
          return new Response(JSON.stringify({ data: { viewer: { accounts: [] } }, errors: [{ message: 'not authorized', extensions: { code: 'authz' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
        const reqs = account === busy ? 88_000 + liveBump : 4_000
        return new Response(JSON.stringify({
          data: {
            viewer: {
              accounts: [{
                workers: [{ dimensions: { scriptName: account === busy ? 'checkout-api' : 'landing' }, sum: { requests: reqs, errors: account === busy ? 3 : 0 }, quantiles: { cpuTimeP99: 2_500 } }],
                doInvocations: [{ dimensions: { scriptName: account === busy ? 'checkout-api' : 'landing' }, sum: { requests: 1_000 } }],
                doPeriodic: [{ sum: { activeTime: 1_000_000, rowsRead: 100, rowsWritten: 10 } }],
                doStorage: [{ dimensions: { namespaceId: 'ns-busy' }, max: { storedBytes: 5_000_000 } }],
                r2Operations: [], r2Storage: [], ai: [], vectorizeQueries: [], vectorizeStorage: [],
                workersInvocationsAdaptive: [{ sum: { requests: reqs } }],
              }],
            },
          },
          errors: null,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (method === 'GET' && path === `/accounts/${busy}/workers/durable_objects/namespaces`) {
        return ok([{ id: 'ns-busy', script: 'checkout-api' }])
      }
      return null
    })

    fake.token({ value: tokenValue('full'), accounts: [busy, calm], perms: ALL })
    fake.token({ value: tokenValue('limited'), accounts: [noPerm], perms: ['zone', 'dns', 'workers', 'account'] })

    const { token: fullToken } = await (await call('/api/admin/cf/tokens', { method: 'POST', cookie, body: { label: 'Full', token: tokenValue('full') } })).json<TokenResult>()
    expect((await call('/api/admin/cf/tokens', { method: 'POST', cookie, body: { label: 'Limited', token: tokenValue('limited') } })).status).toBe(201)

    for (let i = 0; i < 6; i++) await runDurableObjectAlarm(stub())

    const page = await (await call('/api/admin/cfanalytics', { cookie })).json<AnalyticsPage>()
    expect(page.accounts.map((a) => [a.name, a.canRead])).toEqual([
      ['Sibuk', true],
      ['Tenang', true],
      ['Tanpa Analytics', false],
    ])
    expect(page.accounts[0]!.max_share).toBeCloseTo(0.88)
    expect(page.accounts[0]!.report?.workers[0]).toMatchObject({ name: 'checkout-api', requests: 88_000, errors: 3, doBytes: 5_000_000 })
    expect(page.accounts[2]!.report).toBeNull()

    // Live refresh updates the snapshot
    liveBump = 5_000
    const refreshed = await (await call(`/api/admin/cfanalytics/${busy}/refresh`, { method: 'POST', cookie, body: {} })).json<RefreshAnalyticsResult>()
    expect(refreshed.report.daily.workerRequests).toBe(93_000)
    expect(refreshed.max_share).toBeCloseTo(0.93)

    // Guard rails: missing permission, unknown account, bad account ID, non-admin
    expect((await call(`/api/admin/cfanalytics/${noPerm}/refresh`, { method: 'POST', cookie, body: {} })).status).toBe(403)
    expect((await call(`/api/admin/cfanalytics/${cfId('ghost')}/refresh`, { method: 'POST', cookie, body: {} })).status).toBe(404)
    expect((await call('/api/admin/cfanalytics/not-an-id/refresh', { method: 'POST', cookie, body: {} })).status).toBe(400)

    await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'sari', password: PASSWORD, role: 'member' } })
    const member = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'sari', password: PASSWORD } }))
    expect((await call('/api/admin/cfanalytics', { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/cfanalytics')).status).toBe(401)

    // Cascade delete when token is removed
    expect((await call(`/api/admin/cf/tokens/${fullToken.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cfanalytics_usage').one().n)).toBe(0)
  })
})
