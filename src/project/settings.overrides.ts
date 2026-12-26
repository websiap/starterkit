// Starter settings this project changes. Links belong to the installation: every account sees and changes all of them,
// so only an admin adds people: public signup can never be turned on, and a value saved before does not count. A new
// Google account gets in only after an admin added its email.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
