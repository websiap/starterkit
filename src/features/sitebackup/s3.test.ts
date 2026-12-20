import { describe, expect, it } from 'vitest'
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
