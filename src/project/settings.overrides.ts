// Starter settings this project changes. Every account reads, labels, and deletes the whole shared inbox, so only an
// admin adds people: public signup can never be turned on, and a value saved before does not count. A new Google account
// gets in only after an admin added its email.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
