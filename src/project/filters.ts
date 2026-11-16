import type { FilterFns } from '@/server/filters'

// The super admin works in /admin; owners in /app.
export default {
  'auth.homeAfterLogin': (path, user) => (user.role === 'admin' ? '/admin' : path),
} satisfies FilterFns
