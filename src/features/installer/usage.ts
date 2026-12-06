// A Cloudflare account's resource usage, read with the member's token from the GraphQL Analytics API (plan:
// docs/installer/accounts-usage-vault.md, phase 2). Server-side, not through the relay: the query is fixed here, so the
// page never sends GraphQL and the relay keeps its method-and-path rules. The token is passed through, never stored.
import { CLOUDFLARE_API } from './relay'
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
  const recent = new Date(now.getTime() - 86400_000)
  return {
    account, day, dayStart: `${day}T00:00:00Z`, monthStart: `${day.slice(0, 7)}-01T00:00:00Z`,
    recent: recent.toISOString().slice(0, 10), recentStart: recent.toISOString().replace(/\.\d+Z$/, 'Z'),
  }
}

// R2 operation classes (R2 pricing page): deletes and aborted uploads are free, reads (Head*, Get*, UsageSummary) are
// Class B, every other operation is Class A.
export function r2Class(actionType: string): 'A' | 'B' | null {
  if (/^(Delete|AbortMultipartUpload)/.test(actionType)) return null
  if (/^(Head|Get|UsageSummary)/.test(actionType)) return 'B'
  return 'A'
}

type Group = { sum?: Record<string, unknown>; max?: Record<string, unknown>; quantiles?: Record<string, unknown>; dimensions?: Record<string, unknown> }
const NODES = { workers: 'Workers', doInvocations: 'Durable Objects', doPeriodic: 'Durable Objects', doStorage: 'penyimpanan Durable Objects', r2Operations: 'operasi R2', r2Storage: 'penyimpanan R2', ai: 'Workers AI', vectorizeQueries: 'kueri Vectorize', vectorizeStorage: 'penyimpanan Vectorize' } as const
type Node = keyof typeof NODES

const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
const text = (value: unknown) => typeof value === 'string' ? value.slice(0, 200) : ''
const add = <T extends { name: string }>(list: T[], name: string, make: () => T) => {
  let found = list.find(entry => entry.name === name)
  if (!found) { found = make(); list.push(found) }
  return found
}

/**
 * The report from a GraphQL answer's account (`nodes`), with `namespaces` (Durable Object namespace id → Worker) to put
 * storage under its Worker. Every field is checked: Cloudflare's answer is not trusted. Pure.
 */
export function usageReport(nodes: Partial<Record<Node, unknown>>, namespaces: Record<string, string>, variables: ReturnType<typeof usageVariables>, gaps: string[]): UsageReport {
  const groups = (node: Node): Group[] => Array.isArray(nodes[node]) ? (nodes[node] as unknown[]).filter((entry): entry is Group => !!entry && typeof entry === 'object') : []
  const report: UsageReport = {
    day: variables.day, monthStart: variables.monthStart.slice(0, 10),
    daily: { workerRequests: 0, workerErrors: 0, workerCpuP99Ms: null, doRequests: 0, doGbSeconds: 0, doRowsRead: 0, doRowsWritten: 0, aiNeurons: 0 },
    monthly: { r2ClassA: 0, r2ClassB: 0, vectorizeQueried: 0 },
    stored: { doBytes: 0, r2Bytes: 0, vectorizeDimensions: 0 },
    workers: [], buckets: [], indexes: [], gaps,
  }
  const worker = (name: string) => add(report.workers, name, () => ({ name, requests: 0, errors: 0, cpuP99Ms: null, doRequests: 0, doBytes: 0 }))
  for (const group of groups('workers')) {
    const entry = worker(text(group.dimensions?.scriptName))
    entry.requests += number(group.sum?.requests)
    entry.errors += number(group.sum?.errors)
    // cpuTimeP99 is in microseconds; the account's figure is its busiest Worker's.
    const p99 = typeof group.quantiles?.cpuTimeP99 === 'number' ? number(group.quantiles.cpuTimeP99) / 1000 : null
    if (p99 !== null) entry.cpuP99Ms = Math.max(entry.cpuP99Ms ?? 0, p99)
  }
  for (const group of groups('doInvocations')) worker(text(group.dimensions?.scriptName)).doRequests += number(group.sum?.requests)
  for (const group of groups('doPeriodic')) {
    // Duration is billed on 128 MB while an object is active; activeTime is in microseconds.
    report.daily.doGbSeconds += number(group.sum?.activeTime) / 1e6 * 0.128
    report.daily.doRowsRead += number(group.sum?.rowsRead)
    report.daily.doRowsWritten += number(group.sum?.rowsWritten)
  }
  for (const group of groups('doStorage')) {
    const bytes = number(group.max?.storedBytes)
    report.stored.doBytes += bytes
    const script = namespaces[text(group.dimensions?.namespaceId)]
    if (script) worker(script).doBytes += bytes
  }
  for (const group of groups('r2Operations')) {
    const kind = r2Class(text(group.dimensions?.actionType))
    if (!kind) continue
    const requests = number(group.sum?.requests)
    const bucket = add(report.buckets, text(group.dimensions?.bucketName), () => ({ name: text(group.dimensions?.bucketName), bytes: 0, classA: 0, classB: 0 }))
    if (kind === 'A') { report.monthly.r2ClassA += requests; bucket.classA += requests } else { report.monthly.r2ClassB += requests; bucket.classB += requests }
  }
  for (const group of groups('r2Storage')) {
    const bytes = number(group.max?.payloadSize) + number(group.max?.metadataSize)
    const bucket = add(report.buckets, text(group.dimensions?.bucketName), () => ({ name: text(group.dimensions?.bucketName), bytes: 0, classA: 0, classB: 0 }))
    bucket.bytes = Math.max(bucket.bytes, bytes)
  }
  report.stored.r2Bytes = report.buckets.reduce((total, bucket) => total + bucket.bytes, 0)
  for (const group of groups('ai')) report.daily.aiNeurons += number(group.sum?.totalNeurons)
  const index = (name: string) => add(report.indexes, name, () => ({ name, dimensions: 0, queried: 0 }))
  for (const group of groups('vectorizeQueries')) {
    const queried = number(group.sum?.queriedVectorDimensions)
    index(text(group.dimensions?.indexName)).queried += queried
    report.monthly.vectorizeQueried += queried
  }
  for (const group of groups('vectorizeStorage')) {
    const entry = index(text(group.dimensions?.indexName))
    entry.dimensions = Math.max(entry.dimensions, number(group.max?.storedVectorDimensions))
  }
  report.stored.vectorizeDimensions = report.indexes.reduce((total, entry) => total + entry.dimensions, 0)
  report.daily.workerRequests = report.workers.reduce((total, entry) => total + entry.requests, 0)
  report.daily.workerErrors = report.workers.reduce((total, entry) => total + entry.errors, 0)
  report.daily.doRequests = report.workers.reduce((total, entry) => total + entry.doRequests, 0)
  report.daily.workerCpuP99Ms = report.workers.reduce<number | null>((top, entry) => entry.cpuP99Ms === null ? top : Math.max(top ?? 0, entry.cpuP99Ms), null)
  report.workers.sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name))
  report.buckets.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
  report.indexes.sort((a, b) => b.dimensions - a.dimensions || a.name.localeCompare(b.name))
  return report
}

