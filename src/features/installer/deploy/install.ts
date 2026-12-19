// Installing a release into the user's account (decision 15), step by step through the relay. Each step is safe to
// repeat; after a failure the user retries from the start with the same secrets.
import { compareVersions, WORKER_NAME, type Probe, type Release } from '../contract'
import { uploadAssets } from './assets'
import type { Bundle } from './bundle'
import { ok, type Cf } from './cloudflare'
import { r2Buckets, scriptForm, vectorizeIndexes, type VectorizePlan } from './script'

export const STEPS = [
  { id: 'verify', label: 'Memeriksa akun dan token' },
  { id: 'buckets', label: 'Menyiapkan penyimpanan (R2, Vectorize)' },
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
  /**
   * An upgrade, as `inspectInstalled` found it (the page keeps it for a retry). `install` looks again itself before it
   * touches a Worker this page did not upload, and then uses what it found, not this.
   */
  upgrade?: Installed | null
  /** The user said they backed up the database; required when the upgrade adds migrations. */
  backedUp?: boolean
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

/** An app of the user's account that a release would replace (decision 17). */
export type Installed = {
  /** What its /api/version answers. */
  version: string
  migrations: string[]
  /** The release's migrations the running app has not applied yet; a backup comes first. */
  newMigrations: string[]
  /** The names of its secrets: they stay, and are not sent again. */
  secretNames: string[]
  host: string
}

export { WORKER_NAME }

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

/** Said when a token may not use Vectorize: which permission to add, before anything is changed. */
export const VECTORIZE_PERMISSION = 'Token ini tidak punya izin Vectorize, padahal aplikasi ini memakai indeks Vectorize. Tambahkan izin akun "Vectorize: Edit" ke API token (atau hubungkan lagi lewat OAuth), lalu coba lagi.'

const vectorizeBase = (accountId: string) => `/accounts/${accountId}/vectorize/v2/indexes`

/**
 * Makes `index` exist with its shape, safe to repeat: created when missing, refused when it exists with other
 * dimensions or metric (neither can change in place), then its missing metadata indexes created.
 */
async function ensureVectorizeIndex(cf: Cf, accountId: string, index: VectorizePlan, sleep: (ms: number) => Promise<void>) {
  const base = vectorizeBase(accountId)
  type Found = { name?: string; config?: { dimensions?: number; metric?: string } }
  const found = await cf({ method: 'GET', path: `${base}/${index.name}` })
  let config: Found['config'] | null = null
  if (found.status < 400 && found.success) config = (found.result as Found | null)?.config ?? {}
  else {
    // Not found (whatever status Cloudflare uses for it) only when the account's list does not have it either.
    const listed = ok<Found[] | null>(await cf({ method: 'GET', path: base }), 'Membaca indeks Vectorize') ?? []
    if (listed.some(entry => entry.name === index.name)) ok(found, `Memeriksa indeks Vectorize ${index.name}`)
    ok(await cf({ method: 'POST', path: base, json: { name: index.name, description: `${index.binding} (Websiap)`, config: { dimensions: index.dimensions, metric: index.metric } } }), `Membuat indeks Vectorize ${index.name}`)
  }
  if (config && (config.dimensions !== index.dimensions || config.metric?.toLowerCase() !== index.metric)) {
    throw new Error(`Indeks Vectorize ${index.name} sudah ada dengan ${config.dimensions ?? '?'} dimensi dan metrik ${config.metric ?? '?'}, sedangkan versi ini butuh ${index.dimensions} dimensi dan metrik ${index.metric}. Ukuran dan metrik indeks tidak bisa diubah; hapus indeks itu di dasbor Cloudflare (isinya ikut terhapus) lalu coba lagi.`)
  }
  if (!index.metadataIndexes.length) return
  const list = async () => ok<{ metadataIndexes?: { propertyName?: string; indexType?: string }[] } | null>(
    await cf({ method: 'GET', path: `${base}/${index.name}/metadata_index/list` }), `Membaca indeks metadata ${index.name}`)?.metadataIndexes ?? []
  // Cloudflare lists a type capitalized ("Number") while it takes and documents it in lower case ("number").
  const type = (entry: { indexType?: string }) => entry.indexType?.toLowerCase()
  const listed = await list()
  for (const meta of index.metadataIndexes) {
    const existing = listed.find(entry => entry.propertyName === meta.propertyName)
    if (existing && type(existing) !== meta.indexType) {
      throw new Error(`Indeks metadata ${meta.propertyName} di ${index.name} sudah ada dengan tipe ${type(existing)}, sedangkan versi ini butuh ${meta.indexType}. Hapus indeks metadata itu di dasbor Cloudflare lalu coba lagi.`)
    }
    if (existing) continue
    const created = await cf({ method: 'POST', path: `${base}/${index.name}/metadata_index/create`, json: meta })
    if (created.status < 400 && created.success) continue
    // Creating one is asynchronous: one an earlier attempt made may not have been listed yet, and creating it again is
    // refused. It counts as made once it shows up with the right type.
    let made = false
    for (let attempt = 0; attempt < 3 && !made; attempt++) {
      await sleep(2000)
      made = (await list()).some(entry => entry.propertyName === meta.propertyName && type(entry) === meta.indexType)
    }
    if (!made) ok(created, `Membuat indeks metadata ${meta.propertyName} di ${index.name}`)
  }
}

const NO_SUBDOMAIN = 'Akun Cloudflare Anda belum punya alamat workers.dev dan WebSIAP tidak bisa membuatnya otomatis. Buka dash.cloudflare.com, pilih menu Workers & Pages sekali (alamat dibuat otomatis), lalu kembali ke sini dan tekan Coba lagi.'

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
  if (last!.status === 401 || last!.status === 403) throw new Error(NO_SUBDOMAIN)
  ok(last!, 'Membuat subdomain workers.dev')
  throw new Error('Gagal membuat subdomain workers.dev.')
}

