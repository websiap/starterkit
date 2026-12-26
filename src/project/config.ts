// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Keepit',
  // The Karakeep app's login form asks for an email, and lists are shared by email (docs/keepit/SPEC.md, "Accounts").
  login: 'email',
  disabled: ['notes'],
  // The Karakeep app's "Sign up" opens /signup, which leads to the login page: it says there how to get an account.
  authScreens: { forgotPassword: 'Belum punya akun atau lupa kata sandi? Hubungi admin Keepit ini.' },
  // One menu: an admin also keeps bookmarks here, and need not change sides for the settings. The admin dashboard only
  // counts accounts: it stays at its address, out of the menu.
  areas: 'combined',
  nav: { hide: ['/admin'] },
  // The landing page and the app's first page are ours.
  replace: { '/': 'keepit', '/app': 'keepit' },
} satisfies ProjectConfig
