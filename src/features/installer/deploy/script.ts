// The Worker script upload (PUT /accounts/:account/workers/scripts/:name): one multipart body with the metadata
// (bindings, Durable Object migrations, secrets, assets, tags) and the modules. What `wrangler deploy` would send for
// the generated wrangler.json, for the subset of bindings the usecases use.
import type { Bundle, WranglerJson, WranglerMigration } from './bundle'

/** Tags the installer puts on scripts it made, to find its installations in an account. */
export const INSTALLER_TAG = 'installer'
export const scriptTags = (usecase: string, version: string) => [INSTALLER_TAG, `usecase:${usecase}`, `version:${version}`]

/** The R2 bucket for a binding: `<worker>-files` for the first, `<worker>-<binding>` for any other (decision 14). */
export const bucketName = (workerName: string, index: number, binding: string) =>
  index === 0 ? `${workerName}-files` : `${workerName}-${binding.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

export const r2Buckets = (bundle: Bundle, workerName: string) =>
  (bundle.wrangler.r2_buckets ?? []).map((bucket, index) => ({ binding: bucket.binding, name: bucketName(workerName, index, bucket.binding) }))

// Binding kinds a generated wrangler.json may list that the installer cannot create yet.
const UNSUPPORTED_LISTS = ['kv_namespaces', 'd1_databases', 'services', 'analytics_engine_datasets', 'dispatch_namespaces', 'mtls_certificates',
  'pipelines', 'vectorize', 'hyperdrive', 'send_email', 'workflows', 'ratelimits', 'secrets_store_secrets', 'worker_loaders', 'ai_search_namespaces',
  'ai_search', 'agent_memory', 'k2', 'artifacts', 'flagship', 'vpc_services', 'vpc_networks', 'containers', 'tail_consumers']
const UNSUPPORTED_OBJECTS = ['ai', 'browser', 'images', 'version_metadata', 'media']

/** Binding kinds in `wrangler` the installer cannot set up. Empty when it can install the release. */
export function unsupportedBindings(wrangler: WranglerJson): string[] {
  const found = UNSUPPORTED_LISTS.filter(key => Array.isArray(wrangler[key]) && (wrangler[key] as unknown[]).length > 0)
  for (const key of UNSUPPORTED_OBJECTS) if (wrangler[key] && typeof wrangler[key] === 'object' && Object.keys(wrangler[key] as object).length) found.push(key)
  const queues = wrangler.queues as { producers?: unknown[]; consumers?: unknown[] } | undefined
  if (queues?.producers?.length || queues?.consumers?.length) found.push('queues')
  if (wrangler.durable_objects?.bindings?.some(binding => binding.script_name)) found.push('durable_objects (script_name)')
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
    ...Object.entries(wrangler.vars ?? {}).map(([name, value]) =>
      typeof value === 'string' ? { type: 'plain_text', name, text: value } : { type: 'json', name, json: value }),
    ...Object.entries(options.secrets).map(([name, text]) => ({ type: 'secret_text', name, text })),
  ]
  if (wrangler.assets?.binding) bindings.push({ type: 'assets', name: wrangler.assets.binding })
  const migrations = migrationsAfter(wrangler.migrations, options.migrationTag)
  const assetsConfig = Object.fromEntries((['html_handling', 'not_found_handling', 'run_worker_first'] as const)
    .flatMap(key => wrangler.assets?.[key] === undefined ? [] : [[key, wrangler.assets[key]]]))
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
