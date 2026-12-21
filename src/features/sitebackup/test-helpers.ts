// A fake S3-compatible bucket for the Worker's tests, answering `fetch` for its endpoint and passing every other
// request to whatever `fetch` did before (the fake WordPress sites of sites/test-helpers.ts). It checks a signed
// Content-MD5 the way a real store does (TC-36); the signature itself is covered by s3.test.ts and the local RustFS.
import { vi } from 'vitest'
import { call } from '../../../tests/helpers'

export const S3_ENDPOINT = 'https://s3.example.test'
export const S3_SETTINGS = {
  'sitebackup.endpoint': S3_ENDPOINT,
  'sitebackup.region': 'auto',
  'sitebackup.bucket': 'jagawp-test',
  'sitebackup.accessKey': 'AKIDEXAMPLE',
  'sitebackup.secretKey': 'test-secret-key-1234567890',
}

export interface FakeS3 {
  objects: Map<string, Uint8Array<ArrayBuffer>>
  requests: { method: string; key: string; presigned: boolean }[]
  /** Store a body whatever its Content-MD5 says (a store that does not check). */
  ignoreChecksum: boolean
  /** Answer every request with this S3 error instead. */
  failWith: { status: number; code: string } | null
  /** Throw as if the endpoint could not be reached. */
  unreachable: boolean
  /** List two keys a page. */
  smallPages: boolean
}

const md5Base64 = async (body: Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('MD5', body))))
const error = (status: number, code: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`, { status })

export function fakeS3(): FakeS3 {
  const s3: FakeS3 = { objects: new Map(), requests: [], ignoreChecksum: false, failWith: null, unreachable: false, smallPages: false }
  const spy = vi.isMockFunction(globalThis.fetch) ? vi.mocked(globalThis.fetch) : vi.spyOn(globalThis, 'fetch')
  const before = spy.getMockImplementation()
  spy.mockImplementation(async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.origin !== S3_ENDPOINT) {
      if (before) return before(input, init)
      throw new Error(`Unexpected request in a test: ${request.url}`)
    }
    if (s3.unreachable) throw new TypeError('Network connection lost.')
    const [, bucket, ...rest] = url.pathname.split('/')
    const key = decodeURIComponent(rest.join('/'))
    s3.requests.push({ method: request.method, key, presigned: url.searchParams.has('X-Amz-Signature') })
    if (s3.failWith) return error(s3.failWith.status, s3.failWith.code)
    if (bucket !== S3_SETTINGS['sitebackup.bucket']) return error(404, 'NoSuchBucket')
    if (request.method === 'PUT') {
      const body = new Uint8Array(await request.arrayBuffer())
      const md5 = request.headers.get('content-md5')
      if (md5 && !s3.ignoreChecksum && md5 !== await md5Base64(body)) return error(400, 'BadDigest')
      s3.objects.set(key, body)
      return new Response(null, { status: 200 })
    }
    if (request.method === 'GET' && !key && url.searchParams.get('list-type') === '2') {
      // ListObjectsV2, two keys a page when `smallPages` is set, so tests can see paging.
      const prefix = url.searchParams.get('prefix') ?? ''
      const keys = [...s3.objects.keys()].filter(k => k.startsWith(prefix)).sort()
      const size = s3.smallPages ? 2 : 1000
      const start = Number(url.searchParams.get('continuation-token') ?? 0)
      const page = keys.slice(start, start + size)
      const more = start + size < keys.length
      return new Response(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>${more}</IsTruncated>${
        page.map(k => `<Contents><Key>${k}</Key><Size>${s3.objects.get(k)!.length}</Size></Contents>`).join('')}${
        more ? `<NextContinuationToken>${start + size}</NextContinuationToken>` : ''}</ListBucketResult>`, { status: 200 })
    }
    if (request.method === 'GET' || request.method === 'HEAD') {
      const body = s3.objects.get(key)
      if (!body) return error(404, 'NoSuchKey')
      return new Response(request.method === 'GET' ? body : null, { status: 200, headers: { 'content-length': String(body.length) } })
    }
    if (request.method === 'POST' && !key && url.searchParams.has('delete')) {
      const body = new Uint8Array(await request.arrayBuffer())
      if (request.headers.get('content-md5') !== await md5Base64(body)) return error(400, 'InvalidDigest')
      for (const [, deleted] of new TextDecoder().decode(body).matchAll(/<Key>([^<]*)<\/Key>/g)) s3.objects.delete(deleted!.replace(/&amp;/g, '&'))
      return new Response('<?xml version="1.0" encoding="UTF-8"?><DeleteResult></DeleteResult>', { status: 200 })
    }
    if (request.method === 'DELETE') {
      s3.objects.delete(key)
      return new Response(null, { status: 204 })
    }
    return error(405, 'MethodNotAllowed')
  })
  return s3
}

