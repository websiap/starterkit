// Uploaded files (docs/donations/DESIGN.md §6). Runs in the Worker routes: R2 is reached from there, the record and
// its authorization from the Durable Object. The type is read from the bytes, never from the name or the browser.

export type FileType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'
export const IMAGE_LIMIT = 5 * 1024 * 1024
export const PDF_LIMIT = 10 * 1024 * 1024

/** The file's type from its first bytes, or null for anything else (HTML, SVG, scripts, archives…). */
export function sniff(bytes: Uint8Array): FileType | null {
  const starts = (...values: number[]) => values.every((value, i) => bytes[i] === value)
  const ascii = (at: number, text: string) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0))
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  if (ascii(0, '%PDF-')) return 'application/pdf'
  return null
}

export type CheckedFile = { bytes: Uint8Array; type: FileType; size: number; sha256: string }

/** Reads and checks an uploaded file: allowed type by content, size within its type's limit. */
export async function checkFile(file: unknown, allowPdf: boolean): Promise<CheckedFile | { error: string; status: 400 | 413 | 415 }> {
  if (!(file instanceof File) || file.size === 0) return { error: 'Pilih berkas untuk diunggah.', status: 400 }
  if (file.size > PDF_LIMIT) return { error: 'Berkas lebih besar dari 10 MB.', status: 413 }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniff(bytes)
  if (!type || (type === 'application/pdf' && !allowPdf)) return { error: allowPdf ? 'Gunakan foto (JPG, PNG, WebP) atau PDF.' : 'Gunakan foto (JPG, PNG, WebP).', status: 415 }
  if (type !== 'application/pdf' && bytes.length > IMAGE_LIMIT) return { error: 'Foto lebih besar dari 5 MB.', status: 413 }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return { bytes, type, size: bytes.length, sha256: [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('') }
}

/** A fresh key for a private object: random, so it says nothing about its owner or content. */
export const privateKey = () => `private/${crypto.randomUUID()}`

/** A fresh key for a public object: random and immutable, served from the site's own /media/ route. */
export const publicKey = () => `public/${crypto.randomUUID()}`

/** Headers for private pages and API answers (DESIGN §6): never cached, never indexed, never leaked by referrer. */
export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}

/** Headers for a private file shown in the browser: never cached, never sniffed, never run. */
export const privateFileHeaders = (type: string, size: number) => ({
  'Content-Type': type,
  'Content-Length': String(size),
  'Content-Disposition': 'inline',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
})

/** Headers for a public media object: cacheable anywhere, because its key is immutable and never reused. */
export const publicFileHeaders = (type: string, size: number) => ({
  'Content-Type': type,
  'Content-Length': String(size),
  'Content-Disposition': 'inline',
  'Cache-Control': 'public, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
})

/** The /api/media/ path an object key is served from (the public media route), and the key such a path names
 *  (public keys only, exact shape). */
export const MEDIA_PREFIX = '/api/media/'
export const mediaPath = (key: string) => `${MEDIA_PREFIX}${key}`
export const keyOfMediaPath = (path: string): string | null => {
  if (!path.startsWith(MEDIA_PREFIX)) return null
  const key = path.slice(MEDIA_PREFIX.length)
  return /^public\/[0-9a-f-]{36}$/.test(key) ? key : null
}
