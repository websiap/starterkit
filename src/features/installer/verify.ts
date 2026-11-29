// Before an installation is recorded, the Worker checks it against Cloudflare with the member's own token (passed
// through, never stored, like the relay): the token reaches the account, the account has the Worker, and the release
// exists. So a member records only apps they manage, and the address comes from Cloudflare, not from the page.
import { CLOUDFLARE_API } from './relay'
import { releaseKey } from './releases'
import { WORKER_NAME, type InstallationInput, type InstallationRecord } from './contract'

type Envelope<T> = { success?: boolean; result?: T }

async function cloudflare<T>(authorization: string, path: string): Promise<{ status: number; result: T | null }> {
  const response = await fetch(CLOUDFLARE_API + path, { headers: { Authorization: authorization }, redirect: 'manual' })
  const body = await response.json<Envelope<T>>().catch(() => null)
  return { status: response.status, result: response.ok && body?.success ? body.result ?? null : null }
}

// Only hostnames Cloudflare assigns to this Worker. An empty list is different from an unreadable list.
export async function verifyDomains(authorization: string, accountId: string, workerName: string): Promise<string[] | null> {
  const { result } = await cloudflare<{ hostname: string; service: string; environment?: string }[]>(authorization,
    `/accounts/${accountId}/workers/domains?service=${workerName}&environment=production&enabled=true`)
  if (!Array.isArray(result)) return null
  return result.filter(entry => entry?.service === workerName && (!entry.environment || entry.environment === 'production'))
    .map(entry => entry.hostname)
    .filter(host => typeof host === 'string' && host.length <= 253 && /\.[a-z][a-z0-9-]*$/.test(host) && host.split('.').every(label => WORKER_NAME.test(label)))
    .sort()
}

/** The record to keep, or an Indonesian message saying why the input cannot be recorded. */
export async function verifyInstallation(releases: R2Bucket, authorization: string, input: InstallationInput): Promise<InstallationRecord | string> {
  const { accountId, workerName, usecase, version } = input
  if (!await releases.head(releaseKey(usecase, version))) return 'Rilis tidak ditemukan.'
  const accounts = await cloudflare<{ id: string; name: string }[]>(authorization, '/accounts?per_page=50')
  const account = accounts.result?.find(entry => entry.id === accountId)
  if (!account) return accounts.status === 401 ? 'Token Cloudflare tidak valid atau kedaluwarsa.' : 'Token ini tidak punya akses ke akun yang dipilih.'
  const script = await cloudflare(authorization, `/accounts/${accountId}/workers/scripts/${workerName}/settings`)
  if (script.status === 404) return `Worker "${workerName}" tidak ada di akun ini.`
  if (!script.result) return 'Gagal membaca Worker di akun Cloudflare.'
  const subdomain = await cloudflare<{ subdomain?: string }>(authorization, `/accounts/${accountId}/workers/subdomain`)
  if (!subdomain.result?.subdomain) return 'Akun ini belum punya alamat workers.dev.'
  return { accountId, accountName: account.name.slice(0, 200), workerName, usecase, version, host: `${workerName}.${subdomain.result.subdomain}.workers.dev` }
}
