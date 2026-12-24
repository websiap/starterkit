// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'UrunJawab',
  // The urunjawab plugin serves `/`, `/app`, and `/admin`; private notes have no place here (docs/urunjawab/SPEC.md).
  disabled: ['home', 'notes'],
  areas: 'combined',
  address: 'kamu',
} satisfies ProjectConfig
