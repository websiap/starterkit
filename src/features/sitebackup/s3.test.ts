import { describe, expect, it } from 'vitest'
import vectors from '../../../wordpress/jagawp-connector/tests/vectors.json'
import { bucketKey, parseIndex, parseManifest } from './run'
import { presign, s3Fetch, uriEncode, type S3Config } from './s3'

// AWS's published examples ("Authenticating Requests: Using Query Parameters" and "Using the Authorization Header").
const AWS: S3Config = {
  endpoint: 'https://examplebucket.s3.amazonaws.com',
  region: 'us-east-1',
  bucket: '',
  accessKey: 'AKIAIOSFODNN7EXAMPLE',
  secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
}
const now = new Date('2013-05-24T00:00:00Z')

describe('SigV4', () => {
  it('presigns a GET as in AWS example', async () => {
    const url = new URL(await presign(AWS, { method: 'GET', key: 'test.txt', expiresIn: 86400, now }))
    expect(url.searchParams.get('X-Amz-Signature')).toBe('aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404')
    expect(url.searchParams.get('X-Amz-Credential')).toBe('AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request')
  })

  it('signs a header-authenticated GET as in AWS example', async () => {
    let sent: Headers | undefined
    const fetcher = (async (_url: string, init: RequestInit) => { sent = new Headers(init.headers); return new Response('') }) as unknown as typeof fetch
    await s3Fetch(AWS, { method: 'GET', key: 'test.txt', headers: { range: 'bytes=0-9' }, now }, fetcher)
    expect(sent?.get('authorization')).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
  })

  it('encodes keys the SigV4 way', () => {
    expect(uriEncode('wp-content/a b+ü.txt', true)).toBe('wp-content/a%20b%2B%C3%BC.txt')
    expect(uriEncode('a/b')).toBe('a%2Fb')
  })
})

describe('backup formats', () => {
  it('reads the connector\'s signed file list (shared vector)', () => {
    const manifest = parseManifest(vectors.backup.manifest)
    expect(manifest).toMatchObject({ backup: '0f8fad5b-d9cb-469f-a165-70867728950e', site: 42, prefix: 'wp_' })
    expect(manifest?.files[0]![0]).toBe('uploads/2026/12/foto ü.jpg')
    expect(parseManifest(vectors.backup.manifest.replace(/\n[0-9a-f]{64}\n$/, '\n'))).toBeNull()
    expect(parseManifest(vectors.backup.body)).toBeNull()
  })

  it('keeps every key inside the site\'s folder', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect(bucketKey(7, id, `blobs/${'a'.repeat(64)}`)).toBe(`sites/7/blobs/${'a'.repeat(64)}`)
    expect(bucketKey(7, id, `packs/${'b'.repeat(32)}`)).toBe(`sites/7/packs/${'b'.repeat(32)}`)
    expect(bucketKey(7, id, '@db/db-0001.sql.gz')).toBe(`sites/7/backups/${id}/db-0001.sql.gz`)
    expect(bucketKey(7, id, '@backup/manifest.json.gz')).toBe(`sites/7/backups/${id}/manifest.json.gz`)
    for (const key of ['../8/blobs/x', 'blobs/../../8', '@db/../x', '@backup/other.json', `blobs/${'A'.repeat(64)}`, 'sites/8/blobs/x']) expect(bucketKey(7, id, key)).toBeNull()
    expect(bucketKey(7, '../x', `blobs/${'a'.repeat(64)}`)).toBeNull()
  })

  it('refuses an index entry outside the shared folders', () => {
    expect(parseIndex(JSON.stringify({ v: 1, items: { ['a'.repeat(64)]: [`blobs/${'a'.repeat(64)}`, 0, 5] } }))).not.toBeNull()
    expect(parseIndex(JSON.stringify({ v: 1, items: { ['a'.repeat(64)]: ['backups/x/db-0001.sql.gz', 0, 5] } }))).toBeNull()
  })
})
