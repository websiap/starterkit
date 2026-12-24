// Photo bytes: what a file really is (never its name), where it is kept, and how it is served. Pure; used by the routes.
const EXTENSIONS = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const
export type PhotoExtension = keyof typeof EXTENSIONS

/** Photos are database rows: the page shrinks them to this before sending. */
export const PHOTO_MAX_BYTES = 64 * 1024
export const PHOTO_MAX_DIMENSION = 400
export const photoType = (extension: string) => (EXTENSIONS as Record<string, string | undefined>)[extension]
export const PHOTO_NAME = /^[0-9a-f]{64}\.(jpg|png|webp)$/

/** The image type from the first bytes: JPEG, PNG, or WebP; null for anything else. */
export function sniffPhoto(bytes: Uint8Array): PhotoExtension | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)) return 'png'
  const text = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to))
  if (bytes.length >= 12 && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp'
  return null
}

/** `<sha256 hex>.<ext>`: the same photo always has the same name, so two people can share one row. */
export async function photoName(bytes: Uint8Array<ArrayBuffer>, extension: PhotoExtension): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return `${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}.${extension}`
}
