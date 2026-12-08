import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'site.title': { default: 'SheetAPI' },
  'auth.publicSignup': { default: false, hidden: true },
} satisfies SettingOverrides
