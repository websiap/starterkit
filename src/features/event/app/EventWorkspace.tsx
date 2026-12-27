/** @jsxImportSource react */
import { createContext, useContext, useState, type ComponentType, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BadgePercent, BarChart3, CalendarClock, Layers, MessageSquareText, Palette, TicketCheck, ChevronLeft, Eye, LayoutDashboard, Mail, Repeat, ScanLine, Settings, Share2, ShoppingCart, Ticket, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import Missing from '@/ui/Missing'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { EventDetail } from '../contract'
import { errorMessage, EventStatusBadge, formatRange, useCanManage } from './format'
import { PublishDialog } from './PublishDialog'
import { UnsavedGuard } from './Unsaved'

type NavItem = { path: string; label: string; icon: ComponentType<{ className?: string }>; /** Pengelola only. */ manage?: boolean; show?: (event: EventDetail) => boolean; badge?: (event: EventDetail) => number }
/** Hi.Events' groups; pages join as their phases land (docs/event/PLAN.md). */
const GROUPS: { label: string; items: NavItem[] }[] = [
  { label: 'Ringkasan', items: [{ path: '', label: 'Dasbor', icon: LayoutDashboard }, { path: 'laporan', label: 'Laporan', icon: BarChart3 }] },
  { label: 'Persiapan & tampilan', items: [
    { path: 'jadwal', label: 'Jadwal', icon: CalendarClock, show: (e) => e.kind === 'recurring' },
    { path: 'pengaturan', label: 'Pengaturan acara', icon: Settings },
    { path: 'desain', label: 'Desain halaman', icon: Palette },
    { path: 'desain-tiket', label: 'Desain tiket', icon: TicketCheck },
    { path: 'email', label: 'Template email', icon: Mail, manage: true },
    { path: 'pertanyaan', label: 'Pertanyaan pendaftaran', icon: MessageSquareText },
  ] },
  { label: 'Tiket & penjualan', items: [
    { path: 'tiket', label: 'Tiket & produk', icon: Ticket },
    { path: 'pesanan', label: 'Pesanan', icon: ShoppingCart, badge: (e) => e.orders },
    { path: 'promo', label: 'Kode promo', icon: BadgePercent },
  ] },
  { label: 'Tamu', items: [
    { path: 'peserta', label: 'Peserta', icon: Users, badge: (e) => e.attendees },
    { path: 'checkin', label: 'Daftar check-in', icon: ScanLine },
    { path: 'kuota', label: 'Kuota bersama', icon: Layers },
  ] },
]

const EventContext = createContext<EventDetail | null>(null)
/** The event of the workspace a page is in. */
export function useEvent(): EventDetail {
  const event = useContext(EventContext)
  if (!event) throw new Error('useEvent outside EventWorkspace')
  return event
}

/** Wraps every page under /app/acara/:id: the event header, its status control, and the second-level navigation. */
export function EventWorkspace({ children }: { children: ReactNode }) {
  const { id } = useParams()
  const { data: event, error } = useQuery<EventDetail>({ queryKey: [`/api/acara/${id}`] })
  if (error?.message === 'Acara tidak ditemukan.' || error?.message === 'ID tidak valid.') return <Missing />
  // Once shown, a failed refetch leaves the page as it is, with what was typed in it.
  if (error && !event) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!event) return <div className="space-y-4"><Skeleton className="h-6 w-40" /><Skeleton className="h-10 w-80" /><Skeleton className="h-64 w-full" /></div>
  return <EventContext.Provider value={event}><UnsavedGuard>
    <div className="space-y-6">
      <EventHeader event={event} />
      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <EventNav event={event} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  </UnsavedGuard></EventContext.Provider>
}

