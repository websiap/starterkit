/** @jsxImportSource react */
import { useState } from 'react'
import { ArrowLeftRight, KeyRound, LogOut, SunMoon, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { Link, NavLink, Outlet } from 'react-router-dom'
import type { AuthUser } from '@/features/auth/contract'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Toaster } from '@/ui/components/sonner'
import { request, type Workspace } from '@/ui/shared'
import type { NavItem } from '@/ui/Shell'
import { ThemeRadioItems } from '@/ui/ThemeMenu'

const tab = 'flex w-full flex-col items-center justify-center gap-1 pt-3 pb-2 text-xs font-medium text-muted-foreground transition-colors'

/**
 * Mobile-first layout for employees: one narrow column (centered on wide screens) with a fixed bottom bar.
 * The last tab opens the account menu (password, theme, logout), which the sidebar layout keeps in its footer.
 */
export function BottomNavLayout({ nav, menu = [], user, cross, refresh }: { nav: NavItem[]; /** Extra entries in the account menu, above "change password". */ menu?: NavItem[]; user: AuthUser; cross: { href: string; label: string } | null | undefined; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  async function logout() {
    if (busy) return
    setBusy(true)
    try { await request('/api/auth/logout', 'POST'); window.location.assign('/login') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal keluar.'); setBusy(false) }
  }
  return <div className="min-h-dvh bg-muted md:flex md:justify-center">
    <div className="relative flex min-h-dvh w-full flex-col bg-background md:max-w-sm md:shadow-sm">
      <main className="flex-1 p-5 pb-28"><Outlet context={{ user, refresh } satisfies Workspace} /></main>
      <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-40 border-t bg-card shadow-[0_-2px_10px_rgba(0,0,0,0.05)]">
        <div className="mx-auto flex max-w-sm">
          {nav.map((item) => <NavLink key={item.path} to={item.path} end={item.path === '/app'} className={({ isActive }) => `${tab} ${isActive ? 'text-primary' : 'hover:text-primary'}`}>
            {({ isActive }) => <>
              <span className="relative"><item.icon className="size-6" /><span className={`absolute -bottom-1.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-primary transition-opacity ${isActive ? 'opacity-100' : 'opacity-0'}`} /></span>
              {item.label}
            </>}
          </NavLink>)}
          <DropdownMenu>
            <DropdownMenuTrigger className={`${tab} hover:text-primary data-[state=open]:text-primary`}><UserRound className="size-6" />Akun</DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" className="min-w-56">
              <DropdownMenuLabel className="font-normal"><span className="block truncate text-sm font-medium">{user.username}</span><span className="block truncate text-xs text-muted-foreground">{user.role === 'admin' ? 'Admin' : 'Karyawan'}</span></DropdownMenuLabel>
              <DropdownMenuSeparator />
              {cross && <DropdownMenuItem asChild><a href={cross.href}><ArrowLeftRight />{cross.label}</a></DropdownMenuItem>}
              {menu.map((item) => <DropdownMenuItem key={item.path} asChild><Link to={item.path}><item.icon />{item.label}</Link></DropdownMenuItem>)}
              <DropdownMenuItem asChild><a href="/password"><KeyRound />Ganti kata sandi</a></DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger><SunMoon />Tema</DropdownMenuSubTrigger>
                <DropdownMenuSubContent><ThemeRadioItems /></DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={busy} onSelect={(event) => { event.preventDefault(); void logout() }}><LogOut />{busy ? 'Keluar…' : 'Keluar'}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </nav>
    </div>
    <Toaster />
  </div>
}
