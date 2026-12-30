// Starter settings this project changes. A hidden setting is off the settings page, refused by the API, and fixed at its
// default: a value saved before, or brought by a restored backup, does not count.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  // Admins make the accounts.
  'auth.publicSignup': { hidden: true },
  // No Google login: accounts are phone numbers without an email, so no Google account belongs to one, and with signup
  // closed Google login refuses everybody. "Google-only" would then shut every employee out.
  'auth.loginMode': { hidden: true },
  'auth.googleEnabled': { hidden: true },
  'auth.googleClientId': { hidden: true },
  'auth.googleClientSecret': { hidden: true },
} satisfies SettingOverrides