function EventHeader({ event }: { event: EventDetail }) {
  const canManage = useCanManage()
  const [publishing, setPublishing] = useState(false)
  const [hiding, setHiding] = useState(false)
  const when = event.kind === 'recurring'
    ? event.date_count ? `Berulang · ${event.date_count} jadwal` : 'Berulang · jadwal belum diatur'
    : event.single_date ? formatRange(event.single_date.starts_at, event.single_date.ends_at, event.timezone) : 'Tanggal belum diatur'
  const publicUrl = `${location.origin}/acara/${event.slug}`

  async function share() {
    try { await navigator.clipboard.writeText(publicUrl); toast.success('Tautan acara disalin.') }
    catch { toast.error('Tidak bisa menyalin. Salin manual: ' + publicUrl) }
  }

  return <div className="space-y-3">
    <Link to="/app/acara" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Semua acara</Link>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight">{event.title}</h1><EventStatusBadge event={event} /></div>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">{event.kind === 'recurring' && <Repeat className="size-4" />}{when}</p>
        {!canManage && <p className="text-xs text-muted-foreground">Hanya lihat: perubahan dilakukan oleh Pengelola.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {event.status !== 'archived' && <Button variant="outline" asChild><a href={`/acara/${event.slug}${event.status === 'draft' ? '?pratinjau' : ''}`} target="_blank" rel="noreferrer"><Eye />{event.status === 'draft' ? 'Pratinjau' : 'Lihat halaman'}</a></Button>}
        {event.status === 'live' && <Button variant="outline" onClick={() => void share()}><Share2 />Bagikan</Button>}
        {canManage && event.status === 'draft' && <Button onClick={() => setPublishing(true)}>Publikasikan</Button>}
        {canManage && event.status === 'live' && <Button variant="outline" onClick={() => setHiding(true)}>Jadikan draf</Button>}
      </div>
    </div>
    {event.cancelled && <Alert><AlertDescription><p>Acara ini dibatalkan. Tiketnya tidak lagi dijual.{canManage && <> <Link to={`/app/acara/${event.id}/pesanan?status=needs_refund`} className="underline underline-offset-4">Lihat pesanan yang perlu refund</Link></>}</p></AlertDescription></Alert>}
    <PublishDialog event={event} open={publishing} onOpenChange={setPublishing} />
    <ConfirmDialog open={hiding} onOpenChange={setHiding} title="Jadikan draf?" confirmLabel="Jadikan draf"
      description="Halaman acara tidak lagi tampil untuk publik, dan pembelian tiket berhenti sampai Anda mempublikasikannya lagi."
      onConfirm={async () => { await request(`/api/admin/acara/${event.id}/status`, 'POST', { status: 'draft' }); toast.success('Acara kembali menjadi draf.') }} />
  </div>
}

function EventNav({ event }: { event: EventDetail }) {
  const base = `/app/acara/${event.id}`
  const canManage = useCanManage()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const groups = GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => (canManage || !item.manage) && (item.show?.(event) ?? true)) })).filter((group) => group.items.length)
  const urlOf = (item: { path: string }) => item.path ? `${base}/${item.path}` : base
  const current = groups.flatMap((g) => g.items).filter((item) => pathname === `${base}${item.path ? `/${item.path}` : ''}` || (item.path && pathname.startsWith(`${base}/${item.path}/`)))[0]

  return <>
    <div className="lg:hidden">
      {/* The page's address, not its `path`: Dasbor's is empty, and a Select shows nothing for an empty value. */}
      <Select value={current ? urlOf(current) : ''} onValueChange={(url) => void navigate(url)}>
        <SelectTrigger className="w-full" aria-label="Bagian acara"><SelectValue /></SelectTrigger>
        <SelectContent>{groups.map((group) => <SelectGroup key={group.label}><SelectLabel>{group.label}</SelectLabel>
          {group.items.map((item) => <SelectItem key={item.path} value={urlOf(item)}>{item.label}</SelectItem>)}
        </SelectGroup>)}</SelectContent>
      </Select>
    </div>
    <nav aria-label="Bagian acara" className="hidden space-y-5 lg:block">
      {groups.map((group) => <div key={group.label} className="space-y-1">
        <p className="px-2 text-xs font-medium text-muted-foreground">{group.label}</p>
        {group.items.map((item) => <NavLink key={item.path} to={urlOf(item)} end={!item.path}
          className={({ isActive }) => cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent', isActive && 'bg-accent font-medium text-accent-foreground')}>
          <item.icon className="size-4" />{item.label}
          {!!item.badge?.(event) && <span className="ml-auto rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{item.badge(event)}</span>}
        </NavLink>)}
      </div>)}
    </nav>
  </>
}

/** Shows a request error in a toast; returns whether it succeeded. */
export async function attempt(run: () => Promise<unknown>, success: string) {
  try { await run(); toast.success(success); return true }
  catch (failure) { toast.error(errorMessage(failure)); return false }
}
