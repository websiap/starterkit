// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Shopkit',
  // The shopkit plugin serves `/` (the storefront), `/app` (sends admins to /admin), and `/admin` (Home).
  disabled: ['home', 'notes'],
  nav: {
    // Admins have nothing to do on /app: no link to it in the account menu.
    hide: ['/app'],
    // Berdu calls staff accounts "Staf"; the starter's own settings page is integrations/system, not the store's.
    rename: { '/admin/users': 'Staf', '/admin/settings': 'Integrasi & Sistem' },
    group: {
      '/admin/order': 'Penjualan',
      '/admin/product': 'Penjualan',
      '/admin/po': 'Penjualan',
      '/admin/discount': 'Penjualan',
      '/admin/customer': 'Pelanggan',
      '/admin/reseller': 'Pelanggan',
      '/admin/report': 'Toko',
      '/admin/design': 'Toko',
      '/admin/app': 'Toko',
      '/admin/store': 'Toko',
      '/admin/users': 'Sistem',
      '/admin/staff': 'Sistem',
      '/admin/settings': 'Sistem',
      '/admin/brand': 'Sistem',
      '/admin/backup': 'Sistem',
      '/app/mcp': 'Sistem',
    },
    order: [
      '/admin',
      '/admin/order',
      '/admin/product',
      '/admin/po',
      '/admin/discount',
      '/admin/customer',
      '/admin/reseller',
      '/admin/report',
      '/admin/design',
      '/admin/app',
      '/admin/store',
      '/admin/users',
      '/admin/staff',
      '/admin/settings',
      '/admin/brand',
      '/admin/backup',
      '/app/mcp',
    ],
  },
  roleLabels: { admin: 'Staf', member: 'Tanpa akses toko' },
} satisfies ProjectConfig
