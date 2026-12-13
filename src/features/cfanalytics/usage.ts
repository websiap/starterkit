// Cloudflare GraphQL Analytics client & pure report aggregator (adapted from usecase/installer usage.ts).
// Makes 2 calls per account: POST /graphql + GET /accounts/:id/workers/durable_objects/namespaces.
import { CF_API, CfError } from '@/features/cf/api'
import type { UsageReport } from './contract'

export const USAGE_QUERY = `query Usage($account: string!, $day: Date!, $dayStart: Time!, $monthStart: Time!, $recent: Date!, $recentStart: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    workers: workersInvocationsAdaptive(limit: 1000, filter: { datetime_geq: $dayStart }) { sum { requests errors } quantiles { cpuTimeP99 } dimensions { scriptName } }
    doInvocations: durableObjectsInvocationsAdaptiveGroups(limit: 1000, filter: { date_geq: $day }) { sum { requests } dimensions { scriptName } }
    doPeriodic: durableObjectsPeriodicGroups(limit: 1000, filter: { date_geq: $day }) { sum { activeTime rowsRead rowsWritten } }
    doStorage: durableObjectsSqlStorageGroups(limit: 1000, filter: { date_geq: $recent }) { max { storedBytes } dimensions { namespaceId } }
    r2Operations: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $monthStart }) { sum { requests } dimensions { actionType bucketName } }
    r2Storage: r2StorageAdaptiveGroups(limit: 1000, filter: { datetime_geq: $recentStart }) { max { payloadSize metadataSize } dimensions { bucketName } }
    ai: aiInferenceAdaptiveGroups(limit: 1, filter: { datetime_geq: $dayStart }) { sum { totalNeurons } }
    vectorizeQueries: vectorizeV2QueriesAdaptiveGroups(limit: 1000, filter: { datetime_geq: $monthStart }) { sum { queriedVectorDimensions } dimensions { indexName } }
    vectorizeStorage: vectorizeV2StorageAdaptiveGroups(limit: 1000, filter: { datetime_geq: $recentStart }) { max { storedVectorDimensions } dimensions { indexName } }
  } }
}`

/** The query's variables for `now`: today and this month in UTC, and the last day for stored sizes. Pure. */
export function usageVariables(account: string, now: Date) {
  const day = now.toISOString().slice(0, 10)
  const recent = new Date(now.getTime() - 86_400_000)
  return {
    account,
    day,
    dayStart: `${day}T00:00:00Z`,
    monthStart: `${day.slice(0, 7)}-01T00:00:00Z`,
    recent: recent.toISOString().slice(0, 10),
    recentStart: recent.toISOString().replace(/\.\d+Z$/, 'Z'),
  }
}

/** R2 operation classes: deletes and aborted uploads are free, reads are Class B, everything else is Class A. */
export function r2Class(actionType: string): 'A' | 'B' | null {
  if (/^(Delete|AbortMultipartUpload)/.test(actionType)) return null
  if (/^(Head|Get|UsageSummary)/.test(actionType)) return 'B'
  return 'A'
}

type Group = { sum?: Record<string, unknown>; max?: Record<string, unknown>; quantiles?: Record<string, unknown>; dimensions?: Record<string, unknown> }
const NODES = {
  workers: 'Workers',
  doInvocations: 'Durable Objects',
  doPeriodic: 'Durable Objects',
  doStorage: 'penyimpanan Durable Objects',
  r2Operations: 'operasi R2',
  r2Storage: 'penyimpanan R2',
  ai: 'Workers AI',
  vectorizeQueries: 'kueri Vectorize',
  vectorizeStorage: 'penyimpanan Vectorize',
} as const
type Node = keyof typeof NODES

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0)
const txt = (value: unknown) => (typeof value === 'string' ? value.slice(0, 200) : '')
const add = <T extends { name: string }>(list: T[], name: string, make: () => T) => {
  let found = list.find((entry) => entry.name === name)
  if (!found) { found = make(); list.push(found) }
  return found
}

