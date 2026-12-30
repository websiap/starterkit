import { beforeEach } from 'vitest'
import { registry } from '@/features/settings/registry'

// The starter's own tests of Google login (src/features/auth/) switch on settings this project hides
// (settings.overrides.ts). They run here too, so they get those settings as the starter declares them. Every other test
// runs with them hidden, as the app does; src/features/armada/google-off.test.ts proves that.
const HIDDEN_HERE = ['auth.loginMode', 'auth.googleEnabled', 'auth.googleClientId', 'auth.googleClientSecret'] as const

beforeEach(({ task }) => {
  if (!task.file.name.startsWith('src/features/auth/')) return
  for (const key of HIDDEN_HERE) {
    (registry.fixed as Set<string>).delete(key)
    registry.settings[key].hidden = false
  }
})
