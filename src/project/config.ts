import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Silsilah',
  areas: 'combined',
  disabled: ['notes', 'home'],
  // On a phone: Pohon, Orang, Riwayat as buttons; the rest (Duplikat, Impor & ekspor, Anggota, and the admin pages) and the account go in "Lainnya".
  mobileNav: { primary: ['/app', '/app/orang', '/app/riwayat'] },
} satisfies ProjectConfig
