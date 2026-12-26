// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'
// Relative: vitest.config.ts imports this file without the `@` alias.
import { loginName } from '../features/donations/whatsapp'

export default {
  // Only what people read. The technical names stay `donasi`/`donations` (the Worker, its class, the buckets), so an
  // installed app upgrades in place. The session cookie follows this name; src/project/worker.ts accepts the old one.
  appName: 'RuangDerma',
  // One app for the team: CS at /app (donation queue, reports), administrators also manage campaigns, bank accounts and
  // the starter's admin pages (Pengguna, Pengaturan, Backup). Donors have no accounts: they give as guests. The
  // donations plugin serves `/`, `/app` and `/admin` itself.
  areas: 'combined',
  roleLabels: { admin: 'Admin', member: 'CS' },
  disabled: ['home', 'notes'],
  // Team accounts sign in with their WhatsApp number, stored as digits (`62…`) in `users.username` (DESIGN §2).
  username: {
    label: 'Nomor WhatsApp',
    hint: 'Contoh: 0812 3456 7890. Disimpan sebagai 6281234567890.',
    normalize: loginName,
  },
} satisfies ProjectConfig
