// Starter settings this project changes. Staff accounts are made by Pengelola on the users page; visitors of the
// products are never starter accounts, so public signup can never be turned on.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
