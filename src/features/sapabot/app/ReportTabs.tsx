/** @jsxImportSource react */
import { NavLink } from 'react-router-dom'
import { BarChart3, Wand2 } from 'lucide-react'
import { buttonVariants } from '@/ui/components/button'
import { cn } from '@/ui/utils'

const TABS = [
  { to: '/app/insights', label: 'Wawasan Percakapan', icon: BarChart3 },
  // Below the menu's path, so that the menu and the header name this page too.
  { to: '/app/insights/improvements', label: 'Perbaikan Otomatis', icon: Wand2 },
]

/** The two pages behind "Wawasan & Perbaikan". On a phone the icons go, so that both names fit. */
export function ReportTabs() {
  return (
    <nav aria-label="Wawasan & Perbaikan" className="flex items-center gap-1 border-b pb-2">
      {TABS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end className={({ isActive }) => cn(buttonVariants({ size: 'sm', variant: isActive ? 'secondary' : 'ghost' }), 'px-2 sm:px-3')}>
          <Icon className="mr-1.5 hidden h-4 w-4 sm:block" />
          {label}
        </NavLink>
      ))}
    </nav>
  )
}
