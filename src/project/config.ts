// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Pasang Aplikasi',
  // Accounts exist only for the operator (settings, backups): one app, no separate admin side. Set SETUP_CODE in
  // production so nobody else creates the first admin.
  areas: 'combined',
  // The installer plugin serves `/` (the installer page), `/app`, and `/admin`; there are no notes.
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
