/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { AtSign, BadgeCheck, Bell, CircleCheckBig, CircleX, MessageSquare, MessageSquareText, Pencil } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cn } from '@/ui/utils'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { postPath, type NotificationItem, type NotificationKind } from '../contract'
import { Ago } from './parts'
import { CARD_LIST } from './styles'

const KINDS: Record<NotificationKind, { text: string; icon: typeof Bell }> = {
  answer: { text: 'menjawab pertanyaanmu', icon: MessageSquareText }, comment: { text: 'mengomentari tulisanmu', icon: MessageSquare }, mention: { text: 'menyebutmu di komentar', icon: AtSign },
  accepted: { text: 'menerima jawabanmu', icon: CircleCheckBig }, edited: { text: 'menyunting tulisanmu', icon: Pencil }, approved: { text: 'menyetujui tulisanmu', icon: BadgeCheck }, rejected: { text: 'menolak tulisanmu', icon: CircleX },
}
/** Where a notification leads: the comment or the post on the site, or the person's own list, where a rejected post gives the reason. */
function target({ kind, comment_id, post_id, question }: NotificationItem): string {
  if (kind === 'rejected') return '/app/tulisan'
  const path = postPath({ id: post_id, kind: post_id === question.id ? 'question' : 'answer', question })
  return comment_id ? `${path.replace(/#.*$/, '')}#k-${comment_id}` : path
}

export default function Notifications() {
  const { data, error } = useQuery<{ items: NotificationItem[] }>({ queryKey: ['/api/urunjawab/notifications'] })
  // Opening the page marks what it lists as read; what was new stays marked "Baru" while the page is open.
  const fresh = useRef(new Set<number>())
  const items = data?.items ?? []
  for (const item of items) if (item.unread) fresh.current.add(item.id)
  const newest = items.some(item => item.unread) ? items[0]!.id : 0
  useEffect(() => { if (newest) request('/api/urunjawab/notifications', 'PUT', { last_id: newest }).catch(() => { /* they stay unread */ }) }, [newest])
  return <div className="space-y-6">
    <PageHeader title="Notifikasi" description="Kabar tentang pertanyaan, jawaban, dan komentarmu." />
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {data && !items.length && <EmptyState className="max-w-3xl" icon={Bell} title="Belum ada notifikasi" description="Kabar muncul di sini saat ada yang menjawab atau mengomentari tulisanmu." />}
    {items.length > 0 && <ul className={CARD_LIST}>{items.map(item => {
      const { text, icon: Icon } = KINDS[item.kind], isNew = fresh.current.has(item.id)
      return <li key={item.id}><a href={target(item)} className={cn('flex items-start gap-3 px-4 py-3 text-sm hover:bg-muted/50', isNew && 'bg-primary/5')}>
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1"><b className="font-medium">{item.kind === 'approved' || item.kind === 'rejected' ? 'Moderator' : item.actor?.name ?? 'Pengguna dihapus'}</b> {text}<span className="text-xs text-muted-foreground">, <Ago at={item.created_at} /></span><span className="block truncate text-muted-foreground">{item.question.title}</span></span>
        {isNew && <span className="shrink-0 text-xs font-medium text-primary">Baru</span>}
      </a></li>
    })}</ul>}
  </div>
}