/**
 * Whether `workerName` is an app the release can upgrade: null when no Worker has that name, the app when it can be
 * upgraded, and an error saying why not otherwise (another usecase, not an installer's app, a version that is not
 * newer, a build that lacks a migration of the running one: the Worker would refuse to start).
 */
export async function inspectInstalled(cf: Cf, accountId: string, workerName: string, release: Release, probe: InstallHooks['probe']): Promise<Installed | null> {
  const script = (await listScripts(cf, accountId)).find(entry => entry.id === workerName)
  if (!script) return null
  const subdomain = await accountSubdomain(cf, accountId)
  const host = subdomain ? `${workerName}.${subdomain}.workers.dev` : null
  const probed = host ? await probe(host).catch(() => null) : null
  const running = probed?.version
  if (!host || !running) {
    const answer = !host ? 'akun ini belum punya alamat workers.dev' : probed?.status ? `${host} menjawab HTTP ${probed.status} tanpa versi` : `${host} tidak menjawab`
    throw new Error(`Worker "${workerName}" sudah ada, tetapi versinya tidak bisa dibaca (${answer}). Pastikan workers.dev aktif untuk Worker itu; aplikasi yang dipasang sebelum ada /api/version perlu diperbarui sekali dengan \`bun run deploy\`. Atau pilih nama lain.`)
  }
  if (running.usecase !== release.usecase) throw new Error(`Worker "${workerName}" sudah ada dan bukan aplikasi ${release.title ?? release.usecase}. Pilih nama lain.`)
  const order = compareVersions(release.version, running.version)
  if (order === 0) throw new Error(`"${workerName}" sudah memakai versi ${running.version}.`)
  if (order < 0) throw new Error(`"${workerName}" memakai versi ${running.version}, lebih baru dari ${release.version}. Menurunkan versi tidak didukung.`)
  const lacking = running.migrations.filter(name => !release.migrations.includes(name))
  if (lacking.length) throw new Error(`Rilis ini tidak memuat migrasi yang sudah berjalan di "${workerName}" (${lacking.join(', ')}). Aplikasi tidak akan bisa mulai; pakai rilis dari cabang yang sama.`)
  const settings = ok<{ bindings?: { name: string; type: string }[] } | null>(await cf({ method: 'GET', path: `/accounts/${accountId}/workers/scripts/${workerName}/settings` }), 'Membaca pengaturan Worker')
  return {
    version: running.version,
    migrations: running.migrations,
    newMigrations: release.migrations.filter(name => !running.migrations.includes(name)),
    secretNames: (settings?.bindings ?? []).filter(binding => binding.type === 'secret_text').map(binding => binding.name),
    host,
  }
}

