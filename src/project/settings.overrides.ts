// Starter settings this project changes. Members are created by an admin: public signup can never be turned on.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
