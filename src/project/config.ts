// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  // Only what people read. The technical names stay `acara`/`event` (the Worker, its class, the bucket), so an
  // installed app upgrades in place. The session cookie follows this name; src/project/worker.ts accepts the old one.
  appName: 'GelarEvent',
  // One app: the organizer's pages at /app for every account, the admin pages in the
  // groups below for Pengelola. The event plugin serves `/` (the organizer page), `/app`, and `/admin`.
  areas: 'combined',
  disabled: ['home', 'notes'],
  // Groups come in the order of their first entry, the /app entries before the /admin ones: Lokasi and Koneksi MCP
  // (both /app) stay under "Menu", or their group would jump above "Penjualan".
  nav: {
    order: [
      '/app', '/app/acara', '/app/laporan', '/app/lokasi', '/app/mcp',
      '/admin/pembayaran', '/admin/pajak', '/admin/penyelenggara', '/admin/email', '/admin/brand', '/admin/users', '/admin/settings', '/admin/backup',
    ],
    group: {
      '/admin/pembayaran': 'Penjualan', '/admin/pajak': 'Penjualan',
      '/admin/penyelenggara': 'Penyelenggara', '/admin/email': 'Penyelenggara', '/admin/brand': 'Penyelenggara',
      '/admin/users': 'Sistem', '/admin/settings': 'Sistem', '/admin/backup': 'Sistem',
    },
  },
  roleLabels: { admin: 'Pengelola', member: 'Petugas' },
} satisfies ProjectConfig
