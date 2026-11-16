/** @jsxImportSource react */
import { PROJECT } from '@/app.config'
import { mountArea } from '@/ui/Shell'
import { pageRoutes } from '@/ui/pages'

// Pages come from each enabled plugin's routes/app folder; the sidebar from each plugin's nav.ts (src/ui/pages.ts).
mountArea({
  base: '/app',
  label: 'Aplikasi',
  crossLink: (user) => user.role === 'admin' ? { href: '/admin', label: 'Buka admin' } : null,
  routes: pageRoutes('app', import.meta.glob('/src/features/*/routes/app/**/*.tsx', { eager: true }), PROJECT),
})
