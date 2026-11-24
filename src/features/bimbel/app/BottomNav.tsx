/** @jsxImportSource react */
import { useEffect, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Banknote, Building2, CalendarDays, Database, Ellipsis, GraduationCap, Home, LogOut, QrCode, ScrollText, Settings, UserCheck, UserRound, Users, Wallet } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { BimbelRole } from '../contract'
import { BranchPicker } from './branch'
import { useMe } from './me'

// The bottom navigation of phones. A teacher gets their four pages; the central admin and a branch admin get four main
// pages and a `Lainnya` button that opens the rest as a list. It is drawn into the page body, so the starter's sidebar
// layout stays as it is (the sidebar is still there behind the menu button), and it hides from the `md` width up.

type Icon = ComponentType<{ className?: string }>
type Item = { to: string; label: string; icon: Icon; end?: boolean }

const TEACHER: Item[] = [
  { to: '/app', label: 'Beranda', icon: Home, end: true },
  { to: '/app/jadwal-saya', label: 'Jadwal', icon: CalendarDays },
  { to: '/app/siswa-saya', label: 'Siswa', icon: Users },
  { to: '/app/presensi/scan', label: 'Absen', icon: QrCode },
]

const MAIN: Item[] = [
  { to: '/app', label: 'Beranda', icon: Home, end: true },
  { to: '/app/siswa', label: 'Siswa', icon: Users },
  { to: '/app/spp', label: 'SPP', icon: Banknote },
  { to: '/app/presensi', label: 'Presensi', icon: UserCheck },
]

const MORE: Record<'pusat' | 'cabang', Item[]> = {
  cabang: [
    { to: '/app/guru', label: 'Guru', icon: GraduationCap },
    { to: '/app/jadwal', label: 'Jadwal', icon: CalendarDays },
    { to: '/app/kas', label: 'Kas', icon: Wallet },
  ],
  pusat: [
    { to: '/app/guru', label: 'Guru', icon: GraduationCap },
    { to: '/app/jadwal', label: 'Jadwal', icon: CalendarDays },
    { to: '/app/kas', label: 'Kas', icon: Wallet },
    { to: '/app/cabang', label: 'Cabang', icon: Building2 },
    { to: '/app/audit', label: 'Log audit', icon: ScrollText },
    { to: '/admin/users', label: 'Pengguna', icon: Users },
    { to: '/admin/settings', label: 'Pengaturan', icon: Settings },
    { to: '/admin/backup', label: 'Backup', icon: Database },
  ],
}

const inApp = (path: string) => path === '/app' || path.startsWith('/app/')
const active = (item: Item, pathname: string) => item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)

function Tab({ item }: { item: Item }) {
  const style = ({ isActive }: { isActive: boolean }) => cn('flex flex-col items-center gap-0.5 py-2 text-xs', isActive ? 'font-semibold text-primary' : 'text-muted-foreground')
  return <NavLink to={item.to} end={item.end} className={style}><item.icon className="size-5" />{item.label}</NavLink>
}

function MoreSheet({ role, onNavigate }: { role: 'pusat' | 'cabang'; onNavigate: () => void }) {
  const items = MORE[role]
  return (
    <ul className="grid gap-1 px-2 pb-4">
      {items.map(item => (
        <li key={item.to}>
          {/* /admin pages are another bundle: a full page load. */}
          {inApp(item.to)
            ? <Link to={item.to} onClick={onNavigate} className="flex items-center gap-3 rounded-md px-3 py-3 text-sm hover:bg-accent"><item.icon className="size-5 text-muted-foreground" />{item.label}</Link>
            : <a href={item.to} className="flex items-center gap-3 rounded-md px-3 py-3 text-sm hover:bg-accent"><item.icon className="size-5 text-muted-foreground" />{item.label}</a>}
        </li>
      ))}
      <li><Link to="/app/profile" onClick={onNavigate} className="flex items-center gap-3 rounded-md px-3 py-3 text-sm hover:bg-accent"><UserRound className="size-5 text-muted-foreground" />Profil saya</Link></li>
      <li><button type="button" className="flex w-full items-center gap-3 rounded-md px-3 py-3 text-left text-sm hover:bg-accent" onClick={async () => { await request('/api/auth/logout', 'POST', {}).catch(() => undefined); location.href = '/login' }}><LogOut className="size-5 text-muted-foreground" />Keluar</button></li>
    </ul>
  )
}

/** The phone's bottom bar for the signed-in role; nothing for an account that is not linked. */
export function BottomNav() {
  const { me } = useMe()
  const role: BimbelRole | null = me?.role ?? null
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (!role) return
    document.body.classList.add('pb-20', 'md:pb-0')
    return () => document.body.classList.remove('pb-20', 'md:pb-0')
  }, [role])
  if (!role) return null
  const admin = role === 'pusat' || role === 'cabang'
  const items = admin ? MAIN : TEACHER
  const moreActive = admin && MORE[role].some(item => active(item, pathname))
  return createPortal(
    <>
      <nav aria-label={admin ? 'Navigasi utama' : 'Navigasi guru'} className="fixed inset-x-0 bottom-0 z-40 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className={cn('grid', admin ? 'grid-cols-5' : 'grid-cols-4')}>
          {items.map(item => <li key={item.to}><Tab item={item} /></li>)}
          {admin && (
            <li>
              <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={cn('flex w-full flex-col items-center gap-0.5 py-2 text-xs', moreActive ? 'font-semibold text-primary' : 'text-muted-foreground')}>
                <Ellipsis className="size-5" />Lainnya
              </button>
            </li>
          )}
        </ul>
      </nav>
      {admin && (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" className="max-h-[80dvh] overflow-auto rounded-t-xl pb-[env(safe-area-inset-bottom)] md:hidden">
            <SheetHeader><SheetTitle>Menu lainnya</SheetTitle><SheetDescription className="sr-only">Halaman lain dan akun Anda.</SheetDescription></SheetHeader>
            <MoreSheet role={role as 'pusat' | 'cabang'} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
      )}
    </>, document.body)
}

/** The top-bar slot of the app area: the central admin's branch picker, and the phone's bottom navigation. */
export function Header() {
  return <><BranchPicker /><BottomNav /></>
}
