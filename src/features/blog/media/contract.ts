// The blog's media library (docs/blog/SPEC.md §1 "Media"). SQLite keeps the metadata and uses; R2 keeps the bytes.
// Pure. Sniffing and file names copied from usecase/cms `media/contract.ts`.

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024
export const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'] as const
export type MediaType = (typeof MEDIA_TYPES)[number]
export const FILE_NAME_MAX = 200
export const ALT_MAX = 200

export type MediaItem = {
  id: number
  fileName: string
  contentType: MediaType
  size: number
  alt: string
  url: string
  createdAt: string
  /** Posts and pages that use it (cover or body), in any status. */
  uses: number
}
export type MediaUse = { owner: 'post' | 'page'; id: number; title: string }

const starts = (bytes: Uint8Array, signature: number[], offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte)
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0))

/**
 * The image type the bytes really are, from their signature, or null. The declared Content-Type is never trusted, so
 * an HTML or SVG file renamed to .jpg is refused.
 */
export function sniffImage(bytes: Uint8Array): MediaType | null {
  if (starts(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (starts(bytes, ascii('GIF87a')) || starts(bytes, ascii('GIF89a'))) return 'image/gif'
  if (starts(bytes, ascii('RIFF')) && starts(bytes, ascii('WEBP'), 8)) return 'image/webp'
  if (starts(bytes, ascii('ftyp'), 4) && (starts(bytes, ascii('avif'), 8) || starts(bytes, ascii('avis'), 8))) return 'image/avif'
  return null
}

/** A file name safe to store and show: no path, no control characters, bounded. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, FILE_NAME_MAX)
  return clean || 'gambar'
}

/** Alt text from a form or a tool: trimmed, or null when it is too long or not text. */
export function cleanAlt(value: unknown): string | null {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return null
  const alt = value.trim().replace(/\s+/g, ' ')
  return alt.length > ALT_MAX ? null : alt
}

export const ALT_ERROR = `Teks alternatif paling panjang ${ALT_MAX} karakter.`
export const TYPE_ERROR = 'Berkas harus gambar JPEG, PNG, WebP, GIF, atau AVIF.'
export const SIZE_ERROR = 'Gambar paling besar 5 MB.'
