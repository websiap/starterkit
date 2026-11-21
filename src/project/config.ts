// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'
// Relative: vitest.config.ts imports this file without the `@` alias.
import { loginName } from '../features/donations/whatsapp'

export default {
  appName: 'Donasi',
  // One app: the team, CS and members at /app; the starter's admin pages (Pengguna, Pengaturan, Backup) under
  // "Pengelolaan" for administrators. The donations plugin serves `/`, `/app` and `/admin` itself.
  areas: 'combined',
  disabled: ['home', 'notes'],
  // Accounts sign in with their WhatsApp number, stored as digits (`62…`) in `users.username` (DESIGN §2).
  username: {
    label: 'Nomor WhatsApp',
    hint: 'Contoh: 0812 3456 7890. Disimpan sebagai 6281234567890.',
    normalize: loginName,
  },
} satisfies ProjectConfig
