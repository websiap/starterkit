// Proof uploads (SPEC 9), from usecase/donations `files.ts`. Runs in the Worker routes: R2 is reached from there, the
// record and its authorization from the Durable Object. The type is read from the bytes, never from the name.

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

export type CheckedFile = { bytes: Uint8Array; type: FileType; size: number }

/** Reads and checks an uploaded proof: a photo (at most 5 MB) or a PDF (at most 10 MB), by content. */
export async function checkFile(file: unknown): Promise<CheckedFile | { error: string; status: 400 | 413 | 415 }> {
  if (!(file instanceof File) || file.size === 0) return { error: 'Pilih foto atau PDF bukti transfer.', status: 400 }
  if (file.size > PDF_LIMIT) return { error: 'Berkas lebih besar dari 10 MB.', status: 413 }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniff(bytes)
  if (!type) return { error: 'Gunakan foto (JPG, PNG, WebP) atau PDF.', status: 415 }
  if (type !== 'application/pdf' && bytes.length > IMAGE_LIMIT) return { error: 'Foto lebih besar dari 5 MB.', status: 413 }
  return { bytes, type, size: bytes.length }
}

/** A fresh key for a private object: random, so it says nothing about its owner or content. */
export const privateKey = () => `proof/${crypto.randomUUID()}`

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
