// What a token reaches (docs/cf-manager/SPEC.md "Tokens and accounts"): its accounts, their zones, and what it may do
// in each, found by small read calls. Network only, no database: callers write the result under the lock.
import { allowed, CF_API, cfAll, CfError, cfFetch } from './api'
import type { Perm } from './contract'

export type ZoneRow = { zone_id: string; name: string; status: string; plan: string }
export type Scan = { account_id: string; name: string; zones: ZoneRow[]; perms: Perm[] }

type CfZone = { id: string; name: string; status: string; plan?: { name?: string }; account?: { id?: string; name?: string } }
type CfAccount = { id: string; name?: string }

const zoneRow = (z: CfZone): ZoneRow => ({ zone_id: z.id, name: z.name, status: z.status, plan: z.plan?.name ?? '' })

const ANALYTICS_PROBE = `query Probe($account: string!, $dayStart: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    workersInvocationsAdaptive(limit: 1, filter: { datetime_geq: $dayStart }) { sum { requests } }
  } }
}`

/** Probes Account Analytics: Read with a 1-row GraphQL call. Returns false on authz refusal, throws on network/5xx/429. */
async function probeAnalytics(token: string, accountId: string): Promise<boolean> {
  const dayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00Z`
  const response = await fetch(`${CF_API}/graphql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: ANALYTICS_PROBE, variables: { account: accountId, dayStart } }),
  })
  if (response.status === 401 || response.status === 429 || response.status >= 500) {
    throw new CfError(response.status, response.status === 401 ? 'Cloudflare menolak token ini.' : response.status === 429 ? 'Cloudflare membatasi permintaan.' : `Cloudflare bermasalah (HTTP ${response.status}).`)
  }
  if (!response.ok) return false
  const body = await response.json<{ data?: { viewer?: { accounts?: unknown[] } } | null; errors?: { message?: unknown; extensions?: { code?: unknown } }[] | null }>().catch(() => null)
  const errors = Array.isArray(body?.errors) ? body.errors : []
  const denied = errors.some((e) => e?.extensions?.code === 'authz' || /authoriz|permission/i.test(String(e?.message ?? '')))
  if (denied) return false
  return Array.isArray(body?.data?.viewer?.accounts) && body.data.viewer.accounts.length > 0
}

/** Read calls per permission. Edit rights cannot be seen without writing, so DNS and Tunnel are checked by reading. */
async function probe(token: string, accountId: string, zones: ZoneRow[], listed: boolean): Promise<Perm[]> {
  const zone = zones[0]?.zone_id
  let tag: string | undefined
  const [dns, tunnel, workers, routes, analytics] = await Promise.all([
    zone ? allowed(() => cfFetch(token, `/zones/${zone}/dns_records?per_page=5`)) : false,
    allowed(() => cfFetch(token, `/accounts/${accountId}/cfd_tunnel?is_deleted=false&per_page=1`)),
    allowed(async () => { tag = (await cfFetch<{ tag?: string }[]>(token, `/accounts/${accountId}/workers/scripts`))?.[0]?.tag }),
    zone ? allowed(() => cfFetch(token, `/zones/${zone}/workers/routes`)) : false,
    probeAnalytics(token, accountId),
  ])
  // Workers Builds (Workers Builds Configuration: Read): a Worker's build triggers when there is a Worker, else the account's build limits.
  const ci = await allowed(() => cfFetch(token, tag ? `/accounts/${accountId}/builds/workers/${tag}/triggers` : `/accounts/${accountId}/builds/account/limits`))
  const perms: Perm[] = ['zone']
  if (dns) perms.push('dns')
  if (tunnel) perms.push('tunnel')
  if (listed) perms.push('account')
  if (workers) perms.push('workers')
  if (routes) perms.push('routes')
  if (ci) perms.push('ci')
  if (analytics) perms.push('analytics')
  return perms
}

/**
 * Every account a token reaches, with zones and permissions. Throws a CfError when Cloudflare refuses the token
 * (Zone: Read is required). An empty list means a working token that reaches no account.
 */
export async function discover(token: string): Promise<Scan[]> {
  let accounts: CfAccount[] = []
  try {
    accounts = await cfAll<CfAccount>(token, '/accounts')
  } catch (error) {
    if (!(error instanceof CfError) || error.status === 0 || error.status >= 500) throw error
  }
  const zones = await cfAll<CfZone>(token, '/zones')
  const found = new Map<string, { name: string; zones: ZoneRow[]; listed: boolean }>()
  for (const a of accounts) found.set(a.id, { name: a.name || a.id, zones: [], listed: true })
  for (const z of zones) {
    const id = z.account?.id
    if (!id) continue
    const entry = found.get(id) ?? { name: z.account?.name || id, zones: [], listed: false }
    entry.zones.push(zoneRow(z))
    found.set(id, entry)
  }
  return Promise.all([...found].map(async ([id, a]) => ({ account_id: id, name: a.name, zones: a.zones, perms: await probe(token, id, a.zones, a.listed) })))
}

/** One account again, for a sync: its zones and permissions. `listed` keeps the Account Settings permission as it was. */
export async function scanAccount(token: string, accountId: string, name: string, listed: boolean): Promise<Scan> {
  const zones = (await cfAll<CfZone>(token, `/zones?account.id=${accountId}`)).map(zoneRow)
  return { account_id: accountId, name, zones, perms: await probe(token, accountId, zones, listed) }
}
