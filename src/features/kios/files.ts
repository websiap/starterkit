// The files and links a buyer gets, of a product and of an add-on (SPEC 7, 18): one shape and one reader. Browser-safe;
// the Worker's route (product-input.ts) also checks that uploads are in R2 and takes their size from there.
import { whole } from './number'

export const FILE_LIMITS = { fileName: 100, url: 2000, fileBytes: 25 * 1024 * 1024 }
export const FILE_MESSAGES = {
  fileTooLarge: 'File lebih besar dari 25 MB.',
  fileMissing: 'File tidak ditemukan. Unggah ulang.',
  fileName: 'Nama file atau link maksimal 100 karakter.',
  fileKind: 'File atau link tidak dikenal.',
  url: 'Alamat link harus diawali http:// atau https://.',
} as const

export type ProductFile =
  | { kind: 'upload'; name: string; key: string; size: number }
  | { kind: 'link'; name: string; url: string }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const HTTP = /^https?:\/\/[^\s/?#@]+\.[^\s/?#@]+(?:[/?#]\S*)?$/i
const DIGITAL_KEY = /^d-[0-9a-f]{32}$/

/** Reads a list of files and links; how many are allowed is the caller's. */
export function readFiles(given: unknown): { ok: true; value: ProductFile[] } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false, error }) as const
  const M = FILE_MESSAGES
  const files: ProductFile[] = []
  for (const f of Array.isArray(given) ? given : []) {
    if (!isRecord(f)) return fail(M.fileKind)
    const name = text(f.name)
    if (f.kind === 'upload') {
      const key = text(f.key), size = whole(f.size)
      if (!DIGITAL_KEY.test(key) || size === null || Number.isNaN(size)) return fail(M.fileMissing)
      if (size > FILE_LIMITS.fileBytes) return fail(M.fileTooLarge)
      if (name.length > FILE_LIMITS.fileName) return fail(M.fileName)
      files.push({ kind: 'upload', key, size, name: name || 'File' })
    } else if (f.kind === 'link') {
      const url = text(f.url)
      if (!HTTP.test(url) || url.length > FILE_LIMITS.url) return fail(M.url)
      if (name.length > FILE_LIMITS.fileName) return fail(M.fileName)
      files.push({ kind: 'link', url, name: name || url.replace(/^https?:\/\//i, '').slice(0, FILE_LIMITS.fileName) })
    } else return fail(M.fileKind)
  }
  return { ok: true, value: files }
}
