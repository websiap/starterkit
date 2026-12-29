// Backups (SPEC section 12, design in docs/jagawp/phases/F5-backup.md): what the routes, pages, and Durable Object
// share. Pure.
import { clockToMoment, isTimeZone } from '@/features/sites/contract'

/** A site's row on the Backup situs page. */
export type BackupSiteRow = {
  id: number
  name: string
  schedule: ScheduleKind
  next_at: string | null
  used_bytes: number
  last_status: BackupStatus | null
  last_at: string | null
  running: boolean
}

/** The Backup situs page's storage card and sites. Keys and secrets are never in it. */
export interface BackupOverview {
  sites: BackupSiteRow[]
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
  pruning: 'Backup lama situs ini sedang dihapus. Coba lagi sebentar.',
  notFound: 'Backup tidak ditemukan.',
  badSchedule: 'Jadwal tidak valid: pilih harian atau mingguan, jam 0 sampai 23, dan zona waktu yang dikenal.',
  missing: (count: number) => `${count} objek backup tidak ada di penyimpanan atau ukurannya salah.`,
  badAnswer: 'Jawaban connector untuk backup tidak dikenali.',
  badRestore: 'Pilih backup yang berhasil dan apa yang dipulihkan: database, file, atau keduanya.',
  badConfirm: 'Ketik alamat situs persis seperti tertulis untuk mengonfirmasi pemulihan.',
  restoring: 'Pemulihan situs ini sedang berjalan.',
  beforeFailed: 'Backup sebelum pemulihan gagal, jadi pemulihan tidak dimulai. Situs tidak diubah.',
  updatesHeld: 'Backup sebelum pembaruan gagal, jadi pembaruan situs ini tidak dijalankan.',
  inUse: 'Backup ini sedang dipakai untuk pemulihan.',
  restoreStopped: 'Situs mungkin baru sebagian dipulihkan dan menampilkan halaman pemeliharaan paling lama 10 menit. Periksa situsnya setelah itu, lalu ulangi pemulihan bila perlu.',
  restoreAnswer: 'Jawaban connector untuk pemulihan tidak dikenali.',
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

export type ScheduleKind = 'off' | 'daily' | 'weekly'
/** A site's backup schedule: daily at an hour, or weekly on a day (0 = Sunday) at an hour, on a zone's clock. */
export type BackupSchedule = { schedule: ScheduleKind; weekday: number | null; hour: number | null; time_zone: string | null; next_at: string | null }

export function parseScheduleInput(body: unknown): Omit<BackupSchedule, 'next_at'> | null {
  if (!body || typeof body !== 'object') return null
  const { schedule, weekday, hour, time_zone } = body as Record<string, unknown>
  if (schedule === 'off') return { schedule, weekday: null, hour: null, time_zone: null }
  if (schedule !== 'daily' && schedule !== 'weekly') return null
  if (!Number.isInteger(hour) || (hour as number) < 0 || (hour as number) > 23) return null
  if (typeof time_zone !== 'string' || time_zone.length > 60 || !isTimeZone(time_zone)) return null
  if (schedule === 'weekly' && (!Number.isInteger(weekday) || (weekday as number) < 0 || (weekday as number) > 6)) return null
  return { schedule, weekday: schedule === 'weekly' ? weekday as number : null, hour: hour as number, time_zone }
}

/** The first moment after `after` (epoch ms) when a schedule runs. */
export function nextBackupRun(after: number, schedule: Omit<BackupSchedule, 'next_at'>): number | null {
  if (schedule.schedule === 'off' || schedule.hour === null || !schedule.time_zone) return null
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: schedule.time_zone, year: 'numeric', month: 'numeric', day: 'numeric' })
  const parts = Object.fromEntries(clock.formatToParts(after).map(part => [part.type, Number(part.value)])) as Record<'year' | 'month' | 'day', number>
  for (let ahead = 0; ahead <= 8; ahead++) {
    const day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + ahead))
    if (schedule.schedule === 'weekly' && day.getUTCDay() !== schedule.weekday) continue
    const at = clockToMoment(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), schedule.hour, schedule.time_zone)
    if (at > after) return at
  }
  return null
}

