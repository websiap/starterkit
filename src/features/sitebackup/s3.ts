// S3-compatible storage for backups (SPEC section 12): AWS Signature Version 4 with WebCrypto, no SDK. The Worker signs;
// the connector only ever gets presigned URLs for one object each, so it never holds the bucket's keys.

export interface S3Config {
  /** `https://<account>.r2.cloudflarestorage.com`, `https://s3.eu-central-1.amazonaws.com`, ... without the bucket. */
  endpoint: string
  region: string
  bucket: string
  accessKey: string
  secretKey: string
}

const encoder = new TextEncoder()

const hex = (bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')

export const sha256Hex = async (data: string | Uint8Array<ArrayBuffer>) =>
  hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? encoder.encode(data) : data))

async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(data))
}

/** RFC 3986 encoding as SigV4 wants it; `/` kept in paths. */
export function uriEncode(text: string, keepSlash = false): string {
  return [...encoder.encode(text)].map((byte) => {
    const char = String.fromCharCode(byte)
    if (/[A-Za-z0-9\-._~]/.test(char) || (keepSlash && char === '/')) return char
    return `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
  }).join('')
}

const amzDate = (now: Date) => now.toISOString().replace(/[-:]|\.\d{3}/g, '')

/**
 * Path-style URL of an object (or the bucket, for an empty key): works with R2, AWS, B2, Wasabi, MinIO, RustFS.
 * An empty bucket means the endpoint already names it (virtual-hosted style).
 */
function objectUrl(config: S3Config, key: string): URL {
  const segments = [config.endpoint.replace(/\/+$/, '')]
  if (config.bucket) segments.push(uriEncode(config.bucket))
  return new URL(`${segments.join('/')}/${key ? uriEncode(key, true) : ''}`)
}

interface Signing {
  method: string
  url: URL
  /** Lowercase names; `host` is added. */
  headers: Record<string, string>
  payloadHash: string
  now: Date
}

function canonicalQuery(url: URL): string {
  return [...url.searchParams.entries()]
    .map(([name, value]) => [uriEncode(name), uriEncode(value)])
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`).join('&')
}

async function signature(config: S3Config, { method, url, headers, payloadHash, now }: Signing) {
  const all: Record<string, string> = { ...headers, host: url.host }
  const names = Object.keys(all).sort()
  const signedHeaders = names.join(';')
  const canonical = [
    method,
    url.pathname,
    canonicalQuery(url),
    names.map(name => `${name}:${all[name]!.trim()}\n`).join(''),
    signedHeaders,
    payloadHash,
  ].join('\n')
  const date = amzDate(now)
  const scope = `${date.slice(0, 8)}/${config.region}/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', date, scope, await sha256Hex(canonical)].join('\n')
  let key: ArrayBuffer | Uint8Array<ArrayBuffer> = encoder.encode(`AWS4${config.secretKey}`)
  for (const part of [date.slice(0, 8), config.region, 's3', 'aws4_request']) key = await hmac(key, part)
  return { signedHeaders, scope, date, signature: hex(await hmac(key, toSign)) }
}

export interface PresignOptions {
  method: 'GET' | 'PUT'
  key: string
  expiresIn: number
  /** Headers the client must send with these exact values, such as `x-amz-checksum-sha256` (lowercase names). */
  headers?: Record<string, string>
  /** Extra query parameters, such as `partNumber` and `uploadId` for one part of a multipart upload. */
  query?: Record<string, string>
  now?: Date
}

/** A presigned URL (query authentication). The body is not signed (`UNSIGNED-PAYLOAD`); signed checksum headers guard it. */
export async function presign(config: S3Config, options: PresignOptions): Promise<string> {
  const now = options.now ?? new Date()
  const url = objectUrl(config, options.key)
  for (const [name, value] of Object.entries(options.query ?? {})) url.searchParams.set(name, value)
  const headers = options.headers ?? {}
  const date = amzDate(now)
  const names = Object.keys({ ...headers, host: '' }).sort().join(';')
  url.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256')
  url.searchParams.set('X-Amz-Credential', `${config.accessKey}/${date.slice(0, 8)}/${config.region}/s3/aws4_request`)
  url.searchParams.set('X-Amz-Date', date)
  url.searchParams.set('X-Amz-Expires', String(options.expiresIn))
  url.searchParams.set('X-Amz-SignedHeaders', names)
  const signed = await signature(config, { method: options.method, url, headers, payloadHash: 'UNSIGNED-PAYLOAD', now })
  url.searchParams.set('X-Amz-Signature', signed.signature)
  return url.toString()
}

export interface S3Request {
  method: 'GET' | 'PUT' | 'POST' | 'HEAD' | 'DELETE'
  key: string
  query?: Record<string, string>
  body?: string | Uint8Array<ArrayBuffer>
  headers?: Record<string, string>
  now?: Date
}

/** A request the Worker makes itself (header authentication, signed payload). */
export async function s3Fetch(config: S3Config, request: S3Request, fetcher: typeof fetch = fetch): Promise<Response> {
  const now = request.now ?? new Date()
  const url = objectUrl(config, request.key)
  for (const [name, value] of Object.entries(request.query ?? {})) url.searchParams.set(name, value)
  const body = request.body ?? ''
  const payloadHash = await sha256Hex(body)
  const headers: Record<string, string> = { ...request.headers, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate(now) }
  const signed = await signature(config, { method: request.method, url, headers, payloadHash, now })
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${signed.scope}, SignedHeaders=${signed.signedHeaders}, Signature=${signed.signature}`
  return fetcher(url.toString(), {
    method: request.method,
    headers: { ...headers, authorization },
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : body,
  })
}
