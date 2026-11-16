// Test helpers of the absensi plugin: the starter's (tests/helpers.ts) plus JPEG data, and an empty R2 bucket after each
// test (the shared setup empties only the Db object). Every absensi test file imports this module.
import { env } from 'cloudflare:workers'
import { afterEach } from 'vitest'

export * from '../../../tests/helpers'

afterEach(async () => {
  const { objects } = await env.FILES.list()
  if (objects.length) await env.FILES.delete(objects.map((object) => object.key))
})

/** The smallest thing that passes the server's JPEG check: the signature plus filler (the server does not decode the image). */
export const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9])
export function jpegDataUrl(bytes: Uint8Array = JPEG_BYTES) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192)) // chunked: spreading a whole large file overflows the stack
  return `data:image/jpeg;base64,${btoa(binary)}`
}
