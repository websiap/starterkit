// What a file really is, read from its first bytes: neither an upload's claimed type nor a website's is trusted.

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const
export type FileType = (typeof IMAGE_TYPES)[number] | 'application/pdf'

export function fileType(bytes: Uint8Array): FileType | null {
  const ascii = String.fromCharCode(...bytes.subarray(0, 12))
  if (ascii.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (ascii.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) return 'image/gif'
  if (ascii.startsWith('RIFF') && ascii.slice(8) === 'WEBP') return 'image/webp'
  if (ascii.startsWith('%PDF-')) return 'application/pdf'
  return null
}
