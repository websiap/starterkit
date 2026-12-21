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
} as const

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
