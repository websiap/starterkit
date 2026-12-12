// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Wilayah',
  // The wilayah plugin serves `/` (the public API site), `/app` (sends admins to /admin), and `/admin` (the data
  // version). Notes are not part of this app.
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
