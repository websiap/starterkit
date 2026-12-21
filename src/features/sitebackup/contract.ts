// Backups (SPEC section 12, design in docs/jagawp/phases/F5-backup.md): what the routes, pages, and Durable Object
// share. Pure.

/** The Backup situs page's storage card. Keys and secrets are never in it. */
export interface BackupOverview {
  storage: {
    /** Every S3 setting is filled in (the secret saved). */
    configured: boolean
    endpoint: string
    bucket: string
    usedBytes: number
    limitBytes: number
  }
  keep: number
}

export type ConnectionTest = { ok: true; ms: number } | { ok: false; error: string }

export const GB = 1024 ** 3

export const BACKUP_MESSAGES = {
  notConfigured: 'Isi endpoint, bucket, access key, dan secret key di Pengaturan > Backup situs (S3) dulu.',
  secretUnreadable: 'Secret key tersimpan tidak bisa dibaca (kunci enkripsi pengaturan berubah). Isi ulang di Pengaturan.',
  unreachable: 'Endpoint S3 tidak bisa dihubungi. Periksa alamatnya.',
  timeout: 'Endpoint S3 tidak menjawab dalam 20 detik.',
  keyRejected: 'Access key atau secret key ditolak oleh S3.',
  noBucket: 'Bucket tidak ditemukan. Periksa nama dan region-nya.',
  denied: 'Kunci ini tidak punya izin yang dibutuhkan (baca, tulis, dan hapus objek di bucket ini).',
  checksumIgnored: 'Penyimpanan ini tidak memeriksa checksum Content-MD5, sehingga backup yang rusak tidak bisa dikenali. Pakai penyedia lain.',
  full: 'Penyimpanan backup penuh.',
  unsupported: 'Connector situs ini belum bisa membuat backup. Perbarui connector ke 0.4.0 atau lebih baru.',
  running: 'Backup situs ini sedang berjalan.',
  missing: (count: number) => `${count} objek backup tidak ada di penyimpanan atau ukurannya salah.`,
  badAnswer: 'Jawaban connector untuk backup tidak dikenali.',
} as const

/** The first connector that answers `backup_step`. */
export const BACKUP_MIN = '0.4.0'

export type BackupKind = 'manual' | 'scheduled' | 'update' | 'restore'
export type BackupStatus = 'running' | 'done' | 'failed'

/** One backup as the pages show it. */
export type Backup = {
  id: string
  site_id: number
  kind: BackupKind
  status: BackupStatus
  /** The connector's phase while running: list, hash, diff, pack, db, manifest, upload; then verify. */
  step: string
  started_at: string
  finished_at: string | null
  files: number
  bytes: number
  db_bytes: number
  new_bytes: number
  error: string | null
}

/** A site's Backup tab. */
export type SiteBackups = { backups: Backup[]; usedBytes: number; supported: boolean }

/** What a step of the connector answers (wordpress/jagawp-connector/includes/backup.php), checked before use. */
export interface StepAnswer {
  phase: string
  files: number
  bytes: number
  need: { key: string; size: number; md5: string; part?: number; parts?: number }[]
  complete: { key: string; etags: string[] }[]
  done: boolean
  db_bytes?: number
  new_bytes?: number
  skipped_count?: number
}

const int = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0

export function parseStepAnswer(body: Record<string, unknown>): StepAnswer | null {
  const { phase, files, bytes, need, complete, done } = body
  if (typeof phase !== 'string' || !int(files) || !int(bytes) || typeof done !== 'boolean' || !Array.isArray(need) || !Array.isArray(complete)) return null
  if (need.length > 100 || complete.length > 100) return null
  const needs = need.every(n => n && typeof n === 'object' && typeof n.key === 'string' && int(n.size) && typeof n.md5 === 'string'
    && (n.part === undefined || (int(n.part) && int(n.parts))))
  const completes = complete.every(c => c && typeof c === 'object' && typeof c.key === 'string' && Array.isArray(c.etags) && c.etags.every((e: unknown) => typeof e === 'string' && e.length <= 200))
  if (!needs || !completes) return null
  return {
    phase: phase.slice(0, 20), files: files as number, bytes: bytes as number, need, complete, done,
    db_bytes: int(body.db_bytes) ? body.db_bytes as number : 0, new_bytes: int(body.new_bytes) ? body.new_bytes as number : 0,
    skipped_count: int(body.skipped_count) ? body.skipped_count as number : 0,
  }
}

/** S3's error code from an XML answer, if there is one. */
export const s3ErrorCode = (body: string) => /<Code>([^<]{1,100})<\/Code>/.exec(body)?.[1] ?? ''

/** Words for a failed S3 answer. */
export function s3Problem(status: number, body: string): string {
  const code = s3ErrorCode(body)
  if (['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'InvalidToken', 'ExpiredToken'].includes(code)) return BACKUP_MESSAGES.keyRejected
  if (code === 'NoSuchBucket' || code === 'AuthorizationHeaderMalformed' || code === 'PermanentRedirect') return BACKUP_MESSAGES.noBucket
  if (code === 'AccessDenied' || status === 403) return BACKUP_MESSAGES.denied
  return `S3 menjawab HTTP ${status}${code ? ` (${code})` : ''}.`
}
