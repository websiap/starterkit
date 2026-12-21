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
}

const md5Base64 = async (body: Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('MD5', body))))
const error = (status: number, code: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`, { status })

export function fakeS3(): FakeS3 {
  const s3: FakeS3 = { objects: new Map(), requests: [], ignoreChecksum: false, failWith: null, unreachable: false }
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
    if (request.method === 'GET' || request.method === 'HEAD') {
      const body = s3.objects.get(key)
      if (!body) return error(404, 'NoSuchKey')
      return new Response(request.method === 'GET' ? body : null, { status: 200, headers: { 'content-length': String(body.length) } })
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
