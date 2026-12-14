import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { FREE_ALLOWANCE, type UsageReport } from './contract'
import { CLOUDFLARE_API } from './relay'
import { r2Class, USAGE_QUERY, usageVariables } from './usage'

const ACCOUNT = '0123456789abcdef0123456789abcdef'
const TOKEN = 'Bearer test-token-abcdefghijklmnop'

/** Cloudflare answering the usage query with `graphql`, and the Durable Object namespaces of ACCOUNT. */
function cloudflare(graphql: unknown) {
  const sent: { query?: string; variables?: Record<string, string> }[] = []
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init)
    if (!request.url.startsWith(CLOUDFLARE_API)) return real(input as RequestInfo, init)
    if (request.headers.get('authorization') !== TOKEN) return Response.json({ success: false }, { status: 401 })
    const path = request.url.slice(CLOUDFLARE_API.length)
    if (path === '/graphql' && request.method === 'POST') { sent.push(await request.json()); return Response.json(graphql) }
    if (path === `/accounts/${ACCOUNT}/workers/durable_objects/namespaces?per_page=1000`) return Response.json({ success: true, result: [{ id: 'ns1', script: 'resto' }] })
    return Response.json({ success: false }, { status: 404 })
  })
  return sent
}

const usage = (cookie: string, body: unknown = { accountId: ACCOUNT }, token = TOKEN) =>
  call('/api/installer/usage', { method: 'POST', cookie, body, headers: token ? { Authorization: token } : {} })

let alice = ''
beforeEach(async () => { alice = await accountSession((await bootstrapAdmin()).cookie, 'alice') })
afterEach(() => { vi.restoreAllMocks() })

describe('resource usage', () => {
  it('takes today and this month in UTC, and the last day for stored sizes', () => {
    expect(usageVariables(ACCOUNT, new Date('2026-12-06T22:30:00.123Z'))).toEqual({
      account: ACCOUNT, day: '2026-12-06', dayStart: '2026-12-06T00:00:00Z', monthStart: '2026-12-01T00:00:00Z',
      recent: '2026-12-05', recentStart: '2026-12-05T22:30:00Z',
    })
  })

  it('classes R2 operations as Cloudflare bills them', () => {
    expect(['PutObject', 'ListObjects', 'CreateMultipartUpload'].map(r2Class)).toEqual(['A', 'A', 'A'])
    expect(['GetObject', 'HeadObject', 'UsageSummary'].map(r2Class)).toEqual(['B', 'B', 'B'])
    expect(['DeleteObject', 'AbortMultipartUpload'].map(r2Class)).toEqual([null, null])
  })

  it('needs a session, a token, and an account id', async () => {
    cloudflare({ data: null })
    expect((await usage('')).status).toBe(401)
    expect((await usage(alice, undefined, '')).status).toBe(401)
    expect((await usage(alice, { accountId: 'nope' })).status).toBe(400)
  })

  it('sums the account, per Worker, bucket, and index, from the fixed query', async () => {
    const sent = cloudflare({ data: { viewer: { accounts: [{
      workers: [
        { sum: { requests: 1200, errors: 3 }, quantiles: { cpuTimeP99: 4200 }, dimensions: { scriptName: 'resto' } },
        { sum: { requests: 50, errors: 0 }, quantiles: { cpuTimeP99: 900 }, dimensions: { scriptName: 'blog' } },
      ],
      doInvocations: [{ sum: { requests: 800 }, dimensions: { scriptName: 'resto' } }],
      doPeriodic: [{ sum: { activeTime: 10_000_000, rowsRead: 9000, rowsWritten: 120 } }],
      doStorage: [{ max: { storedBytes: 2_000_000 }, dimensions: { namespaceId: 'ns1' } }],
      r2Operations: [
        { sum: { requests: 40 }, dimensions: { actionType: 'PutObject', bucketName: 'resto-files' } },
        { sum: { requests: 300 }, dimensions: { actionType: 'GetObject', bucketName: 'resto-files' } },
        { sum: { requests: 7 }, dimensions: { actionType: 'DeleteObject', bucketName: 'resto-files' } },
      ],
      r2Storage: [{ max: { payloadSize: 5_000_000, metadataSize: 1000 }, dimensions: { bucketName: 'resto-files' } }],
      ai: [{ sum: { totalNeurons: 321.5 } }],
      vectorizeQueries: [{ sum: { queriedVectorDimensions: 25_600 }, dimensions: { indexName: 'feedback-search' } }],
      vectorizeStorage: [{ max: { storedVectorDimensions: 51_200 }, dimensions: { indexName: 'feedback-search' } }],
    }] } }, errors: null })
    const response = await usage(alice)
    expect(response.status).toBe(200)
    const report = await response.json<UsageReport>()
    expect(sent).toHaveLength(1)
    expect(sent[0]!.query).toBe(USAGE_QUERY)
    expect(sent[0]!.variables!.account).toBe(ACCOUNT)
    expect(report.daily).toEqual({ workerRequests: 1250, workerErrors: 3, workerCpuP99Ms: 4.2, doRequests: 800, doGbSeconds: 1.28, doRowsRead: 9000, doRowsWritten: 120, aiNeurons: 321.5 })
    expect(report.monthly).toEqual({ r2ClassA: 40, r2ClassB: 300, vectorizeQueried: 25_600 })
    expect(report.stored).toEqual({ doBytes: 2_000_000, r2Bytes: 5_001_000, vectorizeDimensions: 51_200 })
    expect(report.workers[0]).toEqual({ name: 'resto', requests: 1200, errors: 3, cpuP99Ms: 4.2, doRequests: 800, doBytes: 2_000_000 })
    expect(report.buckets).toEqual([{ name: 'resto-files', bytes: 5_001_000, classA: 40, classB: 300 }])
    expect(report.indexes).toEqual([{ name: 'feedback-search', dimensions: 51_200, queried: 25_600 }])
    expect(report.gaps).toEqual([])
  })

  it('names what Cloudflare left out, and ignores what is not a number', async () => {
    cloudflare({ data: { viewer: { accounts: [{ workers: [{ sum: { requests: 'many', errors: -1 }, dimensions: { scriptName: 'resto' } }], ai: null }] } },
      errors: [{ message: 'dataset not available', path: ['viewer', 'accounts', 0, 'ai'] }] })
    const report = await (await usage(alice)).json<UsageReport>()
    expect(report.daily.workerRequests).toBe(0)
    expect(report.daily.workerCpuP99Ms).toBeNull()
    expect(report.gaps).toEqual(['Workers AI'])
  })

  it('keeps per-request CPU P99 out of FREE_ALLOWANCE so slow spikes do not read as an exceeded quota', () => {
    expect(FREE_ALLOWANCE.workerCpuP99Ms).toBeUndefined()
    expect(FREE_ALLOWANCE.workerRequests).toBe(100_000)
  })

  it('says so when the token may not read analytics', async () => {
    cloudflare({ data: null, errors: [{ message: 'not authorized for that account', extensions: { code: 'authz' } }] })
    const response = await usage(alice)
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: 'ANALYTICS_PERMISSION' })
  })
})
