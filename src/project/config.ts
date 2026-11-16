import type { ProjectConfig } from '@/server/plugin'

// UlasLink replaces the starter's home pages (/, /app, /admin) with its own; notes are not part of it. Accounts sign in
// by email; the single super admin adds owners on its own users page (activation links instead of temporary passwords).
export default {
  appName: 'UlasLink',
  disabled: ['home', 'notes'],
  login: 'email',
  passwordMinLength: 8,
  roleLabels: { admin: 'Super admin', member: 'Pemilik' },
  replace: {
    '/admin/users': 'ulaslink',
    '/api/admin/users': 'ulaslink',
    // The starter's edit and delete of one account: owners are changed through POST /api/admin/users.
    '/api/admin/users/:id': 'ulaslink',
  },
} satisfies ProjectConfig
