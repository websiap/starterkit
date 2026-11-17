// Installing a release into the user's account (decision 15), step by step through the relay. Each step is safe to
// repeat; after a failure the user retries from the start with the same secrets.
import type { Probe } from '../contract'
import { uploadAssets } from './assets'
import type { Bundle } from './bundle'
import { ok, type Cf } from './cloudflare'
import { r2Buckets, scriptForm } from './script'

export const STEPS = [
  { id: 'verify', label: 'Memeriksa akun dan token' },
  { id: 'buckets', label: 'Menyiapkan penyimpanan R2' },
  { id: 'assets', label: 'Mengunggah berkas statis' },
  { id: 'script', label: 'Mengunggah Worker, database, dan rahasia' },
  { id: 'subdomain', label: 'Mengaktifkan alamat workers.dev' },
  { id: 'live', label: 'Menunggu aplikasi aktif' },
] as const
export type StepId = typeof STEPS[number]['id']

export type InstallPlan = {
  accountId: string
  workerName: string
  bundle: Bundle
  secrets: Record<string, string>
  /**
   * Scripts this page uploaded already (a retry after a failure). Install refuses to overwrite any other script: an
   * existing app keeps its data and secrets, and is upgraded instead.
   */
  ownScripts: Set<string>
}

export type InstallHooks = {
  step: (id: StepId, state: 'running' | 'done', detail?: string) => void
  /** GET /api/probe for the app's host. */
  probe: (host: string) => Promise<Probe>
  sleep?: (ms: number) => Promise<void>
  /** Attempts to read /api/version before giving up on "live" (3 s apart). */
  liveAttempts?: number
}

export type InstallResult = { host: string; url: string; live: boolean }

export const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

type ScriptEntry = { id: string; migration_tag?: string | null; tags?: string[] | null }

/** The account's Worker scripts. */
export async function listScripts(cf: Cf, accountId: string): Promise<ScriptEntry[]> {
  return ok<ScriptEntry[]>(await cf({ method: 'GET', path: `/accounts/${accountId}/workers/scripts` }), 'Membaca daftar Worker') ?? []
}

/** The account's workers.dev subdomain, or null when it has none yet. */
export async function accountSubdomain(cf: Cf, accountId: string): Promise<string | null> {
  const response = await cf({ method: 'GET', path: `/accounts/${accountId}/workers/subdomain` })
  if (response.status === 404) return null
  return ok<{ subdomain?: string } | null>(response, 'Membaca subdomain workers.dev')?.subdomain || null
}

const randomSuffix = () => Array.from(crypto.getRandomValues(new Uint8Array(2)), byte => byte.toString(16).padStart(2, '0')).join('')

async function ensureSubdomain(cf: Cf, accountId: string, workerName: string) {
  const existing = await accountSubdomain(cf, accountId)
  if (existing) return existing
  // An account that never used workers.dev: pick one. Subdomains are global, so a taken one gets another suffix.
  let last
  for (let attempt = 0; attempt < 3; attempt++) {
    const subdomain = `${workerName.slice(0, 50)}-${randomSuffix()}`
    last = await cf({ method: 'PUT', path: `/accounts/${accountId}/workers/subdomain`, json: { subdomain } })
    if (last.status < 400 && last.success) return (last.result as { subdomain?: string } | null)?.subdomain || subdomain
  }
  ok(last!, 'Membuat subdomain workers.dev')
  throw new Error('Gagal membuat subdomain workers.dev.')
}

export async function install(cf: Cf, plan: InstallPlan, hooks: InstallHooks): Promise<InstallResult> {
  const { accountId, workerName, bundle } = plan
  const sleep = hooks.sleep ?? ((ms: number) => new Promise<void>(done => setTimeout(done, ms)))
  if (!WORKER_NAME.test(workerName)) throw new Error('Nama Worker hanya boleh huruf kecil, angka, dan tanda hubung (maksimal 63 karakter).')

  hooks.step('verify', 'running')
  const accounts = ok<{ id: string }[]>(await cf({ method: 'GET', path: '/accounts?per_page=50' }), 'Memeriksa token') ?? []
  if (!accounts.some(account => account.id === accountId)) throw new Error('Token ini tidak punya akses ke akun yang dipilih.')
  const existing = (await listScripts(cf, accountId)).find(script => script.id === workerName)
  if (existing && !plan.ownScripts.has(workerName)) throw new Error(`Worker "${workerName}" sudah ada di akun ini. Pilih nama lain.`)
  hooks.step('verify', 'done')

  hooks.step('buckets', 'running')
  const buckets = r2Buckets(bundle, workerName)
  for (const bucket of buckets) {
    const found = await cf({ method: 'GET', path: `/accounts/${accountId}/r2/buckets/${bucket.name}` })
    if (found.status === 404) ok(await cf({ method: 'POST', path: `/accounts/${accountId}/r2/buckets`, json: { name: bucket.name } }), `Membuat bucket R2 ${bucket.name}`)
    else ok(found, `Memeriksa bucket R2 ${bucket.name}`)
  }
  hooks.step('buckets', 'done', buckets.length ? buckets.map(bucket => bucket.name).join(', ') : 'tidak dibutuhkan')

  hooks.step('assets', 'running')
  const assetsJwt = bundle.client.size
    ? await uploadAssets(cf, accountId, workerName, bundle.client, (done, total) => hooks.step('assets', 'running', `${done}/${total} berkas`))
    : undefined
  hooks.step('assets', 'done', `${bundle.client.size} berkas`)

  hooks.step('script', 'running')
  const form = scriptForm(bundle, { workerName, secrets: plan.secrets, assetsJwt, migrationTag: existing?.migration_tag ?? null })
  ok(await cf({ method: 'PUT', path: `/accounts/${accountId}/workers/scripts/${workerName}`, form }), 'Mengunggah Worker')
  plan.ownScripts.add(workerName)
  const crons = bundle.wrangler.triggers?.crons ?? []
  if (crons.length) {
    ok(await cf({ method: 'PUT', path: `/accounts/${accountId}/workers/scripts/${workerName}/schedules`, json: crons.map(cron => ({ cron })) }), 'Mengatur jadwal cron')
  }
  hooks.step('script', 'done')

  hooks.step('subdomain', 'running')
  const subdomain = await ensureSubdomain(cf, accountId, workerName)
  ok(await cf({ method: 'POST', path: `/accounts/${accountId}/workers/scripts/${workerName}/subdomain`, json: { enabled: true, previews_enabled: false } }), 'Mengaktifkan workers.dev')
  const host = `${workerName}.${subdomain}.workers.dev`
  hooks.step('subdomain', 'done', host)

  hooks.step('live', 'running')
  const { usecase, version } = bundle.release
  const attempts = hooks.liveAttempts ?? 40
  for (let attempt = 0; attempt < attempts; attempt++) {
    const probe = await hooks.probe(host).catch(() => null)
    if (probe?.version?.usecase === usecase && probe.version.version === version) {
      hooks.step('live', 'done', `versi ${version}`)
      return { host, url: `https://${host}`, live: true }
    }
    if (attempt < attempts - 1) await sleep(3000)
  }
  return { host, url: `https://${host}`, live: false }
}
