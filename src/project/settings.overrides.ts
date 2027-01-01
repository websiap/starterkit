// Starter settings this project changes.
// - Owners are added by the super admin: public signup can never be turned on.
// - UlasLink replaces /admin/users and /api/admin/users/:id and allows only one admin (`ulaslink_single_admin`), so
//   auth.confirmAdminChanges has no reachable action.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
  'auth.confirmAdminChanges': { hidden: true },
} satisfies SettingOverrides
