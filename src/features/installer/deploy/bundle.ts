// A release zip (scripts/release.ts), unpacked in the browser: release.json, the Worker (worker/ with its generated
// wrangler.json), and the static assets (client/).
import { unzipSync } from 'fflate'
import type { Release } from '../contract'

/** The parts of the generated wrangler.json the installer reads. */
export type WranglerJson = {
  name: string
  main: string
  compatibility_date: string
  compatibility_flags?: string[]
  vars?: Record<string, unknown>
  secrets?: { required?: string[] }
  durable_objects?: { bindings?: { name: string; class_name: string; script_name?: string }[] }
  migrations?: WranglerMigration[]
  r2_buckets?: { binding: string; bucket_name: string }[]
  assets?: { directory?: string; binding?: string; html_handling?: string; not_found_handling?: string; run_worker_first?: boolean | string[] }
  triggers?: { crons?: string[] }
  observability?: Record<string, unknown>
  [key: string]: unknown
}
export type WranglerMigration = {
  tag: string
  new_classes?: string[]
  new_sqlite_classes?: string[]
  renamed_classes?: { from: string; to: string }[]
  deleted_classes?: string[]
}

export type Bundle = {
  release: Release
  wrangler: WranglerJson
  /** worker/ files by path below it (index.js, ...), without wrangler.json and source maps. */
  worker: Map<string, Uint8Array>
  /** client/ files by path below it, without .assetsignore and what it lists, and without the rule files below. */
  client: Map<string, Uint8Array>
  /**
   * The text of `client/_headers` and `client/_redirects`. Like Wrangler, the installer does not upload them as assets
   * but sends them with the script (`assets.config`), so Cloudflare applies them to the static files.
   */
  assetRules: AssetRules
}

/** Files at the root of the assets that hold rules for them, not content (Wrangler's names). */
export const ASSET_RULE_FILES = ['_headers', '_redirects'] as const
export type AssetRules = Partial<Record<(typeof ASSET_RULE_FILES)[number], string>>

/** SHA-256 of `bytes`, lowercase hex. */
export async function sha256Hex(bytes: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * `.assetsignore` (gitignore-like, as Wrangler reads it): a pattern without `/` matches a file name at any depth,
 * one with `/` the path from the folder; `*` is any run of characters but `/`. Enough for what Vite writes there.
 */
export function assetsIgnore(text: string): (path: string) => boolean {
  const patterns = text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#') && !line.startsWith('!'))
    .map(line => {
      const anchored = line.replace(/^\//, '').replace(/\/$/, '')
      const regex = new RegExp('^' + anchored.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '(/.*)?$')
      return { regex, anywhere: !line.includes('/') }
    })
  return path => path === '.assetsignore' || patterns.some(({ regex, anywhere }) =>
    regex.test(path) || (anywhere && path.split('/').some((_, i, parts) => regex.test(parts.slice(i).join('/')))))
}

const decoder = new TextDecoder()

/** Unpacks a release zip. Throws an Indonesian message when it is not one. */
export function readBundle(zip: Uint8Array): Bundle {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(zip)
  } catch {
    throw new Error('Berkas rilis rusak (bukan zip yang valid).')
  }
  const text = (path: string) => files[path] ? decoder.decode(files[path]) : null
  const releaseText = text('release.json')
  const wranglerText = text('worker/wrangler.json')
  if (!releaseText || !wranglerText) throw new Error('Berkas rilis tidak lengkap (release.json atau worker/wrangler.json tidak ada).')
  const release = JSON.parse(releaseText) as Release
  if (release.format !== 1) throw new Error(`Format rilis ${String(release.format)} belum didukung installer ini.`)
  const wrangler = JSON.parse(wranglerText) as WranglerJson
  const ignored = assetsIgnore(text('client/.assetsignore') ?? '')
  const worker = new Map<string, Uint8Array>()
  const client = new Map<string, Uint8Array>()
  const assetRules: AssetRules = {}
  for (const [path, bytes] of Object.entries(files)) {
    if (path.endsWith('/')) continue
    if (path.startsWith('worker/')) {
      const rest = path.slice('worker/'.length)
      if (rest !== 'wrangler.json' && !rest.endsWith('.map')) worker.set(rest, bytes)
    } else if (path.startsWith('client/')) {
      const rest = path.slice('client/'.length)
      const rule = ASSET_RULE_FILES.find(name => name === rest)
      if (rule) assetRules[rule] = decoder.decode(bytes)
      else if (!ignored(rest)) client.set(rest, bytes)
    }
  }
  if (!worker.has(wrangler.main)) throw new Error(`Berkas rilis tidak berisi modul utama Worker (${wrangler.main}).`)
  return { release, wrangler, worker, client, assetRules }
}
