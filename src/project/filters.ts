import type { FilterFns } from '@/server/filters'

export default {
  // Admins run the bridge from /admin; other accounts keep the starter's /app (a note that they have no access).
  'auth.homeAfterLogin': (path, user) => user.role === 'admin' ? '/admin' : path,
} satisfies FilterFns
