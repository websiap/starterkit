// Starter settings this project changes. Every account sees all orders and participants with email and number, so only an
// admin makes accounts: public signup can never be turned on, and a value saved before does not count (migration
// `event_0013_close_signup` also deleted it). A new Google account gets in only after an admin added its email.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
