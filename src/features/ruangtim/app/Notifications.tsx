/** @jsxImportSource react */
// Notifications (SPEC "Notifications"): the bell in the top bar (Semua / Belum dibaca, "Tandai semua dibaca") and the
// page /app/notifikasi. The count comes from the socket; opening a line marks it read.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlarmClock, AtSign, Bell, CalendarClock, CalendarPlus, CheckCheck, CircleCheckBig, Mail, Megaphone, MessageCircleQuestion, MessageSquare, PartyPopper, Reply, Users } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import type { NotificationKind } from '../contract'
import type { Notification } from '../contract-comm'
import { NOTIFICATIONS, quietPost, useNotifications } from './comm'
import { relativeTime } from './format'
import { useLiveUnread } from './live'
import { act } from './tasks'
import { queryClient } from '@/ui/shared'

export const NOTIFICATION_ICONS: Record<NotificationKind, typeof Bell> = {
  assigned: CircleCheckBig, mention: AtSign, comment: MessageSquare, reply: Reply, cheer: PartyPopper, direct: Mail, post: Megaphone, room: Users,
  event: CalendarPlus, event_reminder: CalendarClock, checkin: MessageCircleQuestion, due: AlarmClock,
}

const markRead = (ids: number[]) => {
  quietPost(`${NOTIFICATIONS}/read`, { ids })
  void queryClient.invalidateQueries({ predicate: query => String(query.queryKey[0]).startsWith(NOTIFICATIONS) })
}

function Line({ item, onOpen }: { item: Notification; onOpen?: () => void }) {
  const navigate = useNavigate()
  const Icon = NOTIFICATION_ICONS[item.kind]
  return <li>
    <button type="button" className={cn('flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-accent/60', !item.read && 'bg-primary/5')}
      onClick={() => { if (!item.read) markRead([item.id]); onOpen?.(); navigate(item.link) }}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', item.read ? 'text-muted-foreground' : 'text-primary')} />
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm', !item.read && 'font-medium')}>{item.text}</span>
        <span className="block text-xs text-muted-foreground">{relativeTime(item.createdAt)}{item.roomName ? ` · ${item.roomName}` : ''}</span>
      </span>
      {!item.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Belum dibaca" />}
    </button>
  </li>
}

function List({ unreadOnly, onOpen, limit }: { unreadOnly: boolean; onOpen?: () => void; limit?: number }) {
  const { data } = useNotifications(unreadOnly)
  if (!data) return <div className="h-24" role="status" aria-label="Memuat" />
  const items = limit ? data.items.slice(0, limit) : data.items
  if (!items.length) return <p className="px-3 py-8 text-center text-sm text-muted-foreground">{unreadOnly ? 'Semua sudah dibaca.' : 'Belum ada notifikasi.'}</p>
  return <ul className="divide-y">{items.map(item => <Line key={item.id} item={item} onOpen={onOpen} />)}</ul>
}

/** The bell: the unread count from the socket (or the first load), and the newest notifications. */
export function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const live = useLiveUnread()
  const { data } = useNotifications()
  const unread = live ?? data?.unread ?? 0
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi'}>
        <Bell />
        {unread > 0 && <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1rem))] p-0">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <Tabs value={unreadOnly ? 'unread' : 'all'} onValueChange={value => setUnreadOnly(value === 'unread')}>
          <TabsList className="h-8"><TabsTrigger value="all" className="text-xs">Semua</TabsTrigger><TabsTrigger value="unread" className="text-xs">Belum dibaca</TabsTrigger></TabsList>
        </Tabs>
        <Button variant="ghost" size="sm" disabled={!unread} onClick={() => void act(`${NOTIFICATIONS}/read`, 'POST', { all: true })}><CheckCheck />Tandai semua dibaca</Button>
      </div>
      <div className="max-h-[60vh] overflow-y-auto"><List unreadOnly={unreadOnly} onOpen={() => setOpen(false)} limit={20} /></div>
      <div className="border-t p-1 text-center"><Button asChild variant="ghost" size="sm" className="w-full"><Link to="/app/notifikasi" onClick={() => setOpen(false)}>Lihat semua</Link></Button></div>
    </PopoverContent>
  </Popover>
}

export default function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false)
  const { data } = useNotifications()
  return <div className="mx-auto max-w-2xl space-y-4">
    <PageHeader title="Notifikasi" description="Yang terjadi pada tugas, pesan, dan pengumumanmu. Atur jenisnya di Saya."
      actions={<Button variant="outline" disabled={!data?.unread} onClick={() => void act(`${NOTIFICATIONS}/read`, 'POST', { all: true })}><CheckCheck />Tandai semua dibaca</Button>} />
    <Tabs value={unreadOnly ? 'unread' : 'all'} onValueChange={value => setUnreadOnly(value === 'unread')}>
      <TabsList><TabsTrigger value="all">Semua</TabsTrigger><TabsTrigger value="unread">Belum dibaca{data?.unread ? ` (${data.unread})` : ''}</TabsTrigger></TabsList>
    </Tabs>
    {data && !data.items.length && !unreadOnly ? <EmptyState icon={Bell} title="Belum ada notifikasi" description="Kamu diberi tahu saat ditugaskan, disebut, dibalas, atau menerima pengumuman." />
      : <div className="overflow-hidden rounded-lg border"><List unreadOnly={unreadOnly} /></div>}
  </div>
}
