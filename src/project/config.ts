// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// Bimbel serves its own landing pages (/, /app, /admin), so the starter's `home` and `notes` are off.
// One app to the user: the starter's admin pages (Pengguna, Pengaturan, Backup) join the same sidebar.
export default {
  appName: 'Bimbel',
  disabled: ['home', 'notes'],
  areas: 'combined',
  // Phones get a bottom bar of the entries a role sees: four for a teacher, four for an admin, then "Lainnya".
  mobileNav: { primary: ['/app', '/app/jadwal-saya', '/app/kehadiran', '/app/presensi/scan', '/app/siswa', '/app/spp'] },
  roleLabels: { admin: 'Admin Pusat', member: 'Staf' },
} satisfies ProjectConfig
