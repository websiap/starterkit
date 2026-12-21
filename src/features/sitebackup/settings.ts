// Backups (SPEC section 12): the admin's S3-compatible bucket, the storage limit, and how many backups each site keeps.
// Pure: the admin bundle imports it too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

/** An absolute http(s) address without a path; plain http only for this computer (local tests). */
export function endpointProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return 'Tulis alamat lengkap, misalnya https://<akun>.r2.cloudflarestorage.com.'
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username) return 'Tulis alamat endpoint saja, tanpa nama bucket atau path.'
  if (url.protocol === 'https:') return null
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return null
  return 'Endpoint harus memakai https://.'
}

/** S3 bucket names: 3 to 63 lowercase letters, digits, dots, and hyphens. */
export const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

const declaration = defineSettings({
  sections: [
    { id: 'sitebackup', title: 'Backup situs (S3)', description: 'Tempat backup situs WordPress: bucket S3-compatible milik Anda (Cloudflare R2, Backblaze B2, Wasabi, AWS S3, MinIO). Situs mengunggah langsung ke bucket; kuncinya tetap di dashboard.', order: 170 },
  ],
  settings: {
    'sitebackup.endpoint': {
      section: 'sitebackup', type: 'text', label: 'Endpoint', default: '', maxLength: 200,
      description: 'Contoh R2: https://<account id>.r2.cloudflarestorage.com. AWS: https://s3.<region>.amazonaws.com.',
      validate: value => (value === '' ? null : endpointProblem(value)),
    },
    'sitebackup.region': {
      section: 'sitebackup', type: 'text', label: 'Region', default: 'auto', maxLength: 40,
      description: 'R2 memakai auto. Penyedia lain: region bucket, misalnya us-east-1.',
      validate: value => (/^[a-z0-9-]{1,40}$/.test(value.trim()) ? null : 'Region berupa huruf kecil, angka, dan tanda hubung, misalnya auto atau us-east-1.'),
    },
    'sitebackup.bucket': {
      section: 'sitebackup', type: 'text', label: 'Bucket', default: '', maxLength: 63,
      description: 'Bucket privat khusus Jagawp. Satu bucket untuk satu dashboard.',
      validate: value => (value === '' || BUCKET.test(value.trim()) ? null : 'Nama bucket 3 sampai 63 huruf kecil, angka, titik, atau tanda hubung.'),
    },
    'sitebackup.accessKey': {
      section: 'sitebackup', type: 'text', label: 'Access key ID', default: '', maxLength: 128,
      validate: value => (value === '' || /^[A-Za-z0-9+/=_.-]{3,128}$/.test(value.trim()) ? null : 'Access key ID berupa huruf dan angka, tanpa spasi.'),
    },
    'sitebackup.secretKey': {
      section: 'sitebackup', type: 'secret', label: 'Secret access key', maxLength: 128,
      description: 'Beri izin baca, tulis, hapus, dan daftar objek di bucket ini saja. Disimpan terenkripsi dan tidak ditampilkan kembali.',
      validate: value => (/^\S{8,128}$/.test(value.trim()) ? null : 'Secret access key minimal 8 karakter, tanpa spasi.'),
    },
    'sitebackup.limitGb': {
      section: 'sitebackup', type: 'number', label: 'Batas penyimpanan (GB)', default: 9, min: 1, max: 100000, integer: true,
      description: 'Backup baru tidak dimulai bila semua backup sudah memakai sebanyak ini. Kuota gratis R2 adalah 10 GB.',
    },
    'sitebackup.keep': {
      section: 'sitebackup', type: 'number', label: 'Backup yang disimpan per situs', default: 7, min: 1, max: 90, integer: true,
      description: 'Backup yang lebih lama dihapus otomatis, beserta file yang tidak dipakai backup lain.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
