/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CheckCheck, Send } from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import type { NotificationsPayload } from '../contract'
import { useLive } from './live'
import { TelegramConnect } from './TelegramConnect'
import { Button } from '@/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { request } from '@/ui/shared'

function formatTime(ms: number): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

export default function NotificationBell() {
  useLive(true)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [connecting, setConnecting] = useState(false)

  const { data } = useQuery<NotificationsPayload>({
    queryKey: ['/api/alurkerja/notifications'],
    staleTime: 30_000,
  })

  const unread = data?.unread ?? 0
  const items = data?.items ?? []
  const telegram = data?.telegram ?? null

  async function markRead(id?: number) {
    setBusy(true)
    try {
      const res = await request<{ unread: number }>('/api/alurkerja/notifications/read', 'POST', id ? { id } : {})
      qc.setQueryData<NotificationsPayload>(['/api/alurkerja/notifications'], (old) =>
        old
          ? {
              ...old,
              unread: res.unread,
              items: old.items.map((item) => (!id || item.id === id ? { ...item, readAt: item.readAt ?? Date.now() } : item)),
            }
          : old,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui notifikasi.')
    } finally {
      setBusy(false)
    }
  }

  function openItem(id: number, href: string, alreadyRead: boolean) {
    setOpen(false)
    if (!alreadyRead) void markRead(id)
    if (!href) return
    if (window.location.pathname.startsWith('/admin') && href.startsWith('/app')) {
      window.location.assign(href)
    } else {
      navigate(href)
    }
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="relative size-8"
            aria-label={unread > 0 ? `Notifikasi (${unread} belum dibaca)` : 'Notifikasi'}
          >
            <Bell className="size-4" />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-destructive-foreground tabular-nums">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-0">
          <div className="flex items-center justify-between border-b px-3 py-2.5">
            <span className="text-sm font-semibold">Notifikasi</span>
            {unread > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={busy}
                onClick={() => void markRead()}
              >
                <CheckCheck className="size-3.5" />
                Tandai semua dibaca
              </Button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto divide-y">
            {items.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">Belum ada notifikasi.</p>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openItem(item.id, item.href, item.readAt !== null)}
                  className={`flex w-full flex-col gap-0.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 ${
                    item.readAt === null ? 'bg-primary/5' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`text-xs leading-snug ${item.readAt === null ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
                      {item.title}
                    </span>
                    {item.readAt === null && <span className="mt-1 size-2 shrink-0 rounded-full bg-primary" />}
                  </div>
                  <span className="text-[11px] text-muted-foreground">{formatTime(item.createdAt)}</span>
                </button>
              ))
            )}
          </div>
          {telegram && (
            <Button
              type="button"
              variant="ghost"
              className="h-auto w-full justify-start rounded-none border-t px-3 py-2.5 text-xs whitespace-normal"
              onClick={() => {
                setOpen(false)
                setConnecting(true)
              }}
            >
              <Send className="size-3.5" />
              {telegram.chat === null ? 'Terima juga di Telegram' : 'Telegram terhubung'}
            </Button>
          )}
        </PopoverContent>
      </Popover>
      {telegram && <TelegramConnect link={telegram} open={connecting} onOpenChange={setConnecting} />}
    </>
  )
}
