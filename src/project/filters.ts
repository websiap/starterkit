import type { FilterFns } from '@/server/filters'

// Admins work in /admin; officers in /app.
export default {
  'auth.homeAfterLogin': (path, user) => (user.role === 'admin' ? '/admin' : path),
} satisfies FilterFns
