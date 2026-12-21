// The dashboard's side of a backup's steps (docs/jagawp/phases/F5-backup.md), without the database: presigned URLs for
// what the connector asks for, multipart uploads, and the final check that every object a backup needs is in the
// bucket. The Durable Object's job (jobs.ts) and the connector's own test (wordpress/jagawp-connector/tests/backup.ts)
// both use it.
import { presign, s3Fetch, type S3Config } from './s3'

/** How long a presigned URL works: one step's uploads, with room for a slow site. */
export const URL_SECONDS = 900
/** ListObjectsV2 pages one verify step reads (1,000 keys each). */
export const LIST_PAGES = 10
/** Multipart uploads one step may create or complete, so a step's S3 requests stay few. */
export const MULTIPART_PER_STEP = 2

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const OWN = /^@(?:db\/db-\d{4}\.sql\.gz|backup\/(?:manifest|index)\.json\.gz)$/
const SHARED = /^(?:blobs\/[0-9a-f]{64}|packs\/[0-9a-f]{32})$/
const MD5 = /^[0-9a-f]{32}$/

export const siteFolder = (siteId: number) => `sites/${siteId}/`
export const backupFolder = (siteId: number, backup: string) => `sites/${siteId}/backups/${backup}/`

/**
 * The bucket key for a key the connector names: shared content (`blobs/<sha256>`, `packs/<id>`) under the site's folder,
 * and the backup's own files (`@db/db-0001.sql.gz`, `@backup/manifest.json.gz`) under the backup's folder. Null for
 * anything else: a connector can never have a URL outside its own site.
 */
export function bucketKey(siteId: number, backup: string, key: string): string | null {
  if (!UUID.test(backup)) return null
  if (SHARED.test(key)) return siteFolder(siteId) + key
  if (OWN.test(key)) return backupFolder(siteId, backup) + key.slice(key.indexOf('/') + 1)
  return null
}

export type Need = { key: string; size: number; md5: string; part?: number; parts?: number }
export type UrlFor = { key: string; part?: number; url: string }
/** Multipart uploads in progress: connector key → S3 upload id. */
export type Uploads = Record<string, string>

const hexToBase64 = (hex: string) => btoa(String.fromCharCode(...hex.match(/../g)!.map(byte => parseInt(byte, 16))))
const xmlValue = (xml: string, tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1]
const unescapeXml = (text: string) => text.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export class S3Error extends Error {}
/** The connector asked for something it may not have (a key outside its site, a malformed checksum). */
export class BadAnswer extends Error {}

async function expectOk(response: Response, doing: string): Promise<string> {
  const text = await response.text()
  if (!response.ok) throw new S3Error(`Penyimpanan menjawab HTTP ${response.status} saat ${doing}${xmlValue(text, 'Code') ? ` (${xmlValue(text, 'Code')})` : ''}.`)
  return text
}

/**
 * Presigned PUTs for what the connector asks for, with its Content-MD5 signed in. A part of a large file belongs to a
 * multipart upload, created here when its first part is asked for (at most MULTIPART_PER_STEP new ones; the others wait).
 * Throws for a key outside the site's folder or a malformed checksum (a connector that misbehaves).
 */
export async function presignNeeds(config: S3Config, siteId: number, backup: string, needs: Need[], uploads: Uploads, fetcher: typeof fetch = fetch) {
  const urls: UrlFor[] = []
  let created = 0
  for (const need of needs) {
    const key = bucketKey(siteId, backup, need.key)
    if (!key || !MD5.test(need.md5) || !Number.isSafeInteger(need.size) || need.size < 0) throw new BadAnswer(`The connector asked for a URL it may not have: ${need.key}`)
    const headers = { 'content-md5': hexToBase64(need.md5) }
    if (!need.part) {
      urls.push({ key: need.key, url: await presign(config, { method: 'PUT', key, expiresIn: URL_SECONDS, headers }) })
      continue
    }
    if (!Number.isInteger(need.part) || need.part < 1 || need.part > 10_000) throw new BadAnswer(`Bad part number for ${need.key}`)
    if (!uploads[need.key]) {
      if (created >= MULTIPART_PER_STEP) continue
      const xml = await expectOk(await s3Fetch(config, { method: 'POST', key, query: { uploads: '' } }, fetcher), 'memulai unggahan bertahap')
      const id = xmlValue(xml, 'UploadId')
      if (!id) throw new S3Error('Penyimpanan tidak memberi UploadId untuk unggahan bertahap.')
      uploads[need.key] = unescapeXml(id)
      created++
    }
    urls.push({ key: need.key, part: need.part, url: await presign(config, { method: 'PUT', key, expiresIn: URL_SECONDS, headers, query: { partNumber: String(need.part), uploadId: uploads[need.key]! } }) })
  }
  return urls
}

