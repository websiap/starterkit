// This project's filters, run after the plugins'.
import type { FilterFns } from '@/server/filters'

export default {
  // The store is run from /admin: the creator lands there after login instead of passing through /app.
  'auth.homeAfterLogin': (value, user) => (user.role === 'admin' ? '/admin' : value),
} satisfies FilterFns
