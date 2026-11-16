import { Home, LayoutDashboard, Nfc, Plus, QrCode, Store } from 'lucide-react'
import { defineClient } from '@/ui/pages'

// Owners work in /app (their businesses); the super admin in /admin. The starter's "Pengguna" (order 10) is the
// owners page this plugin serves there.
export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Bisnis', icon: Home, order: 0 },
    { area: 'app', path: '/app/businesses/new', label: 'Tambah Bisnis', icon: Plus, order: 1 },
    { area: 'app', path: '/app/scan', label: 'Scan QR', icon: QrCode, order: 2 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/businesses', label: 'Semua Bisnis', icon: Store, order: 5 },
    { area: 'admin', path: '/admin/nfc-write', label: 'Tulis NFC', icon: Nfc, order: 15 },
  ],
})
