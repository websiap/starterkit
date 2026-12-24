import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Silsilah',
  areas: 'combined',
  // No MCP: a technical menu an ordinary family would not understand (SPEC decision 9).
  disabled: ['notes', 'home', 'mcp'],
  // On a phone: Pohon, Orang, Riwayat as buttons; the rest (Duplikat, Impor & ekspor, Anggota, and the admin pages) and the account go in "Lainnya".
  mobileNav: { primary: ['/app', '/app/orang', '/app/riwayat'] },
} satisfies ProjectConfig