/** Builds a checked UsageReport from GraphQL `nodes` and DO `namespaces` (namespaceId → scriptName). Pure. */
export function usageReport(
  nodes: Partial<Record<Node, unknown>>,
  namespaces: Record<string, string>,
  variables: ReturnType<typeof usageVariables>,
  gaps: string[],
): UsageReport {
  const groups = (node: Node): Group[] =>
    (Array.isArray(nodes[node]) ? (nodes[node] as unknown[]).filter((entry): entry is Group => !!entry && typeof entry === 'object') : [])
  const report: UsageReport = {
    day: variables.day,
    monthStart: variables.monthStart.slice(0, 10),
    daily: { workerRequests: 0, workerErrors: 0, workerCpuP99Ms: null, doRequests: 0, doGbSeconds: 0, doRowsRead: 0, doRowsWritten: 0, aiNeurons: 0 },
    monthly: { r2ClassA: 0, r2ClassB: 0, vectorizeQueried: 0 },
    stored: { doBytes: 0, r2Bytes: 0, vectorizeDimensions: 0 },
    workers: [],
    buckets: [],
    indexes: [],
    gaps,
  }
  const worker = (name: string) => add(report.workers, name, () => ({ name, requests: 0, errors: 0, cpuP99Ms: null, doRequests: 0, doBytes: 0 }))
  for (const group of groups('workers')) {
    const name = txt(group.dimensions?.scriptName)
    if (!name) continue
    const entry = worker(name)
    entry.requests += num(group.sum?.requests)
    entry.errors += num(group.sum?.errors)
    const p99 = typeof group.quantiles?.cpuTimeP99 === 'number' ? num(group.quantiles.cpuTimeP99) / 1000 : null
    if (p99 !== null) entry.cpuP99Ms = Math.max(entry.cpuP99Ms ?? 0, p99)
  }
  for (const group of groups('doInvocations')) {
    const name = txt(group.dimensions?.scriptName)
    if (name) worker(name).doRequests += num(group.sum?.requests)
  }
  for (const group of groups('doPeriodic')) {
    // Duration is billed on 128 MB while an object is active; activeTime is in microseconds.
    report.daily.doGbSeconds += (num(group.sum?.activeTime) / 1e6) * 0.128
    report.daily.doRowsRead += num(group.sum?.rowsRead)
    report.daily.doRowsWritten += num(group.sum?.rowsWritten)
  }
  for (const group of groups('doStorage')) {
    const bytes = num(group.max?.storedBytes)
    report.stored.doBytes += bytes
    const script = namespaces[txt(group.dimensions?.namespaceId)]
    if (script) worker(script).doBytes += bytes
  }
  for (const group of groups('r2Operations')) {
    const kind = r2Class(txt(group.dimensions?.actionType))
    if (!kind) continue
    const requests = num(group.sum?.requests)
    const name = txt(group.dimensions?.bucketName) || '(tanpa nama)'
    const bucket = add(report.buckets, name, () => ({ name, bytes: 0, classA: 0, classB: 0 }))
    if (kind === 'A') { report.monthly.r2ClassA += requests; bucket.classA += requests }
    else { report.monthly.r2ClassB += requests; bucket.classB += requests }
  }
  for (const group of groups('r2Storage')) {
    const bytes = num(group.max?.payloadSize) + num(group.max?.metadataSize)
    const name = txt(group.dimensions?.bucketName) || '(tanpa nama)'
    const bucket = add(report.buckets, name, () => ({ name, bytes: 0, classA: 0, classB: 0 }))
    bucket.bytes = Math.max(bucket.bytes, bytes)
  }
  report.stored.r2Bytes = report.buckets.reduce((total, bucket) => total + bucket.bytes, 0)
  for (const group of groups('ai')) report.daily.aiNeurons += num(group.sum?.totalNeurons)
  const index = (name: string) => add(report.indexes, name, () => ({ name, dimensions: 0, queried: 0 }))
  for (const group of groups('vectorizeQueries')) {
    const queried = num(group.sum?.queriedVectorDimensions)
    const name = txt(group.dimensions?.indexName) || '(tanpa nama)'
    index(name).queried += queried
    report.monthly.vectorizeQueried += queried
  }
  for (const group of groups('vectorizeStorage')) {
    const name = txt(group.dimensions?.indexName) || '(tanpa nama)'
    const entry = index(name)
    entry.dimensions = Math.max(entry.dimensions, num(group.max?.storedVectorDimensions))
  }
  report.stored.vectorizeDimensions = report.indexes.reduce((total, entry) => total + entry.dimensions, 0)
  report.daily.workerRequests = report.workers.reduce((total, entry) => total + entry.requests, 0)
  report.daily.workerErrors = report.workers.reduce((total, entry) => total + entry.errors, 0)
  report.daily.doRequests = report.workers.reduce((total, entry) => total + entry.doRequests, 0)
  report.daily.workerCpuP99Ms = report.workers.reduce<number | null>((top, entry) => (entry.cpuP99Ms === null ? top : Math.max(top ?? 0, entry.cpuP99Ms)), null)
  report.workers.sort((a, b) => b.requests - a.requests || b.doRequests - a.doRequests || a.name.localeCompare(b.name))
  report.buckets.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
  report.indexes.sort((a, b) => b.dimensions - a.dimensions || a.name.localeCompare(b.name))
  return report
}

