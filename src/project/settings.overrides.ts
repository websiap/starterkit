// Starter settings this project changes. The admin makes the officers' accounts, so public sign-up can never be turned on.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