export async function saveStorage(cookie: string, changes: Record<string, unknown> = S3_SETTINGS) {
  const response = await call('/api/admin/settings/sitebackup', { method: 'PUT', cookie, body: { changes } })
  if (response.status !== 200) throw new Error(`Saving the backup settings answered ${response.status}: ${await response.text()}`)
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
const digest = async (algorithm: 'MD5' | 'SHA-256', data: Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest(algorithm, data))
async function gzip(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(text).body!.pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export interface FakeBackups {
  /** The files of wp-content: path → content. */
  files: Record<string, string>
  /** Each call's args, without the URLs' signatures checked (the fake S3 does that by checksum). */
  calls: { backup: string; index: string | null; urls: { key: string; url: string }[]; completed: string[] }[]
  /** Do not upload this key, yet answer done (what TC-36's check must catch). */
  skip: string | null
}

/**
 * The connector's `backup_step` on a fake site (sites/test-helpers.ts), simplified: the first call asks for URLs for
 * every item at once (each file as a blob, one database part, the manifest, and the index with what the previous
 * index held), the second uploads them through those URLs and answers done.
 */
export function fakeBackupConnector(site: { id: number; handle: Record<string, (args: Record<string, unknown>) => Response | Promise<Response>> }): FakeBackups {
  const fake: FakeBackups = { files: { 'uploads/a.jpg': 'gambar a', 'plugins/x/x.php': '<?php // x' }, calls: [], skip: null }
  const pending = new Map<string, Map<string, Uint8Array<ArrayBuffer>>>()
  site.handle.backup_step = async (args) => {
    const backup = String(args.backup)
    const urls = (args.urls ?? []) as { key: string; url: string }[]
    fake.calls.push({ backup, index: (args.index as string | null) ?? null, urls, completed: (args.completed ?? []) as string[] })
    const base = { files: Object.keys(fake.files).length, bytes: Object.values(fake.files).reduce((n, f) => n + f.length, 0), complete: [] }
    let items = pending.get(backup)
    if (!items) {
      let known: Record<string, unknown> = {}
      if (args.index) known = JSON.parse(await new Response(new Response(await (await fetch(String(args.index))).arrayBuffer()).body!.pipeThrough(new DecompressionStream('gzip'))).text()).items
      items = new Map()
      const index: Record<string, [string, number, number]> = { ...known as Record<string, [string, number, number]> }
      const files: [string, number, number, string][] = []
      for (const [path, text] of Object.entries(fake.files)) {
        const data = new TextEncoder().encode(text)
        const sha = await digest('SHA-256', data)
        files.push([path, data.length, 1_700_000_000, sha])
        if (!index[sha]) items.set(`blobs/${sha}`, data)
        index[sha] = [`blobs/${sha}`, 0, data.length]
      }
      const dump = await gzip('DROP TABLE IF EXISTS `wp_posts`;\n')
      items.set('@db/db-0001.sql.gz', dump)
      const body = JSON.stringify({ v: 1, backup, site: site.id, created: new Date().toISOString(), home: 'https://wp.example.com', wp: '7.2', prefix: 'wp_', files, db: [['db-0001.sql.gz', dump.length, await digest('SHA-256', dump)]] })
      items.set('@backup/manifest.json.gz', await gzip(`${body}\n${'a'.repeat(64)}\n`))
      items.set('@backup/index.json.gz', await gzip(JSON.stringify({ v: 1, items: index })))
      pending.set(backup, items)
    }
    for (const { key, url } of urls) {
      const data = items.get(key)
      if (!data || key === fake.skip) continue
      const response = await fetch(url, { method: 'PUT', body: data, headers: { 'content-md5': btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('MD5', data)))) } })
      if (response.ok) items.delete(key)
      // The real connector gives up on an item after three refusals; this one at once.
      else return Response.json({ ok: false, error: 'failed', code: 'backup_s3', message: `Penyimpanan menolak unggahan (HTTP ${response.status}, ${/<Code>([^<]+)/.exec(await response.text())?.[1]}).` }, { status: 422 })
    }
    if (fake.skip) items.delete(fake.skip)
    if (!items.size) return Response.json({ ok: true, ...base, phase: 'done', need: [], done: true, new_bytes: 0, db_bytes: 30 })
    const need = await Promise.all([...items].map(async ([key, data]) => ({ key, size: data.length, md5: await digest('MD5', data) })))
    return Response.json({ ok: true, ...base, phase: 'upload', need, done: false })
  }
  return fake
}
