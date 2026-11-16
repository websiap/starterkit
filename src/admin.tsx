/** @jsxImportSource react */
import { COMBINED_AREAS, PROJECT } from '@/app.config'
import { mountArea } from '@/ui/Shell'
import { pageRoutes } from '@/ui/pages'

// Pages come from each enabled plugin's routes/admin folder; the sidebar from each plugin's nav.ts (src/ui/pages.ts).
mountArea({
  base: '/admin',
  label: COMBINED_AREAS ? 'Pengelolaan' : 'Admin',
  adminOnly: true,
  crossLink: () => ({ href: '/app', label: 'Buka aplikasi' }),
  routes: pageRoutes('admin', import.meta.glob('/src/features/*/routes/admin/**/*.tsx', { eager: true }), PROJECT),
})
