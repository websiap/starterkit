import { BarChart3, ChefHat, ClipboardList, HandPlatter, History, Receipt, Settings2, Store, UtensilsCrossed, Wallet } from 'lucide-react'
import { defineClient, type NavEntry } from '@/ui/pages'
import ActiveOutlet from './app/ActiveOutlet'
import OutletSwitcher from './app/OutletSwitcher'
import { isCashierPath } from './app/cashier/CashierBar'
import { livePath, setMe, setSessionUser, visibleFor, type Screen } from './app/navState'
import type { Me } from './contract'

// The active outlet's work, filtered by the role there (SPEC "Onboarding and navigation"). Each entry links to that
// screen of the outlet last opened (livePath), or to /app/resto/go/<screen> when no outlet is open yet.
const screens: [Screen, string, NavEntry['icon'], string?][] = [ // first five: Operasional, the rest: Pengelolaan
  ['cashier', 'Kasir', Receipt],
  ['orders', 'Pesanan terbuka', ClipboardList, 'Pesanan'],
  ['kitchen', 'Dapur', ChefHat],
  ['waiter', 'Pelayan', HandPlatter],
  ['shift', 'Shift', Wallet],
  ['menu', 'Menu', UtensilsCrossed],
  ['report', 'Laporan', BarChart3],
  ['history', 'Riwayat transaksi', History, 'Riwayat'],
  ['settings', 'Pengaturan', Settings2],
]

export default defineClient({
  nav: [
    ...screens.map(([screen, label, icon, shortLabel], i): NavEntry => ({
      // `path` names the entry; `href` (worked out by the starter on every render) follows the outlet being worked in.
      area: 'app', path: `/app/resto/go/${screen}`, href: () => livePath(screen), label, icon, order: 31 + i, group: i < 5 ? 'Operasional' : 'Pengelolaan', visible: visibleFor(screen), ...(shortLabel ? { shortLabel } : {}),
    })),
    { area: 'admin', path: '/admin/resto', label: 'Perusahaan restoran', icon: Store, order: 20 },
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
