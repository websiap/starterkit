import type { FilterFns } from '@/server/filters'

export default {
  // The blog is run from /admin (its dashboard included); other accounts keep the starter's /app.
  'auth.homeAfterLogin': (path, user) => (user.role === 'admin' ? '/admin' : path),
} satisfies FilterFns
