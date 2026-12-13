import { BarChart3, ChefHat, ClipboardList, HandPlatter, History, Monitor, Receipt, Settings2, UtensilsCrossed, Wallet } from 'lucide-react'
import { defineClient, type NavEntry } from '@/ui/pages'
import ActiveOutlet from './app/ActiveOutlet'
import OutletSwitcher from './app/OutletSwitcher'
import { isCashierPath } from './app/cashier/CashierBar'
import { livePath, setMe, setSessionUser, visibleFor, type Screen } from './app/navState'
import type { Me } from './contract'

// The active outlet's work, filtered by the role there (SPEC "Onboarding and navigation"). Each entry links to that
// screen of the outlet last opened (livePath), or to /app/resto/go/<screen> when no outlet is open yet.
const screens: [Screen, string, NavEntry['icon'], string, string?][] = [
  ['cashier', 'Kasir', Receipt, 'Operasional'],
  ['orders', 'Pesanan terbuka', ClipboardList, 'Operasional', 'Pesanan'],
  ['kitchen', 'Dapur', ChefHat, 'Operasional'],
  ['waiter', 'Pelayan', HandPlatter, 'Operasional'],
  ['shift', 'Shift', Wallet, 'Operasional'],
  ['report', 'Laporan', BarChart3, 'Laporan'],
  ['history', 'Riwayat transaksi', History, 'Laporan', 'Riwayat'],
  ['menu', 'Daftar menu', UtensilsCrossed, 'Pengelolaan Outlet', 'Menu'],
  ['screens', 'Layar', Monitor, 'Pengelolaan Outlet'],
  ['settings', 'Pengaturan outlet', Settings2, 'Pengelolaan Outlet', 'Pengaturan'],
]

export default defineClient({
  nav: [
    ...screens.map(([screen, label, icon, group, shortLabel], i): NavEntry => ({
      // `path` names the entry; `href` (worked out by the starter on every render) follows the outlet being worked in.
      area: 'app', path: `/app/resto/go/${screen}`, href: () => livePath(screen), label, icon, order: 31 + i, group, visible: visibleFor(screen), ...(shortLabel ? { shortLabel } : {}),
    })),
  ],
  // The outlet in the URL and its live status, at the right end of the top bar.
  header: { app: ActiveOutlet },
  // The outlet being worked in, at the top of the sidebar like a workspace switcher.
  sidebarHeader: { app: OutletSwitcher },
  // The cashier works on one screen: the sidebar folds and the top bar keeps only the cashier's actions.
  focus: { app: isCashierPath },
  // Memberships for the sidebar's role filter; the pages load their own copy through React Query.
  async session(user, area) {
    setSessionUser(user)
    if (!user || area !== 'app') return
    try {
      const response = await fetch('/api/resto/me')
      setMe(response.ok ? await response.json() as Me : null)
    } catch { setMe(null) }
  },
})
