/** @jsxImportSource react */
import { useEffect } from 'react'
import { Check, ChevronsUpDown, Plus, Store } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/ui/components/sidebar'
import type { SidebarHeaderProps } from '@/ui/pages'
import { ROLE_LABELS } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import { useLiveConnected } from './live'
import { activeOutlet, rememberOutlet, setMe } from './navState'

/**
 * The top of the sidebar as a workspace switcher (SPEC "Onboarding and navigation"): the outlet being worked in, and a
 * menu of every outlet of the account, grouped by company. Without any outlet it keeps the app's brand link.
 */
export default function OutletSwitcher({ brand }: SidebarHeaderProps) {
  const me = useMe()
  const inUrl = useOutletId()
  const navigate = useNavigate()
  const { isMobile } = useSidebar()
  const live = useLiveConnected()
  useEffect(() => { if (me.data) setMe(me.data) }, [me.data])
  const companies = me.data?.companies.filter((c) => c.outlets.length || c.admin) ?? []
  if (!companies.some((c) => c.outlets.length)) return <>{brand}</>
  const active = activeOutlet(me.data)
  const shown = inUrl !== null ? companies.flatMap((c) => c.outlets.filter((o) => o.id === inUrl).map((outlet) => ({ company: c, outlet })))[0] ?? active : active
  const open = (id: number) => { rememberOutlet(id); navigate(`/app/resto/o/${id}`) }
  return <SidebarMenu><SidebarMenuItem>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground" aria-label={shown ? `Outlet aktif: ${shown.outlet.name}${inUrl !== null ? (live ? ', live' : ', koneksi terputus') : ''}. Ganti outlet` : 'Pilih outlet'}>
          <div className="relative flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground">
            {shown ? shown.outlet.code.slice(0, 3) : <Store className="size-4" />}
            {/* The live connection of the outlet page open: green while changes show at once, red while it falls back to polling.
                Inside the tile: the folded sidebar's menu button is exactly the tile's size and clips what sticks out. The ring in the sidebar's colour keeps it apart from a tile of the same hue. */}
            {inUrl !== null && <span className={`absolute right-0.5 bottom-0.5 size-2 rounded-full ring-2 ring-sidebar ${live ? 'bg-emerald-500' : 'bg-red-500'}`}
              title={live ? 'Live: perubahan tampil otomatis.' : 'Terputus: data diperbarui tiap 30 detik.'} />}
          </div>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-semibold">{shown ? shown.outlet.name : 'Pilih outlet'}</span>
            <span className="truncate text-xs text-muted-foreground">{shown ? `${shown.company.name} · ${ROLE_LABELS[shown.outlet.role]}` : 'Belum ada outlet aktif'}</span>
          </div>
          <ChevronsUpDown className="ml-auto size-4" aria-hidden />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-64" align="start" side={isMobile ? 'bottom' : 'right'} sideOffset={4}>
        {companies.map((company, i) => <DropdownMenuGroup key={company.id}>
          {i > 0 && <DropdownMenuSeparator />}
          <DropdownMenuLabel className="text-xs text-muted-foreground">{company.name}</DropdownMenuLabel>
          {company.outlets.map((outlet) => <DropdownMenuItem key={outlet.id} onSelect={() => open(outlet.id)} className="gap-2">
            <span className="flex size-6 items-center justify-center rounded-md border text-[10px] font-semibold">{outlet.code.slice(0, 3)}</span>
            <span className="min-w-0 flex-1"><span className="block truncate">{outlet.name}</span><span className="block truncate text-xs text-muted-foreground">{ROLE_LABELS[outlet.role]}{outlet.active ? '' : ' · nonaktif'}</span></span>
            {shown?.outlet.id === outlet.id && <Check className="size-4" aria-label="Aktif" />}
          </DropdownMenuItem>)}
          {company.admin && <DropdownMenuItem asChild className="gap-2 text-muted-foreground"><Link to={shown?.company.id === company.id ? `/app/resto/o/${shown.outlet.id}/config?tab=outlets` : `/app/resto/c/${company.id}/outlets`}><Plus className="size-4" />Kelola outlet</Link></DropdownMenuItem>}
        </DropdownMenuGroup>)}
      </DropdownMenuContent>
    </DropdownMenu>
  </SidebarMenuItem></SidebarMenu>
}