/** Finishes the multipart uploads whose parts are all in. Returns the connector keys finished (to acknowledge). */
export async function completeUploads(config: S3Config, siteId: number, backup: string, complete: { key: string; etags: string[] }[], uploads: Uploads, fetcher: typeof fetch = fetch) {
  const done: string[] = []
  for (const { key, etags } of complete.slice(0, MULTIPART_PER_STEP)) {
    const target = bucketKey(siteId, backup, key)
    const id = uploads[key]
    if (!target || !id) throw new BadAnswer(`No multipart upload for ${key}`)
    const body = `<CompleteMultipartUpload>${etags.map((etag, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${escapeXml(etag)}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
    const xml = await expectOk(await s3Fetch(config, { method: 'POST', key: target, query: { uploadId: id }, body, headers: { 'content-type': 'application/xml' } }, fetcher), 'menyelesaikan unggahan bertahap')
    // S3 may answer 200 with an error inside the body.
    if (/<Error>/.test(xml)) throw new S3Error(`Penyimpanan menolak menyelesaikan unggahan bertahap (${xmlValue(xml, 'Code') ?? 'galat'}).`)
    delete uploads[key]
    done.push(key)
  }
  return done
}

async function gunzip(bytes: ArrayBuffer): Promise<string> {
  const stream = new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

export interface Manifest {
  v: 1
  backup: string
  site: number
  created: string
  home: string
  wp: string
  prefix: string
  /** path under wp-content, size, mtime, SHA-256 */
  files: [string, number, number, string][]
  /** part name, size (gzipped), SHA-256 */
  db: [string, number, string][]
}
export type Index = Record<string, [string, number, number]>

const SHA = /^[0-9a-f]{64}$/

/** A manifest as stored (JSON body, newline, HMAC, newline). The HMAC is the site's to check, never the dashboard's. */
export function parseManifest(text: string): Manifest | null {
  const match = /^([^\n]+)\n([0-9a-f]{64})\n$/.exec(text)
  if (!match) return null
  let body: Manifest
  try {
    body = JSON.parse(match[1]!)
  } catch {
    return null
  }
  const ok = body?.v === 1 && UUID.test(body.backup) && Number.isInteger(body.site) && Array.isArray(body.files) && Array.isArray(body.db)
    && body.files.every(f => Array.isArray(f) && typeof f[0] === 'string' && Number.isSafeInteger(f[1]) && SHA.test(f[3]))
    && body.db.every(d => Array.isArray(d) && /^db-\d{4}\.sql\.gz$/.test(d[0]) && Number.isSafeInteger(d[1]) && SHA.test(d[2]))
  return ok ? body : null
}

export function parseIndex(text: string): Index | null {
  try {
    const parsed = JSON.parse(text) as { v?: unknown; items?: unknown }
    if (parsed.v !== 1 || !parsed.items || typeof parsed.items !== 'object') return null
    for (const [sha, entry] of Object.entries(parsed.items as Record<string, unknown>)) {
      if (!SHA.test(sha) || !Array.isArray(entry) || typeof entry[0] !== 'string' || !SHARED.test(entry[0]) || !Number.isSafeInteger(entry[1]) || !Number.isSafeInteger(entry[2])) return null
    }
    return parsed.items as Index
  } catch {
    return null
  }
}

export async function readObject(config: S3Config, key: string, fetcher: typeof fetch = fetch): Promise<ArrayBuffer | null> {
  const response = await s3Fetch(config, { method: 'GET', key }, fetcher)
  if (response.status === 404) return null
  if (!response.ok) await expectOk(response, `membaca ${key}`)
  return response.arrayBuffer()
}

/** What a backup needs in the bucket: each key and the least size it must have (a pack holds many contents). */
export type Required = Record<string, number>

export type VerifyStart = { required: Required; manifest: Manifest } | { error: string }

/**
 * Reads the backup's manifest and index and works out every object it needs: each file's content (blob or pack, by
 * the index) and each database part. Missing or unreadable means the backup failed (TC-36).
 */
export async function requiredObjects(config: S3Config, siteId: number, backup: string, fetcher: typeof fetch = fetch): Promise<VerifyStart> {
  const folder = backupFolder(siteId, backup)
  const [manifestBytes, indexBytes] = await Promise.all([readObject(config, `${folder}manifest.json.gz`, fetcher), readObject(config, `${folder}index.json.gz`, fetcher)])
  if (!manifestBytes) return { error: 'Daftar file backup tidak ada di penyimpanan.' }
  if (!indexBytes) return { error: 'Indeks backup tidak ada di penyimpanan.' }
  const manifest = parseManifest(await gunzip(manifestBytes).catch(() => ''))
  if (!manifest || manifest.backup !== backup || manifest.site !== siteId) return { error: 'Daftar file backup di penyimpanan rusak.' }
  const index = parseIndex(await gunzip(indexBytes).catch(() => ''))
  if (!index) return { error: 'Indeks backup di penyimpanan rusak.' }
  const required: Required = {}
  const need = (key: string, size: number) => { required[key] = Math.max(required[key] ?? 0, size) }
  for (const [path, , , sha] of manifest.files) {
    const entry = index[sha]
    if (!entry) return { error: `Isi file ${path} tidak tercatat di indeks backup.` }
    need(siteFolder(siteId) + entry[0], entry[1] + entry[2])
  }
  for (const [name, size] of manifest.db) need(folder + name, size)
  return { required, manifest }
}

export type ListPage = { done: boolean; token: string | null; used: number }

/**
 * Lists the site's folder from `token`, up to LIST_PAGES pages, removing from `required` each key found big enough,
 * and adding up the folder's size. A key found too small stays required (it fails the check).
 */
export async function listSite(config: S3Config, siteId: number, required: Required, token: string | null, fetcher: typeof fetch = fetch): Promise<ListPage> {
  let used = 0
  let next = token
  for (let page = 0; page < LIST_PAGES; page++) {
    const { objects, next: after } = await listPage(config, siteFolder(siteId), next, fetcher)
    for (const { key, size } of objects) {
      used += Math.max(0, size)
      if (key in required && size >= required[key]!) delete required[key]
    }
    next = after
    if (!next) return { done: true, token: null, used }
  }
  return { done: false, token: next, used }
}

const md5Base64 = async (body: Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('MD5', body))))

/** Deletes up to 1,000 keys in one request (DeleteObjects; S3 wants its body's Content-MD5). */
export async function deleteObjects(config: S3Config, keys: string[], fetcher: typeof fetch = fetch): Promise<void> {
  if (!keys.length) return
  if (keys.length > 1000) throw new Error('DeleteObjects takes at most 1,000 keys')
  const body: Uint8Array<ArrayBuffer> = new TextEncoder().encode(`<Delete><Quiet>true</Quiet>${keys.map(key => `<Object><Key>${escapeXml(key)}</Key></Object>`).join('')}</Delete>`)
  const xml = await expectOk(await s3Fetch(config, { method: 'POST', key: '', query: { delete: '' }, body, headers: { 'content-md5': await md5Base64(body), 'content-type': 'application/xml' } }, fetcher), 'menghapus backup lama')
  if (/<Error>/.test(xml)) throw new S3Error(`Penyimpanan menolak menghapus sebagian objek (${xmlValue(xml, 'Code') ?? 'galat'}).`)
}

export async function gzipText(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(text).body!.pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Writes an index (the Worker's own PUT, after retention dropped what no kept backup uses). Returns its size. */
export async function writeIndex(config: S3Config, key: string, index: Index, fetcher: typeof fetch = fetch): Promise<number> {
  const body = await gzipText(JSON.stringify({ v: 1, items: index }))
  await expectOk(await s3Fetch(config, { method: 'PUT', key, body, headers: { 'content-md5': await md5Base64(body) } }, fetcher), 'menulis indeks backup')
  return body.length
}

export const gunzipBytes = gunzip

/** Reads a gzipped object as text, or null when it is missing. */
export async function readGzip(config: S3Config, key: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const bytes = await readObject(config, key, fetcher)
  return bytes ? gunzip(bytes).catch(() => '') : null
}

/** Lists keys and sizes under a prefix, one page (1,000 keys). */
export async function listPage(config: S3Config, prefix: string, token: string | null, fetcher: typeof fetch = fetch) {
  const query: Record<string, string> = { 'list-type': '2', prefix, 'max-keys': '1000' }
  if (token) query['continuation-token'] = token
  const xml = await expectOk(await s3Fetch(config, { method: 'GET', key: '', query }, fetcher), 'mendaftar isi penyimpanan')
  const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, block]) => ({ key: unescapeXml(xmlValue(block!, 'Key') ?? ''), size: Number(xmlValue(block!, 'Size') ?? 0) }))
  const next = xmlValue(xml, 'IsTruncated') === 'true' ? unescapeXml(xmlValue(xml, 'NextContinuationToken') ?? '') || null : null
  return { objects, next }
}
