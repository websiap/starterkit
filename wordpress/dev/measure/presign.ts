// Phase 5 design measurements: reads lines `path<TAB>sha256hex<TAB>md5hex<TAB>size` from stdin and prints JSON
// [{path, url, headers}] of presigned PUTs. Mode (argv[2]): sha256 | md5 | none | bad (a wrong sha256 on purpose).
// Endpoint from S3_ENDPOINT (default the local RustFS); creates the bucket first.
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { text } from 'node:stream/consumers'
import { presign, s3Fetch, type S3Config } from '../../../src/features/sitebackup/s3'

const config: S3Config = {
  endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9010', region: process.env.S3_REGION ?? 'us-east-1',
  bucket: process.env.S3_BUCKET ?? 'jagawp', accessKey: process.env.S3_ACCESS ?? 'jagawplocal', secretKey: process.env.S3_SECRET ?? 'jagawplocalsecret',
}
const mode = process.argv[2] ?? 'sha256'
const made = await s3Fetch(config, { method: 'PUT', key: '' })
if (![200, 409].includes(made.status)) console.error('bucket:', made.status, await made.text())
const b64 = (hex: string) => Buffer.from(hex, 'hex').toString('base64')
const lines = (await text(process.stdin)).trim().split('\n')
const out = []
for (const line of lines) {
  const [path, sha, md5] = line.split('\t') as [string, string, string]
  const headers: Record<string, string> =
    mode === 'sha256' ? { 'x-amz-checksum-sha256': b64(sha) }
      : mode === 'bad' ? { 'x-amz-checksum-sha256': b64('00'.repeat(32)) }
        : mode === 'md5' ? { 'content-md5': b64(md5) }
          : mode === 'badmd5' ? { 'content-md5': b64('00'.repeat(16)) } : {}
  out.push({ path, url: await presign(config, { method: 'PUT', key: `measure/${mode}/${sha}`, expiresIn: 900, headers }), headers })
}
console.log(JSON.stringify(out))
