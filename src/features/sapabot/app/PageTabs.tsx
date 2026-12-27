/** @jsxImportSource react */
import { NavLink } from 'react-router-dom'
import { BarChart3, MessageCircle, SlidersHorizontal, Wand2, type LucideIcon } from 'lucide-react'
import { buttonVariants } from '@/ui/components/button'
import { cn } from '@/ui/utils'

/** Pages behind one menu entry, each with its own address below the menu's path, so that the menu and the header name them all. */
function PageTabs({ label, tabs }: { label: string; tabs: { to: string; label: string; icon: LucideIcon }[] }) {
  return (
    <nav aria-label={label} className="flex items-center gap-1 border-b pb-2">
      {tabs.map(({ to, label, icon: Icon }) => (
        // On a phone the icons go, so that the names fit.
        <NavLink key={to} to={to} end onClick={() => window.scrollTo(0, 0)}
          className={({ isActive }) => cn(buttonVariants({ size: 'sm', variant: isActive ? 'secondary' : 'ghost' }), 'px-2 sm:px-3')}>
          <Icon className="mr-1.5 hidden h-4 w-4 sm:block" />
          {label}
        </NavLink>
      ))}
    </nav>
  )
}

export const ReportTabs = () => <PageTabs label="Wawasan & Perbaikan" tabs={[
  { to: '/app/insights', label: 'Wawasan Percakapan', icon: BarChart3 },
  { to: '/app/insights/improvements', label: 'Perbaikan Otomatis', icon: Wand2 },
]} />

export const AgentTabs = () => <PageTabs label="Agen Saya" tabs={[
  { to: '/app/agent', label: 'Pengaturan', icon: SlidersHorizontal },
  { to: '/app/agent/uji', label: 'Uji Bot', icon: MessageCircle },
]} />