type GraphqlError = { message?: unknown; path?: unknown; extensions?: { code?: unknown } }
export const ANALYTICS_PERMISSION = 'ANALYTICS_PERMISSION'

/** The account's usage now, or an Indonesian message: `ANALYTICS_PERMISSION` when the token may not read analytics. */
export async function accountUsage(authorization: string, accountId: string, now = new Date()): Promise<UsageReport | { error: string; code?: string; status: 403 | 502 }> {
  const variables = usageVariables(accountId, now)
  const headers = { Authorization: authorization, 'Content-Type': 'application/json' }
  const [answer, namespaces] = await Promise.all([
    fetch(`${CLOUDFLARE_API}/graphql`, { method: 'POST', headers, body: JSON.stringify({ query: USAGE_QUERY, variables }), redirect: 'manual', signal: AbortSignal.timeout(20000) })
      .then(response => response.json<{ data?: { viewer?: { accounts?: unknown[] } } | null; errors?: GraphqlError[] | null }>()).catch(() => null),
    fetch(`${CLOUDFLARE_API}/accounts/${accountId}/workers/durable_objects/namespaces?per_page=1000`, { headers: { Authorization: authorization }, redirect: 'manual', signal: AbortSignal.timeout(15000) })
      .then(response => response.json<{ success?: boolean; result?: { id?: unknown; script?: unknown }[] }>()).catch(() => null),
  ])
  if (!answer) return { error: 'Cloudflare tidak bisa dihubungi. Coba lagi.', status: 502 }
  const errors = Array.isArray(answer.errors) ? answer.errors : []
  const denied = errors.some(error => error?.extensions?.code === 'authz' || /authoriz|permission/i.test(String(error?.message ?? '')))
  const account = answer.data?.viewer?.accounts?.[0]
  if (!account || typeof account !== 'object') {
    return denied ? { error: 'Token ini tidak punya izin membaca statistik akun (Account Analytics: Read).', code: ANALYTICS_PERMISSION, status: 403 }
      : { error: 'Statistik akun tidak bisa dibaca dari Cloudflare. Coba lagi nanti.', status: 502 }
  }
  // A node Cloudflare refused (a product the account has not used, a range it does not keep) is left out and named.
  const gaps = [...new Set(errors.flatMap(error => Array.isArray(error?.path) ? error.path.filter((part): part is Node => typeof part === 'string' && part in NODES).map(part => NODES[part]) : []))]
  const map = Object.fromEntries((namespaces?.success && Array.isArray(namespaces.result) ? namespaces.result : [])
    .filter(entry => typeof entry?.id === 'string' && typeof entry.script === 'string').map(entry => [entry.id as string, entry.script as string]))
  return usageReport(account as Partial<Record<Node, unknown>>, map, variables, gaps)
}
