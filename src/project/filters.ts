import bcrypt from 'bcryptjs'
import type { FilterFns } from '@/server/filters'

/** bcrypt as written by PHP's password_hash (`$2y$`) or other tools (`$2a$`, `$2b$`). */
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/

// Accounts imported from the old PHP app keep their bcrypt hash until their first successful login, which replaces it
// with the starter's hash; their passwords may be shorter than the 12 characters new passwords need.
export default {
  'auth.passwordVerifiers': (verifiers) => [...verifiers, {
    matches: (stored) => BCRYPT_HASH.test(stored),
    verify: (password, stored) => bcrypt.compare(password, stored).catch(() => false),
  }],
  'auth.loginPasswordValid': (_, password) => password.length >= 1,
} satisfies FilterFns
