// The Inbox's live socket in the staff app (docs/feedback/SPEC.md, "Realtime"): one per tab, opened by the top bar.
// Events only say which conversation changed; this turns them into query invalidations, so pages refetch through the
// API. Reconnects with backoff and refetches what is shown after a gap. A closed session (4001) stops it.
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { queryClient } from '@/ui/shared'
import type { InboxCounts } from '@/features/feedback/contract'
import type { LiveEvent } from '@/features/feedback/live'

/** Conversations waiting for a reply (Perlu dibalas) that no one on the team read yet, in total and per product; live. */
export const useInboxCounts = () => useQuery<InboxCounts>({ queryKey: ['/api/feedback/inbox/counts'] })

const PING_MS = 30_000
const MAX_DELAY_MS = 30_000

const refetchConversation = (id: number) => void queryClient.invalidateQueries({
  predicate: query => {
    const key = String(query.queryKey[0])
    return key.startsWith('/api/feedback/inbox') || key.startsWith(`/api/feedback/conversations/${id}`)
  },
})

export function useInboxLive() {
  useEffect(() => {
    let stopped = false
    let socket: WebSocket | undefined
    let retry: number | undefined
    let ping: number | undefined
    let attempts = 0
    let connectedBefore = false
    const connect = () => {
      const url = new URL('/api/feedback/live', window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      socket.onopen = () => {
        attempts = 0
        if (connectedBefore) void queryClient.invalidateQueries()
        connectedBefore = true
        ping = window.setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping') }, PING_MS)
      }
      socket.onmessage = message => {
        if (message.data === 'pong') return
        try {
          const event = JSON.parse(String(message.data)) as LiveEvent
          if (event.t === 'conversation') refetchConversation(event.id)
        } catch { /* not ours */ }
      }
      socket.onerror = () => socket?.close()
      socket.onclose = event => {
        window.clearInterval(ping)
        if (stopped || event.code === 4001) return
        const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** attempts++) * (0.75 + Math.random() / 2)
        retry = window.setTimeout(connect, delay)
      }
    }
    const wake = () => {
      if (document.visibilityState !== 'visible' || stopped) return
      if (socket?.readyState === WebSocket.CLOSED) { window.clearTimeout(retry); connect() }
    }
    connect()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      stopped = true
      window.clearTimeout(retry)
      window.clearInterval(ping)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      socket?.close()
    }
  }, [])
}
