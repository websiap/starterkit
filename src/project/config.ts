// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'
// Relative: vitest.config.ts imports this file without the `@` alias.
import { loginName } from '../features/schoolpay/contract'

// The schoolpay plugin serves its own landing pages (/, /app, /admin), so the starter's `home` and `notes` are off.
// `mcp` is off: the school does not use it (docs/school-payment/UX-IA-REVIEW.md §8).
// One app to the user: the starter's admin pages (Pengguna, Pengaturan, Backup) join the same sidebar.
export default {
  appName: 'Pembayaran Sekolah',
  disabled: ['home', 'notes', 'mcp'],
  areas: 'combined',
  roleLabels: { admin: 'Bendahara', member: 'Pengguna' },
  // Phones: a bottom bar. Each role sees only its own entries, so staff get Beranda, Kasir, Verifikasi and Siswa, a guardian
  // Beranda and Transfer saya; everything else (Laporan, Persiapan, Data sekolah, the account) is under "Lainnya".
  mobileNav: { primary: ['/app', '/app/kasir', '/app/verifikasi', '/app/siswa', '/app/transfer'] },
  // Sidebar: task groups (docs/school-payment/UX-IA-REVIEW.md §4, §10: "Tahunan" holds the yearly preparation). Tabungan is reached from the student's detail only;
  // its page stays at /app/tabungan for the links that open a student's savings.
  nav: {
    hide: ['/app/tabungan'],
    order: [
      '/app', '/app/kasir', '/app/verifikasi', '/app/transaksi',
      '/app/siswa',
      '/app/persiapan', '/app/jenis-pembayaran', '/app/beasiswa',
      '/app/laporan',
      '/app/data-sekolah', '/app/audit',
      '/admin/settings', '/admin/brand', '/admin/users', '/admin/backup',
    ],
    group: {
      '/app/kasir': 'Pembayaran',
      '/app/verifikasi': 'Pembayaran',
      '/app/transaksi': 'Pembayaran',
      '/app/siswa': 'Siswa',
      '/app/persiapan': 'Tahunan',
      '/app/jenis-pembayaran': 'Tahunan',
      '/app/beasiswa': 'Tahunan',
      '/app/laporan': 'Laporan',
      '/app/data-sekolah': 'Sekolah',
      '/app/audit': 'Sekolah',
      '/admin/settings': 'Sistem',
      '/admin/brand': 'Sistem',
      '/admin/users': 'Sistem',
      '/admin/backup': 'Sistem',
    },
  },
  // Guardians sign in with their phone number, stored as digits (`628…`); staff keep their usernames (SPEC 9).
  username: {
    label: 'Username atau nomor HP',
    hint: 'Wali memakai nomor HP, misalnya 0812 3456 7890 (disimpan sebagai 6281234567890). Petugas memakai username.',
    normalize: loginName,
  },
} satisfies ProjectConfig
