// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Pasang Aplikasi',
  // Members sign up (an admin turns on Pengaturan > Pendaftaran publik) and install from /app; admins manage releases
  // in /admin. Set SETUP_CODE in production so nobody else creates the first admin.
  // The installer plugin serves `/` (the landing page), `/app`, and `/admin`; there are no notes.
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
