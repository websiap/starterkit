// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// Bimbel serves its own landing pages (/, /app, /admin), so the starter's `home` and `notes` are off.
// One app to the user: the starter's admin pages (Pengguna, Pengaturan, Backup) join the same sidebar.
export default {
  appName: 'Bimbel',
  disabled: ['home', 'notes'],
  areas: 'combined',
  // Phones get a bottom bar: a teacher sees the first four that are theirs, an admin the last four, then "Lainnya".
  mobileNav: { primary: ['/app', '/app/jadwal-saya', '/app/siswa-saya', '/app/presensi/scan', '/app/siswa', '/app/spp', '/app/presensi'] },
  roleLabels: { admin: 'Admin Pusat', member: 'Staf' },
} satisfies ProjectConfig
