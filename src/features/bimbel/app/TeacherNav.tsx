/** @jsxImportSource react */
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { NavLink } from 'react-router-dom'
import { CalendarDays, Home, QrCode, Users } from 'lucide-react'
import { cn } from '@/ui/utils'
import { BranchPicker } from './branch'
import { useMe } from './me'

const ITEMS = [
  { to: '/app', label: 'Beranda', icon: Home, end: true },
  { to: '/app/jadwal-saya', label: 'Jadwal', icon: CalendarDays },
  { to: '/app/siswa-saya', label: 'Siswa', icon: Users },
  { to: '/app/presensi/scan', label: 'Absen', icon: QrCode },
]

/**
 * The bottom navigation a teacher sees on a phone (Beranda, Jadwal, Siswa, Absen). It is drawn into the page body, so
 * the starter's sidebar layout stays as it is for the admins; it takes effect only for the teacher role.
 */
export function TeacherNav() {
  const { me } = useMe()
  const active = me?.role === 'guru'
  useEffect(() => {
    if (!active) return
    document.body.classList.add('pb-20', 'md:pb-0')
    return () => document.body.classList.remove('pb-20', 'md:pb-0')
  }, [active])
  if (!active) return null
  return createPortal(
    <nav aria-label="Navigasi guru" className="fixed inset-x-0 bottom-0 z-40 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="grid grid-cols-4">
        {ITEMS.map(item => (
          <li key={item.to}>
            <NavLink to={item.to} end={item.end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-xs', isActive ? 'font-semibold text-primary' : 'text-muted-foreground')}>
              <item.icon className="size-5" />{item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>, document.body)
}

/** The top-bar slot of the app area: the central admin's branch picker and the teacher's bottom navigation. */
export function Header() {
  return <><BranchPicker /><TeacherNav /></>
}
