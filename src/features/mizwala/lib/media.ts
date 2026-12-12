// Media rules shared by the admin page, the Worker routes, and the database (docs/mizwala/SPEC.md, "Media storage").
// Every file goes up in parts (R2 multipart): parts of PART_SIZE bytes, the last one smaller. R2 wants every part but
// the last to be at least 5 MiB, so a file up to PART_SIZE is one part.
export type MediaKind = 'image' | 'video' | 'audio'

export const PART_SIZE = 10 * 1024 * 1024
export const MEDIA_NAME_MAX = 120

/** Allowed types, their kind, and the largest file of that type. Video: MP4 (H.264) plays on old TV boxes. */
export const MEDIA_TYPES: Record<string, { kind: MediaKind; max: number; label: string }> = {
  'image/jpeg': { kind: 'image', max: 15 * 1024 * 1024, label: 'JPG' },
  'image/png': { kind: 'image', max: 15 * 1024 * 1024, label: 'PNG' },
  'image/webp': { kind: 'image', max: 15 * 1024 * 1024, label: 'WebP' },
  'video/mp4': { kind: 'video', max: 2 * 1024 * 1024 * 1024, label: 'MP4' },
  'audio/mpeg': { kind: 'audio', max: 100 * 1024 * 1024, label: 'MP3' },
  'audio/mp4': { kind: 'audio', max: 100 * 1024 * 1024, label: 'M4A' },
}

export const partCount = (size: number) => Math.max(1, Math.ceil(size / PART_SIZE))
/** The exact byte length part `n` (1-based) must have. */
export const partLength = (size: number, n: number) => n < partCount(size) ? PART_SIZE : size - PART_SIZE * (partCount(size) - 1)

export function megabytes(bytes: number): string {
  if (bytes <= 0) return '0 MB'
  return bytes >= 1024 * 1024 * 1024 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`
}