type GraphqlError = { message?: unknown; path?: unknown; extensions?: { code?: unknown } }

/**
 * Fetches an account's usage from Cloudflare GraphQL Analytics API + DO namespaces.
 * Throws `CfError` on HTTP 401/429/5xx or authorization failure so both sync and live refresh handle errors uniformly.
 */
export async function fetchAccountUsage(token: string, accountId: string, now = new Date()): Promise<UsageReport> {
  const variables = usageVariables(accountId, now)
  const auth = `Bearer ${token}`
  const [gqlRes, nsRes] = await Promise.all([
    fetch(`${CF_API}/graphql`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: USAGE_QUERY, variables }),
      redirect: 'manual',
    }),
    fetch(`${CF_API}/accounts/${accountId}/workers/durable_objects/namespaces?per_page=1000`, {
      headers: { Authorization: auth },
      redirect: 'manual',
    }).catch(() => null),
  ])
  if (gqlRes.status === 401) throw new CfError(401, 'Cloudflare menolak token ini.')
  if (gqlRes.status === 429) throw new CfError(429, 'Cloudflare membatasi permintaan. Coba sebentar lagi.')
  if (gqlRes.status === 403) throw new CfError(403, 'Token ini tidak punya izin membaca statistik akun (Account Analytics: Read).')
  if (!gqlRes.ok) throw new CfError(gqlRes.status, `Cloudflare bermasalah (HTTP ${gqlRes.status}).`)

  const answer = await gqlRes.json<{ data?: { viewer?: { accounts?: unknown[] } } | null; errors?: GraphqlError[] | null }>().catch(() => null)
  if (!answer) throw new CfError(502, 'Statistik akun tidak bisa dibaca dari Cloudflare. Coba lagi nanti.')

  const errors = Array.isArray(answer.errors) ? answer.errors : []
  const denied = errors.some((e) => e?.extensions?.code === 'authz' || /authoriz|permission/i.test(String(e?.message ?? '')))
  const account = answer.data?.viewer?.accounts?.[0]
  if (!account || typeof account !== 'object') {
    if (denied) throw new CfError(403, 'Token ini tidak punya izin membaca statistik akun (Account Analytics: Read).')
    throw new CfError(502, 'Statistik akun tidak bisa dibaca dari Cloudflare. Coba lagi nanti.')
  }

  const gaps = [...new Set(errors.flatMap((e) =>
    (Array.isArray(e?.path) ? e.path.filter((part): part is Node => typeof part === 'string' && part in NODES).map((part) => NODES[part]) : []),
  ))]
  const namespaces = nsRes?.ok
    ? await nsRes.json<{ success?: boolean; result?: { id?: unknown; script?: unknown }[] }>().catch(() => null)
    : null
  const map = Object.fromEntries(
    (namespaces?.success && Array.isArray(namespaces.result) ? namespaces.result : [])
      .filter((entry) => typeof entry?.id === 'string' && typeof entry.script === 'string')
      .map((entry) => [entry.id as string, entry.script as string]),
  )
  return usageReport(account as Partial<Record<Node, unknown>>, map, variables, gaps)
}
