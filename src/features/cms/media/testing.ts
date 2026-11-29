// Test helpers for media uploads, shared by the CMS test files (not a test file itself, so importing it registers no tests).
import { exports } from 'cloudflare:workers'
import { ORIGIN } from '../../../../tests/helpers'

/** The smallest bytes that pass the PNG signature check. */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])

export function uploadFile(cookie: string, bytes: Uint8Array, name = 'foto.png', type = 'image/png') {
  const form = new FormData()
  form.set('file', new File([bytes.slice().buffer as ArrayBuffer], name, { type }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