export type RestoreScope = 'both' | 'db' | 'files'
export const SCOPE_LABELS: Record<RestoreScope, string> = { both: 'Database dan file', db: 'Database saja', files: 'File saja' }
/** waiting: for the fresh backup made first (TC-39); running: the connector's steps. */
export type RestoreStatus = 'waiting' | 'running' | 'done' | 'failed'

/** One restore as the pages show it. */
export type Restore = {
  id: string
  site_id: number
  /** The backup restored; its row may be gone since (retention), so its time is kept too. */
  backup_id: string
  backup_at: string
  /** The backup made just before. */
  before_id: string | null
  scope: RestoreScope
  status: RestoreStatus
  /** The connector's phase while running: check, plan, fetch, db, swap, files, clean, finish. */
  step: string
  started_at: string
  finished_at: string | null
  error: string | null
}

export type RestoreInput = { backup: string; scope: RestoreScope; confirm: string }

export function parseRestoreInput(body: unknown): RestoreInput | null {
  if (!body || typeof body !== 'object') return null
  const { backup, scope, confirm } = body as Record<string, unknown>
  if (typeof backup !== 'string' || !/^[0-9a-f-]{36}$/.test(backup)) return null
  if (scope !== 'both' && scope !== 'db' && scope !== 'files') return null
  if (typeof confirm !== 'string' || confirm.length > 300) return null
  return { backup, scope, confirm }
}

/** The address typed to confirm a restore matches the site's, with or without https:// and a trailing slash. */
export function sameAddress(typed: string, url: string): boolean {
  const bare = (value: string) => value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '')
  return !!bare(typed) && bare(typed) === bare(url)
}

/** A site's Backup tab. */
export type SiteBackups = { backups: Backup[]; restores: Restore[]; usedBytes: number; supported: boolean; schedule: BackupSchedule; keep: number; url: string | null }

/** What a backup's phase means, for the pages. */
export const PHASE_LABELS: Record<string, string> = {
  list: 'Mendaftar file', hash: 'Memeriksa file', diff: 'Membandingkan dengan backup lalu', pack: 'Menyiapkan file',
  db: 'Menyalin database', manifest: 'Menyusun daftar file', upload: 'Mengunggah', verify: 'Memeriksa penyimpanan', done: 'Selesai',
}
export const RESTORE_PHASE_LABELS: Record<string, string> = {
  backup: 'Membuat backup dulu', check: 'Memeriksa daftar file', plan: 'Membandingkan file', fetch: 'Mengunduh backup', db: 'Memulihkan database',
  swap: 'Menukar database', files: 'Menulis file', clean: 'Menghapus file baru', finish: 'Menyelesaikan', done: 'Selesai',
}
export const KIND_LABELS: Record<BackupKind, string> = { manual: 'Manual', scheduled: 'Terjadwal', update: 'Sebelum pembaruan', restore: 'Sebelum pemulihan' }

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

/** What a step of the connector's restore answers (wordpress/jagawp-connector/includes/restore.php). */
export type RestoreAnswer = { phase: string; done: boolean; need: string[]; placed: number; deleted: number; tables: number; signed: boolean }

export function parseRestoreAnswer(body: Record<string, unknown>): RestoreAnswer | null {
  const { phase, done, need } = body
  if (typeof phase !== 'string' || typeof done !== 'boolean' || !Array.isArray(need) || need.length > 100) return null
  if (!need.every(n => n && typeof n === 'object' && typeof n.key === 'string' && n.key.length <= 200)) return null
  return {
    phase: phase.slice(0, 20), done, need: need.map(n => n.key as string),
    placed: int(body.placed) ? body.placed as number : 0, deleted: int(body.deleted) ? body.deleted as number : 0,
    tables: int(body.tables) ? body.tables as number : 0, signed: body.signed === true,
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
