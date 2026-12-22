// The Worker script upload (PUT /accounts/:account/workers/scripts/:name): one multipart body with the metadata
// (bindings, Durable Object migrations, secrets, assets, tags) and the modules. What `wrangler deploy` would send for
// the generated wrangler.json, for the subset of bindings the usecases use.
import type { VectorizeIndex } from '../contract'
import type { Bundle, WranglerJson, WranglerMigration } from './bundle'

/** Tags the installer puts on scripts it made, to find its installations in an account. */
export const INSTALLER_TAG = 'installer'
export const scriptTags = (usecase: string, version: string) => [INSTALLER_TAG, `usecase:${usecase}`, `version:${version}`]

/** The R2 bucket for a binding: `<worker>-files` for the first, `<worker>-<binding>` for any other (decision 14). */
export const bucketName = (workerName: string, index: number, binding: string) =>
  index === 0 ? `${workerName}-files` : `${workerName}-${binding.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

export const r2Buckets = (bundle: Bundle, workerName: string) =>
  (bundle.wrangler.r2_buckets ?? []).map((bucket, index) => ({ binding: bucket.binding, name: bucketName(workerName, index, bucket.binding) }))

/** 32-bit FNV-1a of `text`, 8 hex characters: a short, stable tag for a name that had to be cut. */
function shortHash(text: string) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Vectorize index names: a lowercase letter first, then lowercase letters, digits, `_` or `-`, ending in a letter or digit, at most 64 bytes. */
export const VECTORIZE_INDEX = /^[a-z][a-z0-9_-]{0,62}[a-z0-9]$/

/**
 * The Vectorize index for a binding, one per installation like an R2 bucket: `<worker>-<binding>` lowercased, never the
 * name in wrangler.json. A Worker name that starts with a digit gets `v-` in front (an index name starts with a
 * letter); one too long for 64 bytes is cut to 55 characters and ends in a hash of the full name, so it stays the same
 * on every upgrade and differs between Workers.
 */
export function vectorizeIndexName(workerName: string, binding: string) {
  const slug = binding.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'index'
  const name = `${/^[a-z]/.test(workerName) ? '' : 'v-'}${workerName}-${slug}`
  return name.length <= 64 ? name : `${name.slice(0, 55).replace(/-+$/, '')}-${shortHash(name)}`
}

export type VectorizePlan = VectorizeIndex & { name: string }

const METRICS = ['cosine', 'euclidean', 'dot-product']
const INDEX_TYPES = ['string', 'number', 'boolean']

/**
 * The Vectorize indexes to create for `workerName`: each `vectorize` binding of wrangler.json with its shape from
 * release.json. Throws an Indonesian message when a binding has no shape there (an older release.json), since the
 * installer cannot guess its dimensions and metric.
 */
export function vectorizeIndexes(bundle: Bundle, workerName: string): VectorizePlan[] {
  const bindings = (bundle.wrangler.vectorize ?? []) as { binding?: unknown }[]
  const shapes = Array.isArray(bundle.release.vectorize) ? bundle.release.vectorize : []
  const plans = bindings.map(({ binding }) => {
    const shape = shapes.find(entry => entry?.binding === binding)
    if (typeof binding !== 'string' || !shape) {
      throw new Error(`Rilis ini memakai indeks Vectorize ${String(binding)} tanpa ukuran dan metriknya di release.json, jadi installer tidak bisa membuatnya. Buat rilis ulang dengan scripts/release.ts terbaru.`)
    }
    const valid = Number.isInteger(shape.dimensions) && shape.dimensions >= 1 && shape.dimensions <= 1536 && METRICS.includes(shape.metric)
      && Array.isArray(shape.metadataIndexes) && shape.metadataIndexes.length <= 10
      && shape.metadataIndexes.every(meta => typeof meta?.propertyName === 'string' && meta.propertyName.length > 0 && INDEX_TYPES.includes(meta.indexType))
    if (!valid) throw new Error(`Bentuk indeks Vectorize ${binding} di release.json tidak valid.`)
    return { binding, dimensions: shape.dimensions, metric: shape.metric, metadataIndexes: shape.metadataIndexes.map(({ propertyName, indexType }) => ({ propertyName, indexType })), name: vectorizeIndexName(workerName, binding) }
  })
  if (new Set(plans.map(plan => plan.name)).size < plans.length) throw new Error('Dua binding Vectorize rilis ini menghasilkan nama indeks yang sama.')
  return plans
}

// Bindings that need nothing created: the binding is enough. Each at most once in wrangler.json, as `{ binding }`.
const nameOf = (entry: unknown): string | null => {
  const binding = (entry as { binding?: unknown } | undefined)?.binding
  return typeof binding === 'string' && binding ? binding : null
}
/** The Workers AI binding's name, when the release uses Workers AI. */
export const aiBinding = (wrangler: WranglerJson) => nameOf(wrangler.ai)
/** The Browser Run binding's name (Cloudflare's hosted browser), when the release uses it. */
export const browserBinding = (wrangler: WranglerJson) => nameOf(wrangler.browser)

// Binding kinds a generated wrangler.json may list that the installer cannot create yet.
const UNSUPPORTED_LISTS = ['kv_namespaces', 'd1_databases', 'services', 'analytics_engine_datasets', 'dispatch_namespaces', 'mtls_certificates',
  'pipelines', 'hyperdrive', 'send_email', 'workflows', 'secrets_store_secrets', 'worker_loaders', 'ai_search_namespaces',
  'ai_search', 'agent_memory', 'k2', 'artifacts', 'flagship', 'vpc_services', 'vpc_networks', 'containers', 'tail_consumers']
const UNSUPPORTED_OBJECTS = ['images', 'version_metadata', 'media']

type RateLimit = { name: string; namespace_id: string; simple: { limit: number; period: 10 | 60 } }

/**
 * The Rate Limiting bindings of wrangler.json, as Wrangler sends them. Nothing to create: the namespace is a number the
 * project picks, and a Worker counts in it per key. Two Workers of one account bound to the same namespace share the
 * counts. Throws when one is not in the shape Cloudflare takes (a positive integer id, a period of 10 or 60 seconds).
 */
export function rateLimits(wrangler: WranglerJson): RateLimit[] {
  const list = (wrangler.ratelimits ?? []) as Partial<RateLimit>[]
  return list.map(entry => {
    const valid = typeof entry?.name === 'string' && entry.name.length > 0 && typeof entry.namespace_id === 'string'
      && /^[1-9]\d*$/.test(entry.namespace_id) && Number.isInteger(entry.simple?.limit) && entry.simple!.limit > 0
      && (entry.simple?.period === 10 || entry.simple?.period === 60)
    if (!valid) throw new Error(`Rilis ini memakai binding Rate Limiting ${String(entry?.name)} dengan bentuk yang tidak dikenal (namespace_id angka, simple.limit, simple.period 10 atau 60).`)
    return { name: entry.name!, namespace_id: entry.namespace_id!, simple: { limit: entry.simple!.limit, period: entry.simple!.period } }
  })
}

/** Binding kinds in `wrangler` the installer cannot set up. Empty when it can install the release. */
export function unsupportedBindings(wrangler: WranglerJson): string[] {
  const found = UNSUPPORTED_LISTS.filter(key => Array.isArray(wrangler[key]) && (wrangler[key] as unknown[]).length > 0)
  for (const key of UNSUPPORTED_OBJECTS) if (wrangler[key] && typeof wrangler[key] === 'object' && Object.keys(wrangler[key] as object).length) found.push(key)
  const queues = wrangler.queues as { producers?: unknown[]; consumers?: unknown[] } | undefined
  if (queues?.producers?.length || queues?.consumers?.length) found.push('queues')
  if (wrangler.durable_objects?.bindings?.some(binding => binding.script_name)) found.push('durable_objects (script_name)')
  if (wrangler.ai && typeof wrangler.ai === 'object' && Object.keys(wrangler.ai).length && !aiBinding(wrangler)) found.push('ai')
  if (wrangler.browser && typeof wrangler.browser === 'object' && Object.keys(wrangler.browser).length && !browserBinding(wrangler)) found.push('browser')
  return found
}

/**
 * The migrations to send: every step after `currentTag` (all of them for a new script), or undefined when the script
 * is already at the last tag. Throws when `currentTag` is not one of this build's (another branch or an older build).
 */
export function migrationsAfter(migrations: WranglerMigration[] = [], currentTag?: string | null) {
  const start = currentTag ? migrations.findIndex(migration => migration.tag === currentTag) + 1 : 0
  if (currentTag && start === 0) throw new Error(`Worker yang ada memakai migrasi Durable Object "${currentTag}" yang tidak dikenal rilis ini.`)
  const steps = migrations.slice(start)
  if (!steps.length) return undefined
  return {
    ...(currentTag ? { old_tag: currentTag } : {}),
    new_tag: steps.at(-1)!.tag,
    steps: steps.map(({ tag: _tag, ...step }) => step),
  }
}

export type ScriptOptions = {
  workerName: string
  /** Secret values by name; sent as `secret_text` bindings. */
  secrets: Record<string, string>
  /** The completion JWT of the assets upload, when the release has assets. */
  assetsJwt?: string
  /** The script's current Durable Object migration tag, when it exists. */
  migrationTag?: string | null
  /** An upgrade: the secrets already on the script stay as they are; `secrets` holds only the new ones. */
  keepSecrets?: boolean
}

/** The metadata part of the upload. Pure, for tests. */
export function scriptMetadata(bundle: Bundle, options: ScriptOptions) {
  const { wrangler, release } = bundle
  const unsupported = unsupportedBindings(wrangler)
  if (unsupported.length) throw new Error(`Rilis ini memakai binding yang belum didukung installer: ${unsupported.join(', ')}.`)
  const bindings: Record<string, unknown>[] = [
    ...(wrangler.durable_objects?.bindings ?? []).map(binding => ({ type: 'durable_object_namespace', name: binding.name, class_name: binding.class_name })),
    ...r2Buckets(bundle, options.workerName).map(bucket => ({ type: 'r2_bucket', name: bucket.binding, bucket_name: bucket.name })),
    ...vectorizeIndexes(bundle, options.workerName).map(index => ({ type: 'vectorize', name: index.binding, index_name: index.name })),
    ...(aiBinding(wrangler) ? [{ type: 'ai', name: aiBinding(wrangler) }] : []),
    ...(browserBinding(wrangler) ? [{ type: 'browser', name: browserBinding(wrangler) }] : []),
    ...rateLimits(wrangler).map(limit => ({ type: 'ratelimit', ...limit })),
    ...Object.entries(wrangler.vars ?? {}).map(([name, value]) =>
      typeof value === 'string' ? { type: 'plain_text', name, text: value } : { type: 'json', name, json: value }),
    ...Object.entries(options.secrets).map(([name, text]) => ({ type: 'secret_text', name, text })),
  ]
  if (wrangler.assets?.binding) bindings.push({ type: 'assets', name: wrangler.assets.binding })
  const migrations = migrationsAfter(wrangler.migrations, options.migrationTag)
  const assetsConfig = {
    ...Object.fromEntries((['html_handling', 'not_found_handling', 'run_worker_first'] as const)
      .flatMap(key => wrangler.assets?.[key] === undefined ? [] : [[key, wrangler.assets[key]]])),
    // `_headers` and `_redirects` from the assets' root, as Wrangler sends them.
    ...bundle.assetRules,
  }
  return {
    main_module: wrangler.main,
    compatibility_date: wrangler.compatibility_date,
    ...(wrangler.compatibility_flags?.length ? { compatibility_flags: wrangler.compatibility_flags } : {}),
    bindings,
    ...(options.keepSecrets ? { keep_bindings: ['secret_text'] } : {}),
    ...(migrations ? { migrations } : {}),
    ...(options.assetsJwt ? { assets: { jwt: options.assetsJwt, ...(Object.keys(assetsConfig).length ? { config: assetsConfig } : {}) } } : {}),
    ...(wrangler.observability ? { observability: wrangler.observability } : {}),
    tags: scriptTags(release.usecase, release.version),
  }
}

/** Content type of a Worker module, by extension (Wrangler's default rules). */
export function moduleType(path: string) {
  if (/\.(m?js)$/.test(path)) return 'application/javascript+module'
  if (path.endsWith('.cjs')) return 'application/javascript'
  if (path.endsWith('.wasm')) return 'application/wasm'
  if (/\.(txt|html|sql)$/.test(path)) return 'text/plain'
  if (path.endsWith('.bin')) return 'application/octet-stream'
  throw new Error(`Modul Worker ${path} berjenis yang belum didukung installer.`)
}

/** The multipart body: `metadata` first, then each module under its path. */
export function scriptForm(bundle: Bundle, options: ScriptOptions) {
  const form = new FormData()
  form.append('metadata', new Blob([JSON.stringify(scriptMetadata(bundle, options))], { type: 'application/json' }))
  for (const [path, bytes] of bundle.worker) form.append(path, new File([bytes as Uint8Array<ArrayBuffer>], path, { type: moduleType(path) }))
  return form
}
