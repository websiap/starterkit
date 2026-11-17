// Static assets upload (Workers "direct upload"): a manifest of every file, an upload session that answers which
// hashes Cloudflare does not have yet, those files in buckets, and a completion JWT for the script upload.
import { ok, type Cf } from './cloudflare'

export type Manifest = Record<string, { hash: string; size: number }>

/** Workers static assets limits (free plan): files per version and bytes per file. */
export const MAX_ASSET_FILES = 20_000
export const MAX_ASSET_BYTES = 25 * 1024 * 1024

const TYPES: Record<string, string> = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  map: 'application/json', txt: 'text/plain', xml: 'application/xml', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/vnd.microsoft.icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', pdf: 'application/pdf',
  webmanifest: 'application/manifest+json', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg',
}
const extension = (path: string) => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
export const contentType = (path: string) => TYPES[extension(path)] ?? 'application/octet-stream'

export function base64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/**
 * Wrangler's hash scheme with SHA-256 instead of BLAKE3 (any 32 hex characters unique per content are accepted): the
 * first 32 hex characters of the hash of the base64 content followed by the extension.
 */
export async function assetHash(bytes: Uint8Array, path: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base64(bytes) + extension(path)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

/** The manifest of `files` (paths below client/), keyed `/<path>`. Throws when a limit is exceeded. */
export async function manifestOf(files: Map<string, Uint8Array>): Promise<Manifest> {
  if (files.size > MAX_ASSET_FILES) throw new Error(`Rilis berisi ${files.size} berkas statis; batas Workers ${MAX_ASSET_FILES}.`)
  const manifest: Manifest = {}
  for (const [path, bytes] of files) {
    if (bytes.length > MAX_ASSET_BYTES) throw new Error(`Berkas ${path} lebih dari 25 MB, batas Workers.`)
    manifest[`/${path}`] = { hash: await assetHash(bytes, path), size: bytes.length }
  }
  return manifest
}

/**
 * Uploads the files Cloudflare does not have yet and returns the completion JWT for the script's `assets.jwt`.
 * Safe to repeat: a second run uploads nothing.
 */
export async function uploadAssets(cf: Cf, accountId: string, scriptName: string, files: Map<string, Uint8Array>,
  progress: (done: number, total: number) => void = () => {}): Promise<string> {
  const manifest = await manifestOf(files)
  const session = ok<{ jwt: string; buckets?: string[][] | null }>(await cf({
    method: 'POST', path: `/accounts/${accountId}/workers/scripts/${scriptName}/assets-upload-session`, json: { manifest },
  }), 'Memulai unggah aset')
  const buckets = (session.buckets ?? []).filter(bucket => bucket.length)
  if (!buckets.length) return session.jwt
  const byHash = new Map(Object.entries(manifest).map(([path, entry]) => [entry.hash, path.slice(1)]))
  const total = buckets.reduce((sum, bucket) => sum + bucket.length, 0)
  let done = 0
  let completion: string | undefined
  for (const bucket of buckets) {
    const form = new FormData()
    for (const hash of bucket) {
      const path = byHash.get(hash)
      if (path === undefined) throw new Error(`Cloudflare meminta aset yang tidak dikenal (${hash}).`)
      form.append(hash, new File([base64(files.get(path)!)], hash, { type: contentType(path) }))
    }
    const response = await cf({ method: 'POST', path: `/accounts/${accountId}/workers/assets/upload?base64=true`, form, token: session.jwt })
    const result = ok<{ jwt?: string } | null>(response, 'Mengunggah aset')
    if (result?.jwt) completion = result.jwt
    done += bucket.length
    progress(done, total)
  }
  if (!completion) throw new Error('Cloudflare tidak mengirim token penyelesaian unggah aset. Coba lagi.')
  return completion
}
