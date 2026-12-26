// Starter settings this project changes. Lists are shared by email address, and signing up proves no address: with public
// signup on, a stranger could take somebody's address and receive the invitations meant for them. So only an admin adds
// people: signup can never be turned on, and a value saved before does not count.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
