import type { SettingOverrides } from '@/features/settings/registry'

// One admin, no members: signup can never be opened.
export default {
  'site.title': { default: 'CF Manager' },
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
