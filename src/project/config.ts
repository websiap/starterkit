// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// The bukuwarga plugin serves its own /, /app, and /admin, so the starter's `home` and `notes` are off; `mcp` is off because the app offers no tools.
export default {
  appName: 'BukuWarga',
  disabled: ['home', 'notes', 'mcp'],
  areas: 'combined',
  roleLabels: { admin: 'Admin', member: 'Belum diberi peran' },
  mobileNav: { primary: ['/app', '/app/iuran', '/app/kas', '/app/rumah'] },
  nav: {
    order: ['/app', '/app/iuran', '/app/tagihan', '/app/bukti', '/app/kas', '/app/laporan', '/app/rumah', '/app/pengumuman', '/app/kegiatan', '/app/surat', '/app/ronda'],
    group: {
      '/app/iuran': 'Uang', '/app/tagihan': 'Uang', '/app/bukti': 'Uang', '/app/kas': 'Uang', '/app/laporan': 'Uang',
      '/app/rumah': 'Warga', '/app/pengumuman': 'Warga', '/app/kegiatan': 'Warga', '/app/surat': 'Warga', '/app/ronda': 'Warga',
    },
  },
} satisfies ProjectConfig