export async function install(cf: Cf, plan: InstallPlan, hooks: InstallHooks): Promise<InstallResult> {
  const { accountId, workerName, bundle } = plan
  const sleep = hooks.sleep ?? ((ms: number) => new Promise<void>(done => setTimeout(done, ms)))
  if (!WORKER_NAME.test(workerName)) throw new Error('Nama Worker hanya boleh huruf kecil, angka, dan tanda hubung (maksimal 63 karakter).')

  hooks.step('verify', 'running')
  const accounts = ok<{ id: string }[]>(await cf({ method: 'GET', path: '/accounts?per_page=50' }), 'Memeriksa token') ?? []
  if (!accounts.some(account => account.id === accountId)) throw new Error('Token ini tidak punya akses ke akun yang dipilih.')
  const existing = (await listScripts(cf, accountId)).find(script => script.id === workerName)
  // A Worker this page uploaded (a retry) is ours; any other that has the name must be an older version of this app.
  const upgrade = !existing ? null : plan.ownScripts.has(workerName) ? plan.upgrade ?? null : await inspectInstalled(cf, accountId, workerName, bundle.release, hooks.probe)
  if (upgrade?.newMigrations.length && !plan.backedUp) throw new Error(`Versi ini menambah migrasi database (${upgrade.newMigrations.join(', ')}). Buat backup di Admin > Backup dulu, lalu centang bahwa backup sudah dibuat.`)
  // An upgrade sends only the secrets the Worker lacks; the ones it has are kept, never overwritten.
  const secrets = upgrade ? Object.fromEntries(Object.entries(plan.secrets).filter(([name]) => !upgrade.secretNames.includes(name))) : plan.secrets
  if (upgrade) {
    const lacking = [...(bundle.wrangler.secrets?.required ?? []), ...bundle.release.secrets.map(secret => secret.name)].filter(name => !(name in secrets) && !upgrade.secretNames.includes(name))
    if (lacking.length) throw new Error(`Versi ini membutuhkan rahasia baru yang belum diisi: ${[...new Set(lacking)].join(', ')}.`)
  }
  const indexes = vectorizeIndexes(bundle, workerName)
  // A token without Vectorize is stopped here, before anything in the account changes.
  if (indexes.length) {
    const probe = await cf({ method: 'GET', path: vectorizeBase(accountId) })
    if (probe.status === 401 || probe.status === 403) throw new Error(VECTORIZE_PERMISSION)
    ok(probe, 'Membaca indeks Vectorize')
  }
  hooks.step('verify', 'done', upgrade ? `memperbarui dari versi ${upgrade.version}` : undefined)

  hooks.step('buckets', 'running')
  const buckets = r2Buckets(bundle, workerName)
  for (const bucket of buckets) {
    const found = await cf({ method: 'GET', path: `/accounts/${accountId}/r2/buckets/${bucket.name}` })
    if (found.status === 404) ok(await cf({ method: 'POST', path: `/accounts/${accountId}/r2/buckets`, json: { name: bucket.name } }), `Membuat bucket R2 ${bucket.name}`)
    else ok(found, `Memeriksa bucket R2 ${bucket.name}`)
  }
  for (const index of indexes) await ensureVectorizeIndex(cf, accountId, index, sleep)
  const made = [...buckets.map(bucket => bucket.name), ...indexes.map(index => `indeks ${index.name}`)]
  hooks.step('buckets', 'done', made.length ? made.join(', ') : 'tidak dibutuhkan')

  hooks.step('assets', 'running')
  const assetsJwt = bundle.client.size
    ? await uploadAssets(cf, accountId, workerName, bundle.client, (done, total) => hooks.step('assets', 'running', `${done}/${total} berkas`))
    : undefined
  hooks.step('assets', 'done', `${bundle.client.size} berkas`)

  hooks.step('script', 'running')
  // An account that never used workers.dev needs its subdomain before Cloudflare accepts the Worker (error 10063).
  const subdomain = upgrade ? null : await ensureSubdomain(cf, accountId, workerName)
  const form = scriptForm(bundle, { workerName, secrets, assetsJwt, migrationTag: existing?.migration_tag ?? null, keepSecrets: !!upgrade })
  const uploaded = await cf({ method: 'PUT', path: `/accounts/${accountId}/workers/scripts/${workerName}`, form })
  if (uploaded.errors.some(error => error.code === 10063)) throw new Error(NO_SUBDOMAIN)
  ok(uploaded, 'Mengunggah Worker')
  plan.ownScripts.add(workerName)
  const crons = bundle.wrangler.triggers?.crons ?? []
  if (crons.length) {
    ok(await cf({ method: 'PUT', path: `/accounts/${accountId}/workers/scripts/${workerName}/schedules`, json: crons.map(cron => ({ cron })) }), 'Mengatur jadwal cron')
  }
  hooks.step('script', 'done')

  hooks.step('subdomain', 'running')
  let host: string
  if (upgrade) {
    // An upgrade leaves the address as it is (the owner may have turned workers.dev off).
    host = upgrade.host
  } else {
    ok(await cf({ method: 'POST', path: `/accounts/${accountId}/workers/scripts/${workerName}/subdomain`, json: { enabled: true, previews_enabled: false } }), 'Mengaktifkan workers.dev')
    host = `${workerName}.${subdomain}.workers.dev`
  }
  hooks.step('subdomain', 'done', upgrade ? `${host} (tidak diubah)` : host)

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
